"use strict";

/* Transaction dialogs share the dashboard's native dialog, controls and storage guard. */
const TrailTransactions = ({
  getTrip, commit, modal, close, notify, showError, btn, actions,
  heading, money, esc, name, pair,
}) => {
  let expenseId, payment, confirmation;
  const field = (selector) => document.querySelector("#dialog " + selector);
  const lookup = (id) => name(id) || "Former member";
  const details = (rows) =>
    '<dl class="detail-list">' +
    rows.map(([label, value]) =>
      "<div><dt>" + label + "</dt><dd>" + value + "</dd></div>").join("") +
    "</dl>";
  const dateFormat = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium", timeStyle: "short",
  });
  const dateText = (date) => {
    const value = new Date(date);
    return Number.isFinite(value.getTime()) ? dateFormat.format(value) : "Date unavailable";
  };
  const defaultDate = () => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
      .toISOString().slice(0, 16);
  };
  const inputDate = (value) => {
    const date = new Date(value);
    if (!value || !Number.isFinite(date.getTime()))
      throw new Error("Choose a valid date and time.");
    return date.toISOString();
  };
  const amountInput = (label, value = "") =>
    '<label>' + label + ' (₹)<input name="amount" inputmode="decimal" placeholder="0.00" ' +
    'maxlength="17" value="' + esc(value) + '" required></label>';
  const dateInput = (label, value = defaultDate()) =>
    '<label>' + label + '<input type="datetime-local" name="date" value="' +
    esc(value) + '" required></label>';
  const plainButton = (action, label, id) =>
    '<button type="button" class="link-btn" data-action="' + action +
    '" data-id="' + esc(id) + '">' + label + '</button>';
  const shareRows = (shares) => details(shares.map(({member, amount}) =>
    [esc(lookup(member)), money(amount)]));
  const reversalFor = (kind, id) => (getTrip().reversals || [])
    .find((entry) => entry.kind === kind && entry.transactionId === id);

  function receiptActions(expense) {
    let quote;
    try {
      quote = Ledger.refundQuote(getTrip(), expense.id);
    } catch {
      return '<p class="help">A refund cannot be recorded without verifiable original shares.</p>';
    }
    if (!quote.maximum) return '<p class="help">This expense has been fully refunded.</p>';
    return plainButton("tx-refund", "Record Refund", expense.id);
  }

  function openRefund(id, saved = {}) {
    const quote = Ledger.refundQuote(getTrip(), id);
    if (!quote.maximum) throw new Error("This expense has been fully refunded.");
    expenseId = id;
    modal("Record Refund",
      details([
        ["Original expense", esc(quote.expense.description)],
        ["Original amount", money(quote.expense.total)],
        ["Previously refunded", money(quote.refunded)],
        ["Maximum refundable", money(quote.maximum)],
      ]) +
      '<form id="tx-refund-form" class="fields" novalidate><div class="two">' +
      amountInput("Refund amount", saved.amount) +
      '<label>Refund received by<select name="recipient">' +
      getTrip().members.map((member) =>
        '<option value="' + esc(member.id) + '"' +
        (member.id === (saved.recipient ?? quote.expense.payer) ? " selected" : "") +
        ">" + esc(member.name) + "</option>").join("") +
      "</select></label></div>" + dateInput("Refund date and time", saved.date) +
      '<label>Reason or notes (optional)<input name="notes" maxlength="200" value="' +
      esc(saved.notes) + '"></label><section aria-labelledby="tx-preview-heading">' +
      '<h3 class="field-label" id="tx-preview-heading">Refund distribution preview</h3>' +
      '<div id="tx-refund-preview" aria-live="polite"></div></section>' +
      actions("Review refund") + "</form>");
    handleInput();
  }

  function openPayment(transfer) {
    payment = { ...transfer };
    modal("Record repayment", '<div class="settle-receipt"><strong>' +
      money(payment.amount) + "</strong>" + pair(payment.from, payment.to) +
      '</div><p class="help dialog-more">Record only money actually transferred. ' +
      'Recording a repayment does not send money.</p><div class="form-actions">' +
      btn("close", "Cancel", "outline") + btn("tx-partial", "Record Partial Payment", "outline") +
      btn("tx-full", "Pay Full Amount") + "</div>");
  }

  function paymentForm(full) {
    modal(full ? "Confirm full repayment" : "Record partial payment",
      details([["Sender", esc(lookup(payment.from))], ["Receiver", esc(lookup(payment.to))],
        ["Current suggested amount", money(payment.amount)]]) +
      '<form class="fields" id="tx-payment-form" data-full="' + full + '" novalidate>' +
      (full
        ? '<div class="details-total"><span>Amount paid</span><strong>' + money(payment.amount) + "</strong></div>"
        : amountInput("Payment amount")) +
      dateInput("Payment date and time") +
      '<label>Payment method (optional)<input name="method" maxlength="60" placeholder="e.g. UPI"></label>' +
      '<label>Transaction reference or notes (optional)<input name="notes" maxlength="200"></label>' +
      '<div class="details-total"><span>Remaining on this suggestion</span>' +
      '<strong id="tx-payment-remaining" aria-live="polite"></strong></div>' +
      '<p class="help">The settlement plan is recalculated after payment.</p>' +
      actions("Confirm payment") + "</form>");
    handleInput();
  }

  function save(change, message) {
    commit((trip) => { change(trip); });
    close();
    notify(message);
  }

  function handleClick(button) {
    switch (button.dataset.action) {
      case "tx-refund":
        openRefund(button.dataset.id);
        return true;
      case "tx-refund-edit":
        if (confirmation?.kind === "refund") openRefund(confirmation.expenseId, confirmation.draft);
        return true;
      case "tx-refund-confirm": {
        if (confirmation?.kind !== "refund") return true;
        const snapshot = confirmation;
        confirmation = null;
        try {
          save((trip) => Ledger.recordRefund(trip, snapshot.data), "Refund recorded. Balances updated.");
        } catch (error) {
          confirmation = snapshot;
          throw error;
        }
        return true;
      }
      case "tx-full":
      case "tx-partial":
        paymentForm(button.dataset.action === "tx-full");
        return true;
      case "tx-reverse-refund":
      case "tx-reverse-payment": {
        const kind = button.dataset.action === "tx-reverse-refund" ? "refund" : "payment";
        const id = button.dataset.id;
        const transaction = (kind === "refund" ? getTrip().refunds : getTrip().payments)
          ?.find((entry) => entry.id === id);
        if (!transaction || Ledger.isReversed(getTrip(), kind, id))
          throw new Error("This transaction is no longer active.");
        confirmation = {kind, id};
        modal(kind === "refund" ? "Reverse this refund?" : "Undo this payment?",
          '<div class="settle-receipt"><strong>' + money(transaction.amount) + "</strong>" +
          (kind === "refund" ? '<span>' + esc(transaction.expenseDescription) + "</span>" :
            pair(transaction.from, transaction.to)) + "</div>" +
          '<p class="help dialog-more">The transaction will remain in activity history. Its effect on balances will be undone.</p>' +
          actions(kind === "refund" ? "Reverse refund" : "Undo payment", "tx-reversal-confirm"));
        return true;
      }
      case "tx-reversal-confirm": {
        const snapshot = confirmation;
        if (!snapshot?.id) return true;
        confirmation = null;
        try {
          save((trip) => Ledger.reverseTransaction(trip, snapshot.kind, snapshot.id),
            snapshot.kind === "refund" ? "Refund reversed." : "Payment reversed.");
        } catch (error) {
          confirmation = snapshot;
          throw error;
        }
        return true;
      }
      default:
        return false;
    }
  }

  function handleSubmit(form) {
    if (!["tx-refund-form", "tx-payment-form"].includes(form.id)) return false;
    const draft = Object.fromEntries(new FormData(form));
    if (form.id === "tx-refund-form") {
      const amount = Ledger.decimal(draft.amount, "Refund amount");
      const quote = Ledger.refundQuote(getTrip(), expenseId, amount);
      if (amount <= 0) throw new Error("Enter a refund amount greater than zero.");
      if (!getTrip().members.some((member) => member.id === draft.recipient))
        throw new Error("Choose the member who received the refund.");
      const data = {...draft, amount, date: inputDate(draft.date), expenseId};
      confirmation = {kind: "refund", expenseId, draft, data};
      modal("Confirm vendor refund",
        '<p>Record ' + money(amount) + " received by " + esc(lookup(draft.recipient)) +
        " against " + esc(quote.expense.description) + "?</p>" + shareRows(quote.shares) +
        '<div class="form-actions">' + btn("close", "Cancel", "outline") +
        btn("tx-refund-edit", "Edit refund", "outline") +
        btn("tx-refund-confirm", "Confirm refund") + "</div>");
    } else {
      const full = form.dataset.full === "true";
      const amount = full ? payment.amount : Ledger.decimal(draft.amount, "Payment amount");
      if (amount <= 0) throw new Error("Enter a payment amount greater than zero.");
      if (!full && amount >= payment.amount)
        throw new Error("Enter less than the suggested amount or choose Pay Full Amount.");
      const data = {...draft, from: payment.from, to: payment.to, amount, date: inputDate(draft.date)};
      const submit = form.querySelector('[type="submit"]');
      if (submit.disabled) return true;
      submit.disabled = true;
      try {
        save((trip) => Ledger.recordPayment(trip, {...data, due: payment.amount}), "Payment recorded. Member balances updated.");
      } catch (error) {
        if (form.isConnected) submit.disabled = false;
        throw error;
      }
    }
    return true;
  }

  function handleInput() {
    const refundForm = field("#tx-refund-form");
    if (refundForm) {
      const preview = field("#tx-refund-preview");
      const value = refundForm.elements.amount.value;
      if (!value) {
        preview.textContent = "Enter a refund amount to see each share.";
      } else {
        try {
          const amount = Ledger.decimal(value, "Refund amount");
          if (!amount) throw new Error("Enter a refund amount greater than zero.");
          preview.innerHTML = shareRows(Ledger.refundQuote(getTrip(), expenseId, amount).shares);
        } catch (error) {
          preview.textContent = error.message;
        }
      }
    }
    const paymentFormElement = field("#tx-payment-form");
    if (paymentFormElement) {
      let amount = 0;
      try {
        amount = paymentFormElement.dataset.full === "true" ? payment.amount :
          Ledger.decimal(paymentFormElement.elements.amount.value || "0", "Payment amount");
        if (amount > payment.amount) throw new Error();
        field("#tx-payment-remaining").textContent = money(payment.amount - amount);
      } catch {
        field("#tx-payment-remaining").textContent = "—";
      }
    }
  }

  function history() {
    const trip = getTrip();
    const entries = [
      ...(trip.payments || []).map((entry) => ({...entry, kind: "payment"})),
      ...(trip.refunds || []).map((entry) => ({...entry, kind: "refund"})),
    ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    const rows = entries.map((entry) => {
      const refund = entry.kind === "refund";
      const reversal = reversalFor(entry.kind, entry.id);
      const reversed = Ledger.isReversed(trip, entry.kind, entry.id);
      const description = refund
        ? esc(entry.expenseDescription || "Original expense") + ' · received by ' + esc(lookup(entry.recipient))
        : esc(lookup(entry.from)) + " paid " + esc(lookup(entry.to));
      const extra = [
        entry.method && "Method: " + esc(entry.method),
        entry.notes && "Notes: " + esc(entry.notes),
        reversal && "Reversed " + esc(dateText(reversal.date)),
      ].filter(Boolean);
      const receiptSummary = !refund && Number.isSafeInteger(entry.due)
        ? "<small>Suggested before payment: " + money(entry.due) +
          " · Remaining then: " + money(Math.max(0, entry.due - entry.amount)) + "</small>"
        : "";
      return '<article class="transfer tx-entry"><div class="transfer-line"><span class="tx-description">' + description +
        '</span><strong>' + money(entry.amount) +
        '</strong></div><div class="transfer-line"><small>' +
        (refund ? "Refund" : "Repayment") + " · " + esc(dateText(entry.date)) +
        '</small><span class="pending-tag">' + (reversed ? "Reversed" : "Active") +
        "</span></div>" + receiptSummary +
        (extra.length ? "<small>" + extra.join("<br>") + "</small>" : "") +
        (refund ? "<details><summary>Individual refund shares</summary>" +
          shareRows(entry.shares || []) + "</details>" : "") +
        (!reversed ? '<div class="card-bottom">' +
          plainButton(refund ? "tx-reverse-refund" : "tx-reverse-payment",
            refund ? "Reverse Refund" : "Undo Payment", entry.id) + "</div>" : "") +
        "</article>";
    }).join("");
    return '<section class="panel">' + heading("Activity history", "clock") +
      (rows ? '<div class="pending-list">' + rows + "</div>" :
        '<div class="empty"><p>Actual payments and vendor refunds will appear here.</p></div>') +
      "</section>";
  }

  return {receiptActions, history, openPayment, handleClick, handleSubmit, handleInput};
};
