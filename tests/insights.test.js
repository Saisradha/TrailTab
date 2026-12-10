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
