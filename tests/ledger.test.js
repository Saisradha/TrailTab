"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const L = require("../dist/js/ledger.js");
const sample = L.sample;
function expense(t, overrides = {}) {
  return {
    description: "Lunch",
    amount: "100",
    payer: t.members[0].id,
    category: "Food",
    type: "Equal",
    rate: "0",
    ...overrides,
  };
}
test("The four challenge receipts produce the exact sample balances and payments", () => {
  const t = sample(),
    s = L.summary(t);
  assert.equal(s.total, 800000);
  assert.deepEqual(
    s.rows.map((p) => [p.paid, p.share, p.balance]),
    [
      [500000, 200000, 300000],
      [200000, 200000, 0],
      [100000, 200000, -100000],
      [0, 200000, -200000],
    ],
  );
  const plan = L.settlements(s.rows);
  assert.deepEqual(
    plan.map((p) => [
      t.members.find((m) => m.id === p.from).name,
      t.members.find((m) => m.id === p.to).name,
      p.amount,
    ]),
    [
      ["Arjun", "Rahul", 100000],
      ["Sneha", "Rahul", 200000],
    ],
  );
  L.recordPayment(t, plan[0]);
  assert.equal(L.summary(t).outstanding, 200000);
  assert.throws(() => L.recordPayment(t, plan[0]));
  L.recordPayment(t, plan[1]);
  const restored = JSON.parse(JSON.stringify(t));
  assert.equal(L.summary(restored).total, 800000);
  assert.equal(L.summary(restored).outstanding, 0);
  assert.equal(restored.payments.length, 2);
  assert.deepEqual(L.settlements(L.summary(restored).rows), []);
});
test("Custom split apportions the tax to exact base shares, including zero", () => {
  const t = sample();
  const custom = Object.fromEntries(
    t.members.map((m, i) => [m.id, [60, 30, 10, 0][i]]),
  );
  const e = L.addExpense(t, expense(t, { type: "Custom", custom, rate: "10" }));
  assert.equal(e.total, 11000);
  assert.deepEqual(
    e.shares.map((s) => s.amount),
    [6600, 3300, 1100, 0],
  );
  assert.equal(L.summary(t).total, 811000);
});
test("Reject invalid members, amounts, rates, custom sums, payers and duplicates", () => {
  const t = sample();
  for (const n of [" rAhUL ", "   "]) assert.throws(() => L.addMember(t, n));
  for (const amount of [
    "0",
    "-1",
    "2.003",
    "",
    "1e3",
    "Infinity",
    "999999999999999999",
  ])
    assert.throws(() => L.addExpense(t, expense(t, { amount })));
  for (const args of [
    { rate: "-1" },
    { payer: "unknown" },
    { description: " " },
    { category: "Invalid" },
    { type: "unknown" },
    { type: "Custom", custom: {} },
  ])
    assert.throws(() => L.addExpense(t, expense(t, args)));
  for (const amounts of [
    [99, 0, 0, 0],
    [101, 0, 0, 0],
    [101, -1, 0, 0],
  ]) {
    const custom = Object.fromEntries(
      t.members.map((m, i) => [m.id, amounts[i]]),
    );
    assert.throws(() =>
      L.addExpense(t, expense(t, { type: "Custom", custom })),
    );
  }
  assert.equal(t.expenses.length, 4);
  L.addExpense(t, expense(t));
  assert.throws(() =>
    L.addExpense(t, expense(t, { description: "  LUNCH  " })),
  );
  assert.equal(t.expenses.length, 5);
});
test("Remainder paise and fractional tax sum exactly and keep a zero custom share at zero", () => {
  const t = L.newTrip("Rounding");
  ["A", "B", "C"].forEach((n) => L.addMember(t, n));
  const e = L.addExpense(t, expense(t, { amount: "100", rate: "7.25" }));
  assert.deepEqual(
    e.shares.map((s) => s.base),
    [3334, 3333, 3333],
  );
  assert.equal(
    e.shares.reduce((n, s) => n + s.amount, 0),
    10725,
  );
  const tiny = L.addExpense(t, expense(t, { amount: "0.01", rate: "50" }));
  assert.equal(tiny.total, 2);
  assert.deepEqual(
    tiny.shares.map((s) => s.amount),
    [2, 0, 0],
  );
});
test("Joining later preserves historical shares, including recorded repayments", () => {
  const t = sample();
  L.recordPayment(t, L.settlements(L.summary(t).rows)[0]);
  L.addMember(t, "New member");
  assert.deepEqual(
    L.summary(t).rows.map((r) => r.balance),
    [200000, 0, 0, -200000, 0],
  );
  L.addExpense(t, expense(t));
  assert.equal(L.summary(t).rows.at(-1).share, 2000);
});
test("Plans minimize transfers against an independent zero-sum subset oracle", () => {
  function minimum(values) {
    const n = values.length,
      size = 1 << n,
      sums = Array(size).fill(0),
      groups = Array(size).fill(0);
    for (let mask = 1; mask < size; mask++) {
      const bit = mask & -mask;
      sums[mask] = sums[mask ^ bit] + values[Math.log2(bit)];
      for (let i = 0; i < n; i++)
        if (mask & (1 << i))
          groups[mask] = Math.max(groups[mask], groups[mask ^ (1 << i)]);
      if (sums[mask] === 0) groups[mask]++;
    }
    return n - groups[size - 1];
  }
  let seed = 9721;
  for (let k = 0; k < 180; k++) {
    const values = Array.from({ length: 3 + (k % 6) }, () => {
      seed = (seed * 16807) % 2147483647;
      return (seed % 19) - 9;
    });
    values.push(-values.reduce((a, b) => a + b, 0));
    const rows = values.map((balance, id) => ({ balance, id })),
      plan = L.settlements(rows);
    assert.equal(plan.length, minimum(values), values.join(","));
    for (const p of plan) {
      assert.ok(values[p.from] < 0 && values[p.to] > 0);
      values[p.from] += p.amount;
      values[p.to] -= p.amount;
    }
    assert.ok(values.every((v) => v === 0));
  }
});
