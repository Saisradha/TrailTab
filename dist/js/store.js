/* Keep the existing LocalStorage key; version 2 wraps individually saved trips. */
"use strict";
const TripStore = (() => {
  const valid = (n) => Number.isSafeInteger(n) && n >= 0;
  const hasDate = (s) => typeof s === "string" && Number.isFinite(Date.parse(s));
  function check(ok) {
    if (!ok) throw new Error("Invalid saved trip data.");
  }
  function originalShares(e, members) {
    return Array.isArray(e.shares) && e.shares.length > 0 &&
      new Set(e.shares.map((s) => s?.member)).size === e.shares.length &&
      e.shares.every((s) => s && members.has(s.member) &&
        [s.amount, s.base, s.extra].every(valid) && s.base + s.extra === s.amount) &&
      e.shares.reduce((n, s) => n + BigInt(s.amount), 0n) === BigInt(e.total) &&
      e.shares.reduce((n, s) => n + BigInt(s.base), 0n) === BigInt(e.base) &&
      e.shares.reduce((n, s) => n + BigInt(s.extra), 0n) === BigInt(e.surcharge);
  }
  function normalizeTrip(t, id) {
    check(t && t.version === 1 && typeof t.title === "string" && t.title.trim() &&
      [t.members, t.expenses, t.payments].every(Array.isArray));
    const members = new Set(t.members.map((m) => m.id));
    check(t.members.every((m) => typeof m.id === "string" && m.id &&
      typeof m.name === "string" && m.name.trim()) && members.size === t.members.length);
    const ids = new Set();
    const ident = (x) => {
      check(x && typeof x.id === "string" && x.id && !ids.has(x.id));
      ids.add(x.id);
    };
    const expenses = t.expenses.map((e) => {
      ident(e);
      check(members.has(e.payer) && ["Stay","Food","Transport","Activities","Other"].includes(e.category) &&
        ["Equal","Custom","Percentage"].includes(e.type) && typeof e.description === "string" &&
        [e.base,e.rate,e.surcharge,e.total].every(valid) && e.base + e.surcharge === e.total && e.total > 0);
      return originalShares(e, members) ? e : { ...e, unverifiedShares: true };
    });
    check(expenses.reduce((n,e) => n + BigInt(e.total), 0n) <= BigInt(Number.MAX_SAFE_INTEGER));
    t.payments.forEach((p) => {
      ident(p);
      check(members.has(p.from) && members.has(p.to) && p.from !== p.to &&
        valid(p.amount) && p.amount > 0 && hasDate(p.date));
    });
    const refunds = t.refunds ?? [], reversals = t.reversals ?? [];
    check(Array.isArray(refunds) && Array.isArray(reversals));
    const expenseMap = new Map(expenses.map((e) => [e.id,e]));
    refunds.forEach((f) => {
      ident(f);
      check(typeof f.expenseId === "string" && typeof f.expenseDescription === "string" &&
        members.has(f.recipient) && hasDate(f.date) && valid(f.amount) && f.amount > 0 &&
        Array.isArray(f.shares) && f.shares.length &&
        new Set(f.shares.map((s) => s?.member)).size === f.shares.length &&
        f.shares.every((s) => s && members.has(s.member) && valid(s.amount)) &&
        f.shares.reduce((n,s) => n + BigInt(s.amount),0n) === BigInt(f.amount));
    });
    const paymentIds = new Set(t.payments.map((p) => p.id));
    const refundIds = new Set(refunds.map((f) => f.id));
    const reversed = new Set();
    reversals.forEach((r) => {
      ident(r);
      check(hasDate(r.date) && (r.kind === "payment" ? paymentIds.has(r.transactionId) :
        r.kind === "refund" && refundIds.has(r.transactionId)) && !reversed.has(r.transactionId));
      reversed.add(r.transactionId);
    });
    const activeTotals = new Map(), activeShares = new Map();
    refunds.filter((f) => !reversed.has(f.id)).forEach((f) => {
      const e = expenseMap.get(f.expenseId);
      check(e && !e.unverifiedShares);
      const original = new Map(e.shares.map((s) => [s.member,s.amount]));
      check(f.shares.every((s) => original.has(s.member)) && f.shares.length === original.size);
      const credits = activeShares.get(e.id) ?? new Map();
      f.shares.forEach((s) => {
        const credit = (credits.get(s.member) ?? 0n) + BigInt(s.amount);
        check(credit <= BigInt(original.get(s.member)));
        credits.set(s.member,credit);
      });
      activeShares.set(e.id,credits);
      const amount = (activeTotals.get(e.id) ?? 0n) + BigInt(f.amount);
      check(amount <= BigInt(e.total));
      activeTotals.set(e.id,amount);
    });
    const budget = t.budget ?? null;
    check(budget === null || (valid(budget) && budget > 0));
    return { ...t, id, expenses, refunds, reversals, budget };
  }
  function parse(raw) {
    const data = JSON.parse(raw);
    if (data?.version === 1) {
      const id = "legacy-trip";
      return { version: 2, activeTripId: id, trips: [normalizeTrip(data,id)] };
    }
    check(data?.version === 2 && Array.isArray(data.trips));
    const ids = new Set();
    const trips = data.trips.map((t) => {
      check(typeof t.id === "string" && t.id && !ids.has(t.id));
      ids.add(t.id);
      return normalizeTrip(t,t.id);
    });
    check(ids.has(data.activeTripId));
    return {version:2,activeTripId:data.activeTripId,trips};
  }
  function fresh(trip) {
    const id = globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
    return normalizeTrip(trip,id);
  }
  const active = (book) => book.trips.find((t) => t.id === book.activeTripId);
  function create(trip) {
    const t = fresh(trip);
    return {version:2,activeTripId:t.id,trips:[t]};
  }
  return {parse, fresh, active, create, normalizeTrip};
})();
if (typeof module !== "undefined" && module.exports) module.exports = TripStore;
