/* Financial invariants for vendor refunds, actual payments and reversals. */
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const L = require("../dist/js/ledger.js");
const restore = (t) => JSON.parse(JSON.stringify(t));
const rows = (t) => {
  const balances = L.summary(t).rows.map((r) => r.balance);
  assert.equal(balances.reduce((a, b) => a + b, 0), 0);
  return balances;
};
const plan = (t) => L.settlements(L.summary(t).rows);
function fixture(names = ["Rahul", "Priya", "Arjun", "Sneha"], input = {}) {
  const t = L.newTrip("Weekend");
  const ms = names.map((n) => L.addMember(t, n).id);
  const expenseInput = {
    description: "Activity", amount: "1200", payer: ms[0],
    category: "Activities", type: "Equal", ...input,
  };
  return { t, ms, expenseInput, e: L.addExpense(t, expenseInput) };
}
test("Refund after full settlement reopens only the original members' balances", () => {
  let { t, e, ms, expenseInput } = fixture();
  for (const transfer of plan(t)) L.recordPayment(t, transfer);
  assert.deepEqual(rows(t), [0, 0, 0, 0]);
  L.addMember(t, "Later member");
  const refund = L.recordRefund(t, { expenseId: e.id, recipient: ms[0],
    amount: 40000, date: "2026-12-10T13:05:00+05:30", notes: "Vendor cancelled an activity" });
  assert.deepEqual(refund.shares.map((s) => s.amount), [10000, 10000, 10000, 10000]);
  assert.deepEqual(rows(t), [-30000, 10000, 10000, 10000, 0]);
  assert.deepEqual(plan(t).map((p) => p.amount), [10000, 10000, 10000]);
  assert.equal(L.summary(t).net, 80000);
  assert.equal(t.payments.length, 3);
  assert.throws(() => L.deleteExpense(t, e.id), /Reverse/);
  assert.throws(() => L.saveExpense(t, expenseInput, e.id), /Reverse/);
  t = restore(t);
  assert.deepEqual(rows(t), [-30000, 10000, 10000, 10000, 0]);
  L.reverseTransaction(t, "refund", refund.id);
  assert.deepEqual(rows(t), [0, 0, 0, 0, 0]);
  assert.equal(L.summary(t).net, 120000);
  assert.equal(t.refunds[0].notes, "Vendor cancelled an activity");
  assert.equal(t.refunds[0].date, "2026-12-10T07:35:00.000Z");
  assert.equal(L.isReversed(t, "refund", refund.id), true);
  assert.throws(() => L.reverseTransaction(t, "refund", refund.id), /already reversed/);
  L.deleteExpense(t, e.id);
  assert.equal(t.refunds[0].expenseDescription, "Activity");
  assert.equal(t.payments.length, 3);
  rows(t);
});
test("Custom split, alternate recipient, and multiple paise refunds respect original shares", () => {
  const { t, ms, e, expenseInput } = fixture(["A", "B", "C", "D"]);
  const edit = L.saveExpense(t, { ...expenseInput, amount: "0.06", type: "Custom",
    custom: Object.fromEntries(ms.map((m, i) => [m, ["0.03", "0.02", "0.01", "0"][i]])) }, e.id);
  const add = (amount) => L.recordRefund(t, { expenseId: e.id, recipient: ms[1], amount });
  assert.equal(edit.createdAt, e.createdAt);
  assert.deepEqual(L.refundQuote(t, e.id, 3).shares.map((s) => s.amount), [2, 1, 0, 0]);
  const first = add(3);
  const second = add(1);
  assert.equal(L.refundQuote(t, e.id).refunded, 4);
  assert.equal(L.refundQuote(t, e.id).maximum, 2);
  for (const amount of [0, -1, NaN, Infinity, 1.1, 3])
    assert.throws(() => add(amount), /positive refund/);
  assert.equal(t.refunds.length, 2);
  L.reverseTransaction(t, "refund", first.id);
  assert.equal(L.refundQuote(t, e.id).maximum, 5);
  assert.equal(t.refunds[1], second);
  add(5);
  const active = L.activeRefunds(t);
  assert.deepEqual(ms.map((m) => active.reduce((total, r) =>
    total + r.shares.find((s) => s.member === m).amount, 0)), [3, 2, 1, 0]);
  // The alternate recipient received the full refund despite not paying the vendor.
  assert.deepEqual(rows(t), [6, -6, 0, 0]);
  assert.equal(L.summary(t).net, 0);
});
test("A partial payment persists, stays actual when suggestions change, and undo restores debt", () => {
  let { t, ms, expenseInput } = fixture(["Rahul", "Arjun"], { amount: "2000" });
  const initial = plan(t)[0];
  assert.equal(initial.amount, 100000);
  for (const amount of [0, -1, 1.5, NaN, Infinity, 100001])
    assert.throws(() => L.recordPayment(t, { ...initial, amount }));
  assert.throws(() => L.recordPayment(t, { ...initial, amount: 40000, date: "" }));
  const payment = L.recordPayment(t, { ...initial, amount: 40000, due: 100000,
    method: "UPI", notes: "Ref #1" });
  assert.equal(payment.due, 100000);
  assert.equal(plan(t)[0].amount, 60000);
  assert.equal(L.summary(t).net, 200000);
  assert.throws(() => L.recordPayment(t, { ...initial, amount: 40000, due: 100000 }), /changed/);
  t = restore(t);
  assert.equal(plan(t)[0].amount, 60000);
  assert.equal(t.payments[0].method, "UPI");
  assert.equal(t.payments[0].notes, "Ref #1");
  const next = L.addExpense(t, { ...expenseInput, amount: "400" });
  assert.equal(plan(t)[0].amount, 80000);
  assert.equal(t.payments[0].amount, 40000);
  L.deleteExpense(t, next.id);
  L.reverseTransaction(t, "payment", payment.id);
  assert.equal(plan(t)[0].amount, 100000);
  assert.equal(t.payments.length, 1);
  assert.equal(L.isReversed(t, "payment", payment.id), true);
  assert.throws(() => L.reverseTransaction(t, "payment", payment.id), /already reversed/);
  for (const amount of [30000, 20000, 50000]) {
    L.recordPayment(t, { ...plan(t)[0], amount });
    rows(t);
  }
  assert.deepEqual(plan(restore(t)), []);
});
test("Expense edits keep original participation; incomplete historical splits are not invented", () => {
  const { t, e, expenseInput } = fixture();
  L.addMember(t, "Later");
  const edited = L.saveExpense(t, { ...expenseInput, amount: "800" }, e.id);
  assert.equal(edited.shares.length, 4);
  assert.deepEqual(rows(t), [60000, -20000, -20000, -20000, 0]);
  assert.equal(edited.createdAt, e.createdAt);
  const another = L.addExpense(t, { ...expenseInput, amount: "100" });
  const { shares, ...legacy } = another;
  t.expenses[1] = legacy;
  assert.equal(L.summary(t).net, 90000);
  assert.equal(L.summary(t).unallocated, 10000);
  assert.equal(L.summary(t).unverifiedExpenses, 1);
  assert.throws(() => L.refundQuote(t, legacy.id), /original split/);
  assert.throws(() => L.saveExpense(t, expenseInput, legacy.id), /original split/);
  assert.throws(() => L.recordPayment(t, plan(t)[0]), /unverified/);
  assert.deepEqual(rows(t), [60000, -20000, -20000, -20000, 0]);
});
test("Refund calculations are isolated across trips and multiple partial refunds exhaust the original split exactly", () => {
  const { t, ms, e } = fixture(["A", "B", "C"], { amount: "0.11" });
  const other = fixture(["A", "B", "C"], { amount: "0.11" }).t;
  for (let i = 0; i < 11; i++) {
    L.recordRefund(t, { expenseId: e.id, recipient: ms[0], amount: 1 });
    rows(t);
  }
  assert.equal(L.summary(t).net, 0);
  assert.deepEqual(rows(t), [0, 0, 0]);
  assert.equal(L.refundQuote(t, e.id).maximum, 0);
  assert.equal(L.summary(other).net, 11);
  assert.equal(other.refunds.length, 0);
  assert.equal(new Set([...t.expenses, ...t.refunds].map((r) => r.id)).size, 12);
});


test("Percentage splits validate 100%, and archived identities receive historical refunds only", () => {
  const Ledger = require("../dist/js/ledger.js");
  const t = Ledger.newTrip("Percentage");
  const a = Ledger.addMember(t,"A"), b = Ledger.addMember(t,"B");
  const input = {description:"Stay",payer:a.id,category:"Stay",type:"Percentage",amount:"1200",custom:{[a.id]:"25",[b.id]:"75"}};
  const e = Ledger.addExpense(t,input);
  assert.deepEqual(e.shares.map((s)=>s.amount),[30000,90000]);
  assert.throws(()=>Ledger.addExpense(t,{...input,custom:{[a.id]:"25",[b.id]:"74.99"}}),/100%/);
  b.archived = true;
  const x = Ledger.addExpense(t,{...input,type:"Equal",description:"New"});
  assert.deepEqual(x.shares.map((s)=>s.member),[a.id]);
  const refund = Ledger.recordRefund(t,{expenseId:e.id,recipient:a.id,amount:40000});
  assert.deepEqual(refund.shares.map((s)=>s.amount),[10000,30000]);
  assert.equal(Ledger.summary(t).rows.reduce((n,r)=>n+r.balance,0),0);
});
