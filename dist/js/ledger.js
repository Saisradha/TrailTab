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
    return { version: 1, title, members: [], expenses: [], payments: [] };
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
  function buildExpense(trip, input) {
    const description = clean(input.description);
    requireThat(
      description && description.length <= 80,
      "Enter a description of 1–80 characters.",
    );
    requireThat(
      trip.members.length > 0,
      "Add a member before entering an expense.",
    );
    requireThat(
      trip.members.some((m) => m.id === input.payer),
      "Choose a payer from this trip.",
    );
    requireThat(
      categories.includes(input.category),
      "Choose a valid category.",
    );
    requireThat(
      ["Equal", "Custom"].includes(input.type),
      "Choose Equal or Custom split.",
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
        ? trip.members.map(() => 1)
        : trip.members.map((m) =>
            decimal(input.custom?.[m.id], m.name + "’s share"),
          );
    if (input.type === "Custom")
      requireThat(
        weights.reduce((n, w) => n + BigInt(w), 0n) === BigInt(base),
        "Custom shares must add up to the base amount, before tax or tip.",
      );
    const bases = input.type === "Equal" ? distribute(base, weights) : weights;
    const extras = distribute(surcharge, bases);
    const shares = trip.members.map((m, i) => ({
      member: m.id,
      base: bases[i],
      extra: extras[i],
      amount: bases[i] + extras[i],
    }));
    return {
      id: id(),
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
  const signature = (e) =>
    JSON.stringify([
      key(e.description),
      e.payer,
      e.category,
      e.type,
      e.base,
      e.rate,
      e.shares.map((s) => [s.member, s.base]),
    ]);
  function addExpense(trip, input) {
    const e = buildExpense(trip, input);
    requireThat(
      !trip.expenses.some((old) => signature(old) === signature(e)),
      "An identical expense is already in the ledger. Use a distinct description for a separate receipt.",
    );
    safeNumber(
      trip.expenses.reduce((n, x) => n + BigInt(x.total), BigInt(e.total)),
    );
    trip.expenses.push(e);
    return e;
  }
  function summary(trip) {
    const people = new Map(
      trip.members.map((m) => [m.id, { ...m, paid: 0, share: 0, balance: 0 }]),
    );
    trip.expenses.forEach((e) => {
      people.get(e.payer).paid += e.total;
      e.shares.forEach((s) => (people.get(s.member).share += s.amount));
    });
    people.forEach((p) => (p.balance = p.paid - p.share));
    trip.payments.forEach((p) => {
      people.get(p.from).balance += p.amount;
      people.get(p.to).balance -= p.amount;
    });
    const rows = [...people.values()];
    return {
      rows,
      total: sum(rows.map((r) => r.paid)),
      outstanding: sum(rows.map((r) => Math.max(0, r.balance))),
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
    const pending = settlements(summary(trip).rows);
    requireThat(
      pending.some(
        (p) =>
          p.from === transfer.from &&
          p.to === transfer.to &&
          p.amount === transfer.amount,
      ),
      "This repayment has changed or is already settled. Review the current plan.",
    );
    trip.payments.push({
      ...transfer,
      id: id(),
      date: new Date().toISOString(),
    });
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
    summary,
    settlements,
    recordPayment,
    sample,
  };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Ledger;
