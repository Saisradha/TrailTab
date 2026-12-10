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
    const reference = timestamp(now ?? draft.createdAt ?? Date.now());
    const title = textKey(draft.description);
    const peers = trip.expenses.filter((expense) =>
      expense.id !== excludeId &&
      expense.category === draft.category &&
      Number.isSafeInteger(expense.total) &&
      expense.total > 0
    );
    const duplicate = Number.isFinite(reference) && title
      ? peers.find((expense) => {
        const recorded = timestamp(expense.createdAt);
        return Number.isFinite(recorded) &&
          Math.abs(reference - recorded) <= defaults.windowMs &&
          expense.total === draft.total &&
          expense.payer === draft.payer &&
          textKey(expense.description) === title;
      }) ?? null
      : null;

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

  return { defaults, detect };
})();

if (typeof module !== "undefined" && module.exports) module.exports = Insights;
