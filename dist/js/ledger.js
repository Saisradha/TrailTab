/* Shared by the browser and the dependency-free Node tests. All money is in paise. */
"use strict";
const Ledger = (() => {
  const categories = ["Stay", "Food", "Transport", "Activities", "Other"];
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  const clean = (value) =>
    String(value ?? "")
      .normalize("NFKC")
      .trim()
      .replace(/\s+/g, " ");
  const key = (value) => clean(value).toLocaleLowerCase("en-IN");
  const requireThat = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const sum = (values) => values.reduce((a, b) => a + b, 0);
  const id = () =>
    globalThis.crypto?.randomUUID?.() ||
    Date.now().toString(36) + Math.random().toString(36).slice(2);
  function safeNumber(value) {
    requireThat(
      value >= 0n && value <= max,
      "This amount is too large to store exactly.",
    );
    return Number(value);
  }
  function decimal(value, label = "Amount") {
    const input = String(value ?? "").trim();
    requireThat(
      /^\d+(\.\d{1,2})?$/.test(input),
      label + " must be a non-negative number with up to two decimal places.",
    );
    const [whole, fraction = ""] = input.split(".");
    return safeNumber(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")));
  }
  function newTrip(title) {
    title = clean(title);
    requireThat(
      title && title.length <= 60,
      "Enter a trip name of 1–60 characters.",
    );
    return { version: 1, title, members: [], expenses: [], payments: [], refunds: [], reversals: [] };
  }
  function addMember(trip, name) {
    name = clean(name);
    requireThat(
      name && name.length <= 40,
      "Enter a member name of 1–40 characters.",
    );
    requireThat(
      !trip.members.some((m) => key(m.name) === key(name)),
      "This member is already on the trip.",
    );
    const member = { id: id(), name };
    trip.members.push(member);
    return member;
  }
  // Assign leftover paise to the highest fractional remainders, using member order for ties.
  function distribute(total, weights) {
    const denominator = weights.reduce((n, w) => n + BigInt(w), 0n);
    if (!denominator) return weights.map(() => 0);
    const products = weights.map((w) => BigInt(total) * BigInt(w));
    const amounts = products.map((p) => Number(p / denominator));
    const order = products
      .map((p, i) => ({ i, r: p % denominator }))
      .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
    order.slice(0, total - sum(amounts)).forEach(({ i }) => amounts[i]++);
    return amounts;
  }
  function buildExpense(trip, input, historical = false) {
    const participants = historical ? trip.members : trip.members.filter((m) => !m.archived);
    const description = clean(input.description);
    requireThat(
      description && description.length <= 80,
      "Enter a description of 1–80 characters.",
    );
    requireThat(
      participants.length > 0,
      "Add a member before entering an expense.",
    );
    requireThat(
      participants.some((m) => m.id === input.payer),
      "Choose a payer from this trip.",
    );
    requireThat(
      categories.includes(input.category),
      "Choose a valid category.",
    );
    requireThat(
      ["Equal", "Custom", "Percentage"].includes(input.type),
      "Choose Equal, Custom, or Percentage split.",
    );
    const base = decimal(input.amount);
    requireThat(base > 0, "The expense amount must be greater than zero.");
    const rate = decimal(String(input.rate ?? "").trim() || "0", "Tax / tip");
    const surcharge = safeNumber(
      (BigInt(base) * BigInt(rate) + 5000n) / 10000n,
    );
    const total = safeNumber(BigInt(base) + BigInt(surcharge));
    const weights =
      input.type === "Equal"
        ? participants.map(() => 1)
        : participants.map((m) =>
            decimal(input.custom?.[m.id], m.name + "’s share"),
          );
    if (input.type === "Custom")
      requireThat(
        weights.reduce((n, w) => n + BigInt(w), 0n) === BigInt(base),
        "Custom shares must add up to the base amount, before tax or tip.",
      );
    if (input.type === "Percentage")
      requireThat(weights.reduce((n,w) => n + BigInt(w),0n) === 10000n,
        "Percentage shares must add up to 100%.");
    const bases = input.type === "Custom" ? weights : distribute(base, weights);
    const extras = distribute(surcharge, bases);
    const shares = participants.map((m, i) => ({
      member: m.id,
      base: bases[i],
      extra: extras[i],
      amount: bases[i] + extras[i],
      ...(input.type === "Percentage" ? { weight: weights[i] } : {}),
    }));
    return {
      id: id(),
      createdAt: new Date().toISOString(),
      description,
      payer: input.payer,
      category: input.category,
      type: input.type,
      base,
      rate,
      surcharge,
      total,
      shares,
    };
  }
  const validPositive = (value) => Number.isSafeInteger(value) && value > 0;
  const activeRefunds = (trip) => activeRecords(trip, "refund");
  const collection = (kind) => {
    requireThat(kind === "refund" || kind === "payment", "Unknown transaction type.");
    return kind === "refund" ? "refunds" : "payments";
  };
  function activeRecords(trip, kind) {
    const records = trip[collection(kind)] || [];
    const reversed = new Set((trip.reversals || [])
      .filter((r) => r.kind === kind).map((r) => r.transactionId));
    return records.filter((r) => !reversed.has(r.id));
  }
  function isReversed(trip, kind, transactionId) {
    collection(kind);
    return (trip.reversals || []).some((r) => r.kind === kind && r.transactionId === transactionId);
  }
  function transactionDate(value) {
    if (value === undefined) return new Date().toISOString();
    requireThat(typeof value === "string" && value.trim() && Number.isFinite(Date.parse(value)),
      "Enter a valid date and time.");
    return new Date(value).toISOString();
  }
  function transactionText(value, limit, label) {
    const text = clean(value);
    requireThat(text.length <= limit, label + " is too long.");
    return text;
  }
  function reverseTransaction(trip, kind, transactionId) {
    requireThat((trip[collection(kind)] || []).some((r) => r.id === transactionId),
      "This transaction is no longer available.");
    requireThat(!isReversed(trip, kind, transactionId), "This transaction is already reversed.");
    const reversal = { id: id(), kind, transactionId, date: new Date().toISOString() };
    (trip.reversals ||= []).push(reversal);
    return reversal;
  }
  function hasExpenseShares(trip, e) {
    const members = new Set(trip.members.map((m) => m.id));
    return !e.unverifiedShares && Array.isArray(e.shares) && e.shares.length > 0 &&
      new Set(e.shares.map((s) => s.member)).size === e.shares.length &&
      e.shares.every((s) => members.has(s.member) &&
        Number.isSafeInteger(s.amount) && s.amount >= 0) &&
      e.shares.reduce((n, s) => n + BigInt(s.amount), 0n) === BigInt(e.total);
  }
  function editableExpense(trip, expenseId) {
    const current = trip.expenses.find((e) => e.id === expenseId);
    requireThat(current, "This expense is no longer available.");
    requireThat(!activeRefunds(trip).some((r) => r.expenseId === expenseId),
      "Reverse this expense's active refunds before editing or deleting it.");
    return current;
  }
  function saveExpense(trip, input, editId) {
    const current = editId ? editableExpense(trip, editId) : null;
    if (current) requireThat(hasExpenseShares(trip, current),
      "The original split is unavailable. This receipt cannot be edited reliably.");
    const source = current
      ? { ...trip, members: current.shares.map((s) => trip.members.find((m) => m.id === s.member)) }
      : trip;
    const e = buildExpense(source, input, Boolean(current));
    if (current) {
      e.id = current.id;
      // A legacy receipt has an unknown creation date, not the date it was edited.
      e.createdAt = current.createdAt;
    }
    safeNumber(trip.expenses.filter((old) => old.id !== editId)
      .reduce((n, x) => n + BigInt(x.total), BigInt(e.total)));
    if (current) trip.expenses[trip.expenses.indexOf(current)] = e;
    else trip.expenses.push(e);
    return e;
  }
  const addExpense = (trip, input) => saveExpense(trip, input);
  function deleteExpense(trip, expenseId) {
    const expense = editableExpense(trip, expenseId);
    trip.expenses.splice(trip.expenses.indexOf(expense), 1);
    return expense;
  }
  // Weight each refund by the original split, while capping each participant's
  // lifetime active refunds at their original share. For tiny sequential refunds,
  // redistribute a rounding paise when the preferred participant is already full.
  function boundedDistribution(total, weights, caps) {
    const result = weights.map(() => 0);
    let open = weights.map((w, i) => [w, i]).filter(([w, i]) => w > 0 && caps[i] > 0);
    while (total > 0) {
      const denominator = open.reduce((n, [w]) => n + BigInt(w), 0n);
      requireThat(denominator > 0n, "No refundable shares remain.");
      const remaining = BigInt(total);
      const capped = open.filter(([w, i]) => remaining * BigInt(w) >= denominator * BigInt(caps[i]));
      if (!capped.length) {
        const amounts = distribute(total, open.map(([w]) => w));
        open.forEach(([, i], j) => { result[i] = amounts[j]; });
        break;
      }
      const assigned = new Set(capped.map(([, i]) => i));
      capped.forEach(([, i]) => { result[i] = caps[i]; total -= caps[i]; });
      open = open.filter(([, i]) => !assigned.has(i));
    }
    return result;
  }
  function refundQuote(trip, expenseId, amount) {
    const expense = trip.expenses.find((e) => e.id === expenseId);
    requireThat(expense, "This expense is no longer available.");
    requireThat(hasExpenseShares(trip, expense),
      "The original split is unavailable. A refund cannot be allocated reliably.");
    const history = activeRefunds(trip).filter((r) => r.expenseId === expenseId);
    const refunded = safeNumber(history.reduce((n, r) => n + BigInt(r.amount), 0n));
    const maximum = expense.total - refunded;
    requireThat(maximum >= 0, "This expense's refund history is invalid.");
    if (amount === undefined) return { expense, refunded, maximum, shares: [] };
    requireThat(validPositive(amount) && amount <= maximum,
      "Enter a positive refund no greater than the remaining refundable amount.");
    const previous = new Map();
    for (const refund of history) {
      for (const share of refund.shares) {
        previous.set(share.member, (previous.get(share.member) || 0) + share.amount);
      }
    }
    const weights = expense.shares.map((s) => s.amount);
    const caps = expense.shares.map((s) => s.amount - (previous.get(s.member) || 0));
    requireThat(caps.every((a) => a >= 0) && sum(caps) === maximum,
      "This expense's refund distribution is invalid.");
    const amounts = boundedDistribution(amount, weights, caps);
    const shares = expense.shares.map((s, i) => ({ member: s.member, amount: amounts[i] }));
    return { expense, refunded, maximum, shares };
  }
  function recordRefund(trip, input) {
    requireThat(trip.members.some((m) => m.id === input.recipient),
      "Choose the trip member who received the refund.");
    requireThat(validPositive(input.amount), "Enter a positive refund amount.");
    const { expense, shares } = refundQuote(trip, input.expenseId, input.amount);
    const refund = {
      id: id(), expenseId: expense.id, expenseDescription: expense.description,
      recipient: input.recipient, amount: input.amount, shares,
      date: transactionDate(input.date), notes: transactionText(input.notes, 250, "Refund notes"),
    };
    (trip.refunds ||= []).push(refund);
    try { summary(trip); } catch (error) { trip.refunds.pop(); throw error; }
    return refund;
  }
  function summary(trip) {
    const people = new Map(trip.members.map((m) =>
      [m.id, { ...m, paid: 0n, share: 0n, balance: 0n }]));
    const signed = (value) => value < 0n ? -safeNumber(-value) : safeNumber(value);
    let spent = 0n, refunded = 0n, unallocated = 0n, unverifiedExpenses = 0;
    trip.expenses.forEach((e) => {
      const amount = BigInt(e.total);
      spent += amount;
      // Do not fabricate shares for an incomplete legacy receipt. Its gross
      // cost still counts, but it is withheld from the balance calculation.
      if (!hasExpenseShares(trip, e) || !people.has(e.payer)) {
        unallocated += amount;
        unverifiedExpenses++;
        return;
      }
      people.get(e.payer).paid += amount;
      e.shares.forEach((s) => { people.get(s.member).share += BigInt(s.amount); });
    });
    people.forEach((p) => { p.balance = p.paid - p.share; });
    activeRefunds(trip).forEach((r) => {
      const amount = BigInt(r.amount);
      refunded += amount;
      people.get(r.recipient).balance -= amount;
      r.shares.forEach((s) => { people.get(s.member).balance += BigInt(s.amount); });
    });
    activeRecords(trip, "payment").forEach((p) => {
      people.get(p.from).balance += BigInt(p.amount);
      people.get(p.to).balance -= BigInt(p.amount);
    });
    const rows = [...people.values()].map((p) => ({
      ...p, paid: safeNumber(p.paid), share: safeNumber(p.share), balance: signed(p.balance),
    }));
    requireThat([...people.values()].reduce((n, p) => n + p.balance, 0n) === 0n,
      "Trip balances are not balanced.");
    return {
      rows, total: safeNumber(spent), refunded: safeNumber(refunded),
      net: safeNumber(spent - refunded), unallocated: safeNumber(unallocated), unverifiedExpenses,
      outstanding: safeNumber([...people.values()].reduce((n, p) =>
        n + (p.balance > 0n ? p.balance : 0n), 0n)),
    };
  }

  // In an optimal direct-payment plan the transfer graph can be a forest.
  // A leaf pays or receives its full balance. Try every such pair and cache the best count.
  function settlements(rows) {
    const balances = rows.map((r) => r.balance);
    const memo = new Map();
    function candidates(values) {
      const pairs = [],
        seen = new Set();
      for (let i = 0; i < values.length; i++) {
        if (values[i] >= 0) continue;
        for (let j = 0; j < values.length; j++) {
          if (values[j] <= 0) continue;
          const label = values[i] + "/" + values[j];
          if (seen.has(label)) continue;
          seen.add(label);
          const amount = Math.min(-values[i], values[j]);
          const pair = { i, j, amount };
          if (-values[i] === values[j]) return [pair];
          pairs.push(pair);
        }
      }
      return pairs.sort((a, b) => b.amount - a.amount);
    }
    function after(values, p) {
      const next = values.slice();
      next[p.i] += p.amount;
      next[p.j] -= p.amount;
      return next;
    }
    function best(values) {
      const debts = values.filter((v) => v < 0).length;
      if (!debts) return 0;
      const credits = values.filter((v) => v > 0).length;
      const state = values
        .filter(Boolean)
        .sort((a, b) => a - b)
        .join(",");
      if (memo.has(state)) return memo.get(state);
      let count = debts + credits - 1;
      const lower = Math.max(debts, credits);
      if (count > lower) {
        for (const p of candidates(values)) {
          count = Math.min(count, 1 + best(after(values, p)));
          if (count === lower) break;
        }
      }
      memo.set(state, count);
      return count;
    }
    const plan = [];
    let rest = balances;
    while (rest.some((v) => v < 0)) {
      const target = best(rest);
      const pair = candidates(rest).find(
        (p) => 1 + best(after(rest, p)) === target,
      );
      plan.push({
        from: rows[pair.i].id,
        to: rows[pair.j].id,
        amount: pair.amount,
      });
      rest = after(rest, pair);
    }
    return plan.sort(
      (a, b) =>
        rows.findIndex((r) => r.id === a.from) -
        rows.findIndex((r) => r.id === b.from),
    );
  }
  function recordPayment(trip, transfer) {
    const state = summary(trip);
    requireThat(state.unverifiedExpenses === 0,
      "Payments are unavailable while an original expense split is unverified.");
    const pending = settlements(state.rows);
    const current = pending.find((p) => p.from === transfer.from && p.to === transfer.to);
    requireThat(current, "This repayment has changed or is already settled. Review the current plan.");
    requireThat(validPositive(transfer.amount) && transfer.amount <= current.amount,
      "Enter a positive payment no greater than the current amount due.");
    if (transfer.due !== undefined) requireThat(transfer.due === current.amount,
      "The suggested amount has changed. Review the current plan.");
    const payment = {
      id: id(), from: current.from, to: current.to, amount: transfer.amount, due: current.amount,
      date: transactionDate(transfer.date),
      method: transactionText(transfer.method, 60, "Payment method"),
      notes: transactionText(transfer.notes, 250, "Payment notes"),
    };
    trip.payments.push(payment);
    return payment;
  }

  function sample() {
    const trip = newTrip("Munnar field trip");
    ["Rahul", "Priya", "Arjun", "Sneha"].forEach((name) =>
      addMember(trip, name),
    );
    [
      ["Hotel", 4000, 0, "Stay"],
      ["Food", 2000, 1, "Food"],
      ["Cab", 1000, 2, "Transport"],
      ["Tickets", 1000, 0, "Activities"],
    ].forEach(([description, amount, who, category]) =>
      addExpense(trip, {
        description,
        amount,
        payer: trip.members[who].id,
        category,
        type: "Equal",
      }),
    );
    return trip;
  }
  return {
    categories,
    clean,
    decimal,
    newTrip,
    addMember,
    distribute,
    buildExpense,
    addExpense,
    saveExpense,
    deleteExpense,
    hasExpenseShares,
    activeRefunds,
    isReversed,
    refundQuote,
    recordRefund,
    reverseTransaction,
    summary,
    settlements,
    recordPayment,
    sample,
  };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Ledger;
