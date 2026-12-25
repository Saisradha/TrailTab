"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const Insights = require("../dist/js/insights.js");

const now = Date.parse("2026-12-10T10:05:00Z");
const hotel = {
  id: "old", category: "Stay", payer: "rahul", description: "  HOTEL — stay! ",
  total: 450000, createdAt: "2026-12-10T10:00:00Z",
};
const proposed = {
  id: "new", category: "Stay", payer: "rahul", description: "hotel stay",
  total: 450000, createdAt: new Date(now).toISOString(),
};

test("matches a normalized same-payer, same-category duplicate exactly five minutes apart", () => {
  const trip = { expenses: [hotel] };
  assert.equal(Insights.detect(trip, proposed).duplicate, hotel);
  assert.equal(Insights.detect(trip, proposed, { now: now + 1 }).duplicate, null);
  assert.deepEqual(trip.expenses, [hotel], "checking does not save an expense");
});

test("avoids duplicate warnings for edited self, another payer, category, amount, or title", () => {
  const trip = { expenses: [hotel] };
  assert.equal(Insights.detect(trip, proposed, { excludeId: hotel.id }).duplicate, null);
  for (const change of [
    { payer: "priya" }, { category: "Other" }, { total: 450001 },
    { description: "Taxi fare" },
  ]) {
    assert.equal(Insights.detect(trip, { ...proposed, ...change }).duplicate, null);
  }
  assert.equal(Insights.detect({ expenses: [{ ...hotel, createdAt: undefined }] }, proposed).duplicate, null);
});

test("flags triple the category average only with enough matching history", () => {
  const peers = [10000, 20000, 30000].map((total, i) => ({
    ...hotel, id: "past-" + i, total, createdAt: undefined,
  }));
  const trip = { expenses: [...peers, { ...hotel, category: "Food" }] };
  assert.deepEqual(Insights.detect(trip, { ...proposed, total: 60000 }), {
    duplicate: null, high: true, average: 20000,
  });
  assert.equal(Insights.detect(trip, { ...proposed, total: 59999 }).high, false);
  assert.equal(Insights.detect(trip, { ...proposed, total: 60000 }, { multiplier: 4 }).high, false);
  assert.equal(Insights.detect(trip, proposed, { excludeId: "past-0" }).average, null);
});

test("handles no budget and rejects invalid amounts in paise", () => {
  assert.deepEqual(Insights.budget({}, 400), {
    configured: false, limit: null, spent: 400, remaining: null,
    percentage: null, visualPercentage: 0, status: "unset",
  });
  for (const invalid of [0, -1, NaN, Infinity, "20", 10.1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => Insights.validateBudget(invalid), /positive, finite/);
  }
  assert.equal(Insights.validateBudget(2000000), 2000000);
  assert.throws(() => Insights.budget({ budget: 2000000 }, -1), /non-negative/);
});

test("computes exact alert thresholds and caps only the visual bar", () => {
  const trip = { budget: 2000000 };
  for (const [spent, status] of [
    [1499999, "normal"], [1500000, "approaching"], [1799999, "approaching"],
    [1800000, "critical"], [1999999, "critical"], [2000000, "full"],
    [2200000, "exceeded"],
  ]) {
    const state = Insights.budget(trip, spent);
    assert.equal(state.status, status);
    assert.equal(state.remaining, trip.budget - spent);
  }
  assert.equal(Insights.budget(trip, 1500000).percentage, 75);
  assert.equal(Insights.budget(trip, 1800000).percentage, 90);
  const exceeded = Insights.budget(trip, 2200000);
  assert.ok(Math.abs(exceeded.percentage - 110) < 1e-12);
  assert.equal(exceeded.visualPercentage, 100);
});

test("budget changes follow the supplied net spent; different trips use separate limits", () => {
  const first = { budget: 2000000 }, second = { budget: 1000000 };
  assert.equal(Insights.budget(first, 1800000).status, "critical");
  assert.equal(Insights.budget(first, 1400000).status, "normal");
  assert.equal(Insights.budget(second, 1400000).status, "exceeded");
  assert.equal(first.budget, 2000000);
});

test("budget display distinguishes tiny spending and rounded warning boundaries", () => {
  const label = (limit, spent) => Insights.budgetUsageLabel(Insights.budget({ budget: limit }, spent));
  for (const [limit, spent, expected] of [
    [2000000, 0, "0"],
    [2000000, 1, "<0.01"],
    [2000000, 1499999, "<75"],
    [2000000, 1500000, "75"],
    [2000000, 1799999, "<90"],
    [2000000, 1800000, "90"],
    [2000000, 1999999, "<100"],
    [2000000, 2000000, "100"],
    [2000000, 2000001, ">100"],
    [2000000, 2200000, "110"],
    [300, 100, "33.33"],
    [3200, 100, "3.13"],
    [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 1, "<100"],
    [1, Number.MAX_SAFE_INTEGER, new Intl.NumberFormat("en-IN").format(BigInt(Number.MAX_SAFE_INTEGER) * 100n)],
  ]) {
    assert.equal(label(limit, spent), expected, `${spent}/${limit}`);
  }
  assert.equal(Insights.budgetUsageLabel(Insights.budget({}, 200)), "");
});

test("editing respects the original receipt time, including unknown legacy dates", () => {
  const original = { ...hotel, id: "edit", createdAt: "2026-12-09T10:00:00Z" };
  const trip = { expenses: [original, hotel] };
  const options = { excludeId: original.id };
  assert.equal(Insights.detect(trip, proposed, options).duplicate, null,
    "a fresh edit timestamp must not make a day-old expense look duplicated");
  original.createdAt = "2026-12-10T09:59:00Z";
  assert.equal(Insights.detect(trip, proposed, options).duplicate, hotel);
  original.createdAt = undefined;
  assert.equal(Insights.detect(trip, proposed, options).duplicate, null,
    "a missing historical timestamp must not be invented");
});

test("compares the closest matching expense when several candidates exist", () => {
  const closest = { ...hotel, id: "closer", createdAt: "2026-12-10T10:04:00Z" };
  const unrelated = { ...hotel, id: "other", total: 450001, createdAt: proposed.createdAt };
  const expenses = [hotel, unrelated, closest];
  assert.equal(Insights.detect({ expenses }, proposed).duplicate, closest);
  assert.deepEqual(expenses.map(e => e.id), ["old", "other", "closer"],
    "detecting a match does not reorder the ledger");
});
