/* Pure expense detection and budget maths; stored amounts are integer paise. */
"use strict";

const Insights = (() => {
  const defaults = Object.freeze({ windowMs: 5 * 60 * 1000, multiplier: 3, minHistory: 3 });
  const textKey = (value) =>
    String(value ?? "")
      .normalize("NFKC")
      .toLocaleLowerCase("en-IN")
      .replace(/[\p{P}\p{Z}\s]+/gu, " ")
      .trim();

  function timestamp(value) {
    if (typeof value === "number") return value;
    if (value instanceof Date) return value.getTime();
    return typeof value === "string" ? Date.parse(value) : NaN;
  }

  function detect(trip, draft, options = {}) {
    const { now, multiplier = defaults.multiplier, minHistory = defaults.minHistory } = options;
    const excludeId = options.excludeId ?? draft.id;
    // An edit compares the original entry time, not the time the form was saved.
    const original = trip.expenses.find((expense) => expense.id === excludeId);
    const reference = timestamp(now ?? (original ? original.createdAt : draft.createdAt ?? Date.now()));
    const title = textKey(draft.description);
    const peers = trip.expenses.filter((expense) =>
      expense.id !== excludeId &&
      expense.category === draft.category &&
      Number.isSafeInteger(expense.total) &&
      expense.total > 0
    );
    let duplicate = null;
    let nearest = Infinity;
    if (Number.isFinite(reference) && title) {
      for (const expense of peers) {
        const distance = Math.abs(reference - timestamp(expense.createdAt));
        if (distance <= defaults.windowMs && distance < nearest &&
            expense.total === draft.total && expense.payer === draft.payer &&
            textKey(expense.description) === title) {
          duplicate = expense;
          nearest = distance;
        }
      }
    }

    const required = Number.isSafeInteger(minHistory) && minHistory >= 1
      ? minHistory
      : defaults.minHistory;
    if (peers.length < required) return { duplicate, high: false, average: null };

    const total = peers.reduce((amount, expense) => amount + BigInt(expense.total), 0n);
    const average = Number(total) / peers.length;
    const factor = Number.isFinite(multiplier) && multiplier > 1
      ? multiplier
      : defaults.multiplier;
    const high = Number.isSafeInteger(draft.total) && draft.total > 0 &&
      (Number.isSafeInteger(factor)
        ? BigInt(draft.total) * BigInt(peers.length) >= total * BigInt(factor)
        : draft.total / average >= factor);
    return { duplicate, high, average };
  }

  function validateBudget(paise) {
    if (!Number.isSafeInteger(paise) || paise <= 0) {
      throw new Error("Enter a positive, finite trip budget.");
    }
    return paise;
  }

  function budget(trip, netSpentPaise) {
    if (!Number.isSafeInteger(netSpentPaise) || netSpentPaise < 0) {
      throw new Error("Budget spending must be non-negative integer paise.");
    }
    if (trip.budget == null) {
      return {
        configured: false, limit: null, spent: netSpentPaise, remaining: null,
        percentage: null, visualPercentage: 0, status: "unset",
      };
    }

    const limit = validateBudget(trip.budget);
    const spent = netSpentPaise;
    const scaled = BigInt(spent) * 100n;
    const target = BigInt(limit);
    const status = spent > limit ? "exceeded"
      : spent === limit ? "full"
      : scaled >= target * 90n ? "critical"
      : scaled >= target * 75n ? "approaching"
      : "normal";
    const percentage = (spent / limit) * 100;

    return {
      configured: true, limit, spent, remaining: limit - spent,
      percentage, visualPercentage: Math.min(100, percentage), status,
    };
  }

  // Format the percentage from integer paise, not its floating-point approximation.
  // Do not make a nonzero expense look like zero or round across warning limits.
  function budgetUsageLabel(state) {
    if (!state.configured) return "";
    const spent = BigInt(state.spent);
    const limit = BigInt(state.limit);
    const rounded = (spent * 10000n + limit / 2n) / limit;
    if (spent > 0n && rounded === 0n) return "<0.01";
    if (rounded === 10000n && spent > limit) return ">100";
    for (const threshold of [75n, 90n, 100n]) {
      if (rounded === threshold * 100n && spent * 100n < limit * threshold)
        return "<" + threshold;
    }
    const whole = new Intl.NumberFormat("en-IN").format(rounded / 100n);
    const fraction = String(rounded % 100n).padStart(2, "0").replace(/0+$/, "");
    return whole + (fraction ? "." + fraction : "");
  }

  return { defaults, detect, validateBudget, budget, budgetUsageLabel };
})();

if (typeof module !== "undefined" && module.exports) module.exports = Insights;
