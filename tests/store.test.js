"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Ledger = require("../dist/js/ledger.js");
const Store = require("../dist/js/store.js");
test("v1 migration keeps members, expense snapshots, completed payments and identifiers", () => {
  const trip = Ledger.sample();
  const p = Ledger.settlements(Ledger.summary(trip).rows)[0];
  Ledger.recordPayment(trip,p);
  const book = Store.parse(JSON.stringify(trip));
  assert.deepEqual(Store.active(book).expenses,trip.expenses);
  assert.deepEqual(Store.active(book).members,trip.members);
  assert.deepEqual(Store.active(book).payments,trip.payments);
  assert.deepEqual(Store.parse(JSON.stringify(book)),book);
});
test("separate budgets and unknown original shares survive serialization", () => {
  const original = Ledger.sample();
  delete original.expenses[0].shares;
  original.budget = 2000000;
  const book = Store.parse(JSON.stringify(original));
  const other = Store.fresh(Ledger.newTrip("Second trip"));
  other.budget = 150000;
  book.trips.push(other);
  book.activeTripId = other.id;
  const persisted = Store.parse(JSON.stringify(book));
  assert.equal(persisted.trips[0].budget,2000000);
  assert.equal(Store.active(persisted).budget,150000);
  assert.equal(persisted.trips[0].expenses[0].unverifiedShares,true);
  assert.equal(persisted.trips[0].expenses[0].shares,undefined);
});

test("reload preserves reversed refunds after receipt deletion and reversed payments", () => {
  const trip = Ledger.sample();
  const payment = Ledger.recordPayment(trip, {
    ...Ledger.settlements(Ledger.summary(trip).rows)[0],
    amount: 40000,
  });
  const expense = trip.expenses[0];
  const refund = Ledger.recordRefund(trip, {
    expenseId: expense.id, recipient: expense.payer, amount: 12345,
  });
  Ledger.reverseTransaction(trip, "refund", refund.id);
  Ledger.reverseTransaction(trip, "payment", payment.id);
  Ledger.deleteExpense(trip, expense.id);

  const book = Store.parse(JSON.stringify(Store.create(trip)));
  const restored = Store.active(book);
  assert.deepEqual(restored.refunds, [refund]);
  assert.deepEqual(restored.payments, [payment]);
  assert.equal(restored.reversals.length, 2);
  assert.equal(Ledger.isReversed(restored, "refund", refund.id), true);
  assert.equal(Ledger.isReversed(restored, "payment", payment.id), true);
  assert.equal(Ledger.summary(restored).refunded, 0);
  assert.deepEqual(Ledger.summary(restored), Ledger.summary(trip));
});

test("reload rejects refund history exceeding the original receipt or member share", () => {
  const trip = Ledger.sample();
  const expense = trip.expenses[0];
  Ledger.recordRefund(trip, {
    expenseId: expense.id, recipient: expense.payer, amount: 100000,
  });
  const other = Store.create(trip);
  const badTotal = JSON.parse(JSON.stringify(other));
  const refund = Store.active(badTotal).refunds[0];
  refund.amount = expense.total + 1;
  refund.shares[0].amount += refund.amount - 100000;
  assert.throws(() => Store.parse(JSON.stringify(badTotal)), /Invalid saved trip/);

  const badShare = JSON.parse(JSON.stringify(other));
  const invalid = Store.active(badShare).refunds[0];
  invalid.shares[0].amount = expense.shares[0].amount + 1;
  invalid.shares[1].amount = 0;
  invalid.shares[2].amount = 0;
  invalid.shares[3].amount = 0;
  invalid.amount = invalid.shares[0].amount;
  assert.throws(() => Store.parse(JSON.stringify(badShare)), /Invalid saved trip/);
});

test("reload rejects duplicate or missing reversal targets", () => {
  const trip = Ledger.sample();
  const payment = Ledger.recordPayment(trip, Ledger.settlements(Ledger.summary(trip).rows)[0]);
  const reversal = Ledger.reverseTransaction(trip, "payment", payment.id);
  const book = Store.create(trip);

  const duplicate = JSON.parse(JSON.stringify(book));
  Store.active(duplicate).reversals.push({ ...reversal, id: "duplicate-reversal" });
  assert.throws(() => Store.parse(JSON.stringify(duplicate)), /Invalid saved trip/);

  const missing = JSON.parse(JSON.stringify(book));
  Store.active(missing).reversals[0].transactionId = "missing-payment";
  assert.throws(() => Store.parse(JSON.stringify(missing)), /Invalid saved trip/);
});

test("reload verifies receipt base and surcharge allocations independently", () => {
  const trip = Ledger.sample();
  const payer = trip.members[0].id;
  const taxed = Ledger.addExpense(trip, {
    description: "Cafe", amount: "100", payer, category: "Food",
    type: "Equal", rate: "10",
  });
  const book = Store.create(trip);
  const valid = Store.active(Store.parse(JSON.stringify(book)));
  assert.deepEqual(valid.expenses.find(e => e.id === taxed.id), taxed);

  // Preserve the per-person and receipt totals, but corrupt the tax breakdown.
  const invalid = JSON.parse(JSON.stringify(book));
  const receipt = Store.active(invalid).expenses.find(e => e.id === taxed.id);
  receipt.shares[0].base -= 1;
  receipt.shares[0].extra += 1;
  const restored = Store.active(Store.parse(JSON.stringify(invalid)));
  assert.equal(restored.expenses.find(e => e.id === taxed.id).unverifiedShares, true);
  const summary = Ledger.summary(restored);
  assert.equal(summary.total, Ledger.summary(trip).total);
  assert.equal(summary.unallocated, taxed.total);
  assert.equal(summary.unverifiedExpenses, 1);
});
