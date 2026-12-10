"use strict";
(() => {
  const $ = (s) => document.querySelector(s);
  const dashboard = $("#dashboard"),
    dialog = $("#dialog");
  const storageKey = "trailtab.trip.v1";
  const glyphs = {
    mountain: "M2 19 9 6l5 8 3-5 5 10H2Zm4-7 3 1 2-2",
    sliders: "M3 7h7m4 0h7M3 17h11m4 0h3M10 4v6m6 4v6",
    pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Zm-5 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
    wallet: "M4 7h15v13H4a1 1 0 0 1-1-1V6l13-3v4m3 5h-5v4h5",
    group:
      "M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m10-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-3a4 4 0 0 1 0 7m2 4a4 4 0 0 1 3 4v1",
    move: "M3 7h16m-4-4 4 4-4 4m6 6H5m4-4-4 4 4 4",
    arrow: "M4 12h15m-5-5 5 5-5 5",
    book: "M4 4h14a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2V4Zm0 13h16M8 5v11",
    stay: "M3 20V7m18 13v-8H3m3 0V7h6v5m0-5h5a4 4 0 0 1 4 4M3 17h18",
    food: "M4 3v5c0 4 6 4 6 0V3M7 3v18m11 0v-8h-4c0-5 1-9 4-10v10",
    transport: "M4 14 6 8h12l2 6m-17 0h18v5H3v-5Zm3 5v2m12-2v2M7 16h1m8 0h1",
    activities:
      "M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4V6Zm12 0v2m0 2v2m0 2v2",
    other: "M3 5h8l9 9-7 7-10-10V5Zm5 3h.01",
    plus: "M12 5v14M5 12h14",
    check: "m4 12 5 5 11-11",
    down: "m6 9 6 6 6-6",
    close: "m6 6 12 12M6 18 18 6",
    clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v6l4 2",
    flag: "M5 21V4c4-3 8 3 14 0v10c-6 3-10-3-14 0",
    reset: "M3 10a9 9 0 1 1 1 8M3 4v6h6",
  };
  const icon = (name) =>
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    glyphs[name] +
    '"/></svg>';
  document
    .querySelectorAll("[data-icon]")
    .forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
  const esc = (x) =>
    String(x ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const nf = new Intl.NumberFormat("en-IN");
  const money = (paise) => {
    const n = BigInt(Math.abs(paise));
    const coins = n % 100n;
    return (
      (paise < 0 ? "−" : "") +
      "₹" +
      nf.format(n / 100n) +
      (coins ? "." + String(coins).padStart(2, "0") : "")
    );
  };
  const plural = (n, noun) => n + " " + noun + (n === 1 ? "" : "s");
  const name = (id) => trip.members.find((m) => m.id === id)?.name || "";
  const avatar = (m, i) =>
    '<span aria-hidden="true" class="avatar av' +
    (i % 6) +
    '">' +
    esc([...m.name][0].toLocaleUpperCase()) +
    "</span>";
  const pair = (from, to) =>
    '<span class="person-pair"><span>' +
    esc(name(from)) +
    "</span>" +
    icon("arrow") +
    '<span class="visually-hidden"> pays </span><span>' +
    esc(name(to)) +
    "</span></span>";
  let book, trip,
    previous = null,
    canStore = true,
    corrupt = false,
    filter = "All",
    pending = [],
    toastTimer;
  function storageWarning(message) {
    const el = $("#storage-warning");
    el.textContent = message;
    el.hidden = !message;
  }
  const loadTrip = (raw) => TripStore.parse(raw);
  function selectBook(next) { book = next; trip = TripStore.active(book); }
  try { previous = localStorage.getItem(storageKey); } catch { canStore = false; }
  try {
    selectBook(previous ? loadTrip(previous) : TripStore.create(Ledger.sample()));
  } catch {
    corrupt = true;
    selectBook(TripStore.create(Ledger.sample()));
    storageWarning("The saved trip could not be read. Restore the sample in Trip settings to replace unreadable data.");
  }
  if (!previous && canStore) {
    try {
      const raw = JSON.stringify(book);
      localStorage.setItem(storageKey, raw);
      previous = raw;
    } catch { canStore = false; }
  }
  if (!canStore) storageWarning("Browser storage is unavailable. Changes will last for this tab only.");
  function commitBook(change, allowReplace = false) {
    if (corrupt && !allowReplace) throw Error("Restore the sample before making changes.");
    const next = JSON.parse(JSON.stringify(book));
    change(next);
    const raw = JSON.stringify(next);
    const checked = loadTrip(raw);
    if (canStore) {
      if (localStorage.getItem(storageKey) !== previous) {
        sync();
        throw Error("The trip changed in another tab. Review it and try again.");
      }
      try { localStorage.setItem(storageKey, raw); } catch {
        throw Error("The browser could not save this change. Free browser storage and try again.");
      }
    }
    selectBook(checked);
    previous = raw;
    if (corrupt) { corrupt = false; storageWarning(""); }
    render();
  }
  function commit(change) { commitBook((next) => change(TripStore.active(next))); }
  function createTrip(newTrip, allowReplace = false) {
    const entry = TripStore.fresh(newTrip);
    commitBook((next) => {
      if (corrupt && allowReplace) next.trips = [];
      next.trips.push(entry);
      next.activeTripId = entry.id;
    }, allowReplace);
    filter = "All";
    location.hash = "overview";
    render();
  }
  function sync() {
    const raw = localStorage.getItem(storageKey);
    if (raw === previous) return;
    const before = trip.id;
    try {
      selectBook(raw ? loadTrip(raw) : TripStore.create(Ledger.sample()));
      corrupt = false;
    } catch {
      previous = raw;
      corrupt = true;
      storageWarning("The saved trip could not be read. Restore the sample in Trip settings.");
      return;
    }
    previous = raw;
    if (before !== trip.id) filter = "All";
    if (dialog.open) dialog.close();
    storageWarning("");
    render();
  }
  window.addEventListener("storage", (e) => {
    if (canStore && (e.key === storageKey || e.key === null)) sync();
  });
  function notify(text) {
    clearTimeout(toastTimer);
    $("#toast").textContent = text;
    toastTimer = setTimeout(() => ($("#toast").textContent = ""), 4200);
  }
  const btn = (action, label, style = "pine", symbol = "") =>
    '<button type="button" class="btn ' +
    style +
    '" data-action="' +
    action +
    '">' +
    (symbol ? icon(symbol) : "") +
    label +
    "</button>";
  const heading = (label, symbol, right = "") =>
    '<div class="panel-head"><div class="heading-group">' +
    icon(symbol) +
    "<h2>" +
    label +
    "</h2></div>" +
    right +
    "</div>";
  const totalBar = (label, value) =>
    '<div class="table-foot"><span>' +
    label +
    "</span><strong>" +
    money(value) +
    "</strong></div>";
  const pct = new Intl.NumberFormat("en-IN", {maximumFractionDigits:2});
  const decimalText = (paise) => {const n=BigInt(paise);return String(n/100n)+"."+String(n%100n).padStart(2,"0");};
  let lastBudgetTrip, lastBudgetWidth;
  function budgetPanel(s) {
    const b = Insights.budget(trip, s.net);
    const oldWidth = lastBudgetTrip === trip.id ? lastBudgetWidth : b.visualPercentage;
    lastBudgetTrip = trip.id; lastBudgetWidth = b.visualPercentage;
    const rounded = Math.round(b.percentage*100)/100;
    const percentage = rounded === 100 && b.status === "exceeded" ? ">100" :
      [75,90,100].includes(rounded) && rounded > b.percentage ? "<"+rounded : pct.format(b.percentage);
    const message = {
      normal: "Spending is within budget.",
      approaching: "You have used " + percentage + "% of your trip budget.",
      critical: "Warning! You have used " + percentage + "% of your trip budget.",
      full: "You have reached your trip budget limit.",
      exceeded: "You have exceeded your trip budget by " + money(-b.remaining) + ".",
    }[b.status];
    return '<section class="panel budget-panel">' +
      heading("Trip budget","wallet",btn("budget-edit",b.configured ? "Edit budget" : "Set budget","outline")) +
      (b.configured ? '<div class="budget-body"><dl class="budget-values">' +
        [["Total budget",money(b.limit)],["Total spent",money(b.spent)],["Remaining",money(b.remaining)],["Used",percentage+"%"]].map(([k,v]) =>
          "<div><dt>"+k+"</dt><dd>"+v+"</dd></div>").join("") +
        '</dl><div class="budget-track '+b.status+'" role="progressbar" aria-label="Trip budget used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+b.visualPercentage+
        '" aria-valuetext="'+percentage+' percent used"><span data-width="'+b.visualPercentage+'" style="width:'+oldWidth+
        '%"></span></div><p class="budget-message">'+message+'</p></div>'
        : '<p class="budget-empty">Set a spending limit for this trip. Net spending so far: <strong>'+money(b.spent)+'</strong>.</p>') + "</section>";
  }
  function budgetForm() {
    modal("Trip budget", '<form id="budget-form" class="fields" novalidate><label>Total budget (₹)<input name="amount" inputmode="decimal" value="' +
      (trip.budget ? decimalText(trip.budget) : "") + '" placeholder="20000" required></label>' +
      '<p class="help">Refunds reduce spending. Group repayments don’t affect the budget.</p>' +
      actions("Save budget") + (trip.budget ? btn("budget-remove","Remove budget","outline") : "") + '</form>');
  }
  function hero() {
    return (
      '<section class="hero"><div class="hero-body"><div class="eyebrow">' +
      icon("pin") +
      " Group travel ledger</div><h1>" +
      esc(trip.title) +
      '</h1><button class="crew-btn" data-action="members"><span class="avatars">' +
      trip.members.filter((m) => !m.archived).slice(0, 4).map(avatar).join("") +
      '</span><span class="crew-link">' +
      plural(trip.members.filter((m) => !m.archived).length, "active member") +
      "</span>" +
      icon("down") +
      "</button></div></section>"
    );
  }
  function stats(s) {
    const same = s.rows.every((r) => r.share === s.rows[0].share) && !s.refunded;
    const avg = s.rows.length
      ? Number(
          (BigInt(s.net) * 2n + BigInt(s.rows.length)) /
            (2n * BigInt(s.rows.length)),
        )
      : 0;
    const cards = [
      [
        "Total spent",
        money(s.net),
        plural(trip.expenses.length, "expense") + " logged",
        "wallet",
        "primary",
      ],
      [
        same ? "Per person" : "Average share",
        money(avg),
        "Across " + plural(trip.members.length, "member"),
        "group",
        "",
      ],
      [
        "To settle",
        money(s.outstanding),
        plural(pending.length, "repayment") + " pending",
        "move",
        "",
      ],
    ];
    return (
      '<div class="row stats">' +
      cards
        .map(
          ([label, value, note, symbol, style]) =>
            '<div class="col-4"><div class="stat ' +
            style +
            '"><small>' +
            label +
            "</small><strong>" +
            value +
            '</strong><span class="sub">' +
            note +
            '</span><span class="medal ' +
            (symbol === "move" ? "rust" : "") +
            '">' +
            icon(symbol) +
            "</span></div></div>",
        )
        .join("") +
      "</div>"
    );
  }
  function expenseTable(items, full = false) {
    let rows = items
      .map(
        (e) =>
          '<tr><td><button class="row-link" data-action="receipt" data-id="' +
          esc(e.id) +
          '"><span class="cat-icon c-' +
          e.category.toLowerCase() +
          '">' +
          icon(e.category.toLowerCase()) +
          '</span><span><span class="expense-title">' +
          esc(e.description) +
          "</span><small>" +
          esc(e.category) +
          "</small></span></button></td><td>" +
          esc(name(e.payer)) +
          '</td><td class="split-col">' +
          e.type +
          '</td><td class="numeric">' +
          money(e.total) +
          "</td></tr>",
      )
      .join("");
    let content = rows
      ? '<table class="expenses" aria-label="Expenses"><thead><tr><th>Expense</th><th>Paid by</th><th class="split-col">Split</th><th class="numeric">Amount</th></tr></thead><tbody>' +
        rows +
        "</tbody></table>" +
        totalBar(
          full && filter !== "All"
            ? "Category total"
            : full || items.length === trip.expenses.length
              ? "Ledger total"
              : "Shown total",
          items.reduce((n, e) => n + e.total, 0),
        )
      : '<div class="empty"><strong>' +
        (!trip.expenses.length
          ? "The ledger is open."
          : "No expenses in this category.") +
        "</strong><p>" +
        (!trip.expenses.length
          ? "Add your first expense to start splitting."
          : "Choose another category to view its receipts.") +
        "</p></div>";
    return (
      '<section class="panel">' +
      heading(
        "Expense ledger",
        "book",
        btn("expense", "Add expense", "pine", "plus"),
      ) +
      content +
      (!full && trip.expenses.length > 4
        ? '<div class="card-bottom"><a class="link-btn" href="#expenses">View all expenses</a></div>'
        : "") +
      "</section>"
    );
  }
  function transfers(full = false) {
    let list = pending
      .map(
        (p, i) =>
          '<div class="transfer"><div class="transfer-line">' +
          pair(p.from, p.to) +
          "<strong>" +
          money(p.amount) +
          '</strong></div><div class="transfer-line"><span class="pending-tag">Pending</span><button class="chip" data-action="settle" data-index="' +
          i +
          '">' +
          icon("check") +
          "Record payment</button></div></div>",
      )
      .slice(0, full ? undefined : 3);
    let body = pending.length
      ? '<div class="pending-list">' + list.join("") + "</div>"
      : '<div class="empty complete"><strong>' +
        icon("check") +
        (trip.expenses.length ? "All expenses settled" : "No repayments yet") +
        "</strong><p>" +
        (trip.expenses.length
          ? "Every member’s balance is zero."
          : "Repayments appear after expenses are added.") +
        "</p></div>";
    return (
      '<section class="panel">' +
      heading(
        "Settlements",
        "move",
        '<span class="meta-count">' + pending.length + " open</span>",
      ) +
      body +
      (!full
        ? '<div class="card-bottom"><a class="link-btn" href="#settlements">View settlements &amp; history</a></div>'
        : "") +
      "</section>"
    );
  }
  function balances(s) {
    const body = s.rows
      .map(
        (r, i) =>
          '<tr><td><span class="person">' +
          avatar(r, i) +
          esc(r.name) +
          '</span></td><td class="numeric">' +
          money(r.paid) +
          '</td><td class="numeric">' +
          money(r.share) +
          '</td><td class="numeric ' +
          (r.balance > 0 ? "positive" : r.balance < 0 ? "negative" : "") +
          '">' +
          (r.balance > 0 ? "+" : "") +
          money(r.balance) +
          "</td></tr>",
      )
      .join("");
    return (
      '<section class="panel balance-panel">' +
      heading(
        "Member balances",
        "group",
        btn("members", "Members", "outline"),
      ) +
      (body
        ? '<table class="balances"><thead><tr><th>Member</th><th class="numeric">Paid</th><th class="numeric">Share</th><th class="numeric">Balance</th></tr></thead><tbody>' +
          body +
          '</tbody></table><p class="balance-note">Positive balances receive money. Negative balances owe money.</p>'
        : '<div class="empty"><p>Add your first member to open the balance sheet.</p></div>') +
      "</section>"
    );
  }
  function render() {
    const view = ["expenses", "settlements"].includes(location.hash.slice(1))
      ? location.hash.slice(1)
      : "overview";
    document.querySelectorAll("nav a").forEach((a) => {
      if (a.hash === "#" + view) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    const s = Ledger.summary(trip);
    pending = Ledger.settlements(s.rows);
    const pageHeader = (title) =>
      '<div class="page-head"><div><div class="eyebrow">' +
      icon("mountain") +
      esc(trip.title) +
      "</div><h1>" +
      title +
      "</h1></div></div>";
    if (view === "overview")
      dashboard.innerHTML =
        hero() +
        stats(s) + budgetPanel(s) +
        '<div class="board"><div class="row layout"><div class="col-12 col-lg-7">' +
        expenseTable(trip.expenses.slice(-4)) +
        '</div><div class="col-12 col-lg-5">' +
        transfers() +
        "</div></div></div>" +
        balances(s);
    if (view === "expenses")
      dashboard.innerHTML =
        pageHeader("Trip expenses") +
        '<div class="filter-bar" aria-label="Filter by category">' +
        ["All", ...Ledger.categories]
          .map(
            (c) =>
              '<button class="chip" data-action="filter" data-category="' +
              c +
              '" aria-pressed="' +
              (filter === c) +
              '">' +
              c +
              "</button>",
          )
          .join("") +
        "</div>" +
        expenseTable(
          trip.expenses.filter(
            (e) => filter === "All" || e.category === filter,
          ),
          true,
        );
    if (view === "settlements")
      dashboard.innerHTML =
        pageHeader("Settle the trip") +
        '<div class="row layout"><div class="col-12 col-lg-6">' +
        transfers(true) +
        '</div><div class="col-12 col-lg-6">' +
        tx.history() +
        "</div></div>" +
        balances(s);
    if (s.unverifiedExpenses) dashboard.insertAdjacentHTML("afterbegin", '<p class="notice" role="status">Some older receipts lack reliable original shares. Their spending is counted, but balances are incomplete and new repayments are disabled.</p>');
    const bar = dashboard.querySelector(".budget-track span");
    if (bar) requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = bar.dataset.width + "%"; }));
    $("#save-status").textContent = corrupt
      ? "Saved trip needs attention"
      : canStore
        ? "Saved on this device"
        : "Session only";
    document.title = "TrailTab · " + trip.title;
  }
  window.addEventListener("hashchange", () => {
    render();
    window.scrollTo(0, 0);
  });
  function modal(title, body) {
    $("#dialog-body").innerHTML =
      '<div class="form-head"><h2 id="dialog-title" class="compact-title">' +
      esc(title) +
      '</h2><button class="icon-button" aria-label="Close dialog" data-action="close">' +
      icon("close") +
      '</button></div><div class="modal-content">' +
      body +
      '<p class="error dialog-more" id="error" role="alert" hidden></p></div>';
    if (!dialog.open) dialog.showModal();
    (
      dialog.querySelector("input:not([type=radio]), select") ||
      dialog.querySelector(".form-head button")
    )?.focus();
  }
  function showError(message) {
    if (!dialog.open) {
      notify(message);
      return;
    }
    const el = $("#error");
    el.textContent = message;
    el.hidden = false;
    el.scrollIntoView({ block: "nearest" });
  }
  const actions = (label, action = "") =>
    '<div class="form-actions">' +
    btn("close", "Cancel", "outline") +
    (action
      ? btn(action, label)
      : '<button class="btn pine" type="submit">' + label + "</button>") +
    "</div>";
  function members() {
    modal(
      "Trip members",
      '<div class="member-list">' +
        trip.members
          .map(
            (m, i) =>
              '<span class="person member-pill">' +
              avatar(m, i) +
              esc(m.name) + (m.archived ? " (archived)" : "") +
              '<button type="button" class="link-btn" data-action="member-archive" data-id="' + esc(m.id) + '">' + (m.archived ? "Restore" : "Archive") + "</button></span>",
          )
          .join("") +
        '</div><form id="member-form" class="fields" novalidate><label>Member name<input name="name" placeholder="e.g. Ananya" maxlength="40" required></label><p class="help">Archived members are excluded from new expenses. Earlier shares and payment history stay with the original group.</p><div class="form-actions">' +
        btn("close", "Done", "outline") +
        '<button type="submit" class="btn pine">Add member</button></div></form>',
    );
  }
  let editExpenseId = null, expenseDraft = null, openedReceipt = null;
  const editTarget = () => trip.expenses.find((e) => e.id === editExpenseId);
  const expenseMembers = () => editTarget()
    ? editTarget().shares.map((s) => trip.members.find((m) => m.id === s.member))
    : trip.members.filter((m) => !m.archived);
  function saveExpense(input, confirmed = false) {
    const existing = editTarget();
    const draft = Ledger.buildExpense({...trip,members:expenseMembers()}, input, Boolean(existing));
    const signal = Insights.detect(trip, draft, {excludeId:editExpenseId});
    if (!confirmed && (signal.duplicate || signal.high)) {
      expenseDraft = input;
      const line = (label,e) => '<div><dt>'+label+'</dt><dd><strong>'+esc(e.description)+
        '</strong><small>'+esc(e.category)+' · '+esc(name(e.payer))+' · '+money(e.total)+
        (e.createdAt ? ' · '+esc(new Date(e.createdAt).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})) : "")+'</small></dd></div>';
      modal("Expense Detective",
        (signal.duplicate ? "<p>This expense looks similar to an existing expense. Are you sure you want to continue?</p>" : "")+
        (signal.high ? "<p>This expense is significantly higher than your usual spending in this category.</p>" : "")+
        '<dl class="detail-list expense-comparison">'+(signal.duplicate ? line("Existing expense",signal.duplicate) : "")+
        line("New entry",draft)+(signal.high ? '<div><dt>Category average</dt><dd>'+money(Math.round(signal.average))+'</dd></div>' : "") +
        '</dl><div class="form-actions">'+btn("close","Cancel","outline")+btn("expense-revise","Edit Expense","outline")+btn("expense-continue","Add Anyway")+'</div>');
      return;
    }
    commit((t) => {Ledger.saveExpense(t,input,editExpenseId);});
    expenseDraft = null; editExpenseId = null; filter = "All";
    render(); dialog.close();
    notify(existing ? "Expense updated." : "Expense added to the ledger.");
  }
  function expense(id = null,draft = null) {
    editExpenseId = id;
    if (!draft) expenseDraft = null;
    const existing = editTarget();
    if (id && (!existing || existing.unverifiedShares || Ledger.activeRefunds(trip).some((f) => f.expenseId === id)))
      throw Error("This receipt cannot be edited while it has active refunds or missing original shares.");
    const participants = expenseMembers();
    if (!participants.length) {
      members();
      showError("Add a member before entering an expense.");
      return;
    }
    modal(
      existing ? "Edit expense" : "Add expense",
      '<form id="expense-form" class="fields" novalidate><label>Description<input name="description" maxlength="80" placeholder="e.g. Tea garden lunch" required></label><div class="two"><label>Base amount (₹)<input name="amount" inputmode="decimal" placeholder="0.00"></label><label>Tax / tip (%)<input name="rate" inputmode="decimal" placeholder="0" value="0"></label></div><div class="two"><label>Paid by<select name="payer">' +
        participants
          .map(
            (m) =>
              '<option value="' + esc(m.id) + '">' + esc(m.name) + "</option>",
          )
          .join("") +
        '</select></label><label>Category<select name="category">' +
        Ledger.categories.map((c) => "<option>" + c + "</option>").join("") +
        '</select></label></div><fieldset class="fieldset"><legend class="field-label">Split type</legend><div class="choice">' +
        ["Equal", "Custom", "Percentage"]
          .map(
            (t, i) =>
              '<label><input type="radio" name="type" value="' +
              t +
              '" ' +
              (!i ? "checked" : "") +
              "><span>" +
              t +
              " split</span></label>",
          )
          .join("") +
        '</div></fieldset><div id="custom-fields" hidden><p id="split-help" class="help">Enter each member’s share before tax or tip.</p><div class="custom-grid">' +
        participants
          .map(
            (m) =>
              "<label>" +
              esc(m.name) +
              ' <input data-member="' +
              esc(m.id) +
              '" inputmode="decimal" value="0"></label>',
          )
          .join("") +
        '</div><div id="custom-total" class="receipt-line"></div></div><div class="details-total"><span>Total with tax / tip</span><strong id="preview-total">₹0</strong></div>' +
        actions("Save expense") +
        "</form>",
    );
    const f = $("#expense-form");
    const values = draft || (existing && {
      description:existing.description,amount:decimalText(existing.base),rate:decimalText(existing.rate),
      payer:existing.payer,category:existing.category,type:existing.type,
      custom:Object.fromEntries(existing.shares.map((s) => [s.member,decimalText(existing.type === "Percentage" ? s.weight ?? 0 : s.base)])),
    });
    if (values) {
      for (const field of ["description","amount","rate","payer","category","type"]) f.elements[field].value = values[field];
      f.querySelectorAll("[data-member]").forEach((el)=>{el.value=values.custom?.[el.dataset.member] ?? "0";});
      updatePreview();
    }
  }
  function inputExpense() {
    const form = $("#expense-form");
    const input = Object.fromEntries(new FormData(form));
    input.custom = Object.fromEntries(
      [...form.querySelectorAll("[data-member]")].map((el) => [
        el.dataset.member,
        el.value,
      ]),
    );
    return input;
  }
  function updatePreview() {
    const input = inputExpense();
    $("#custom-fields").hidden = input.type === "Equal";
    $("#split-help").textContent = input.type === "Percentage" ? "Enter each member’s percentage. Shares must total 100%." : "Enter each member’s rupee share before tax or tip. Enter 0 for anyone sitting out.";
    try {
      const e = Ledger.buildExpense({...trip,members:expenseMembers()}, {
        ...input,
        type: "Equal",
        description: "Preview",
      }, Boolean(editTarget()));
      $("#preview-total").textContent = money(e.total);
    } catch {
      $("#preview-total").textContent = input.amount ? "—" : "₹0";
    }
    if (input.type !== "Equal") {
      try {
        const defined = Object.values(input.custom).reduce(
          (n, x) => n + Ledger.decimal(x || "0"),
          0,
        );
        const base = Ledger.decimal(input.amount || "0");
        $("#custom-total").textContent =
          input.type === "Percentage" ? "Assigned " + pct.format(defined/100) + "% of 100%" : "Assigned " + money(defined) + " of " + money(base);
      } catch {
        $("#custom-total").textContent =
          "Use positive amounts or zero, with up to two decimal places.";
      }
    }
  }
  function receipt(e) {
    if (!e) throw Error('This expense is no longer available.');
    openedReceipt = e.id;
    const locked = Ledger.activeRefunds(trip).some((f) => f.expenseId === e.id);
    const rows = [
      ["Paid by", esc(name(e.payer))],
      ["Category", esc(e.category)],
      ["Split type", e.type],
      ["Base amount", money(e.base)],
      ["Tax / tip (" + e.rate / 100 + "%)", money(e.surcharge)],
    ];
    const details = (entries) =>
      '<dl class="detail-list">' +
      entries
        .map(([k, v]) => "<div><dt>" + k + "</dt><dd>" + v + "</dd></div>")
        .join("") +
      "</dl>";
    modal(
      e.description,
      '<div class="details-total"><span>Receipt total</span><strong>' +
        money(e.total) +
        "</strong></div>" +
        details(rows) +
        '<h3 class="field-label receipt-shares">Individual shares</h3>' +
        (e.unverifiedShares ? '<p class="help">Original shares are unknown. This receipt cannot be edited or refunded.</p>' : details(e.shares.map((s) => [esc(name(s.member)), money(s.amount)]))) +
        '<div class="form-actions">' +
        btn("close", "Done", "outline") +
        (!locked && !e.unverifiedShares ? btn("expense-edit","Edit expense","outline") : "") +
        (locked ? '<p class="help">Reverse active refunds before editing or deleting.</p>' : "") +
        (!locked ? btn("expense-delete","Delete expense","outline") : "") + tx.receiptActions(e) +
        "</div>",
    );
  }
  function settings() {
    modal(
      "Trip settings",
      '<div class="tools-list">' +
        '<form id="trip-switch-form" class="fields"><label>Saved trips<select name="tripId">' +
        book.trips.map((t) => '<option value="' + esc(t.id) + '"' + (t.id === trip.id ? " selected" : "") + ">" + esc(t.title) + "</option>").join("") +
        '</select></label><button class="btn outline" type="submit">Open trip</button></form>' +
        btn("budget-edit", "Trip budget", "outline", "wallet") +
        btn("members", "Manage members", "outline", "group") +
        btn("new-form", "Start an empty trip", "outline", "flag") +
        btn("restore-form", "Restore challenge sample", "outline", "reset") +
        "</div>",
    );
  }
  const tx = TrailTransactions({getTrip:()=>trip,commit,modal,close:()=>dialog.close(),notify,showError,btn,actions,heading,icon,money,esc,name,pair});
  document.addEventListener("click", (event) => {
    const b = event.target.closest("[data-action]");
    if (!b) return;
    try {
      if (tx.handleClick(b)) return;
      switch (b.dataset.action) {
        case "close":
          dialog.close();
          break;
        case "tools":
          settings();
          break;
        case "members":
          members();
          break;
        case "expense":
          expense();
          break;
        case "filter":
          filter = b.dataset.category;
          render();
          break;
        case "receipt":
          receipt(trip.expenses.find((e) => e.id === b.dataset.id));
          break;
        case "member-archive": {
          const member = trip.members.find((m)=>m.id===b.dataset.id);
          if (!member) throw Error("This member is no longer available.");
          const archive = !member.archived;
          commit((t)=>{t.members.find((m)=>m.id===member.id).archived=archive;});
          members();
          notify(archive ? "Member archived. Their transaction history was kept." : "Member restored.");
          break;
        }
        case "expense-edit": expense(openedReceipt); break;
        case "expense-delete":
          modal("Delete this expense?", "<p>Only the expense is removed. Actual payments and reversed refunds stay in history.</p>" + actions("Delete expense","expense-delete-confirm"));
          break;
        case "expense-delete-confirm":
          commit((t)=>{Ledger.deleteExpense(t,openedReceipt);}); dialog.close(); notify("Expense deleted."); break;
        case "expense-revise": expense(editExpenseId,expenseDraft); break;
        case "expense-continue":
          if (expenseDraft) saveExpense(expenseDraft,true);
          break;
        case "budget-edit": budgetForm(); break;
        case "budget-remove":
          modal("Remove the trip budget?", "<p>Expenses, refunds and payments stay unchanged.</p>" + actions("Remove budget","budget-remove-confirm"));
          break;
        case "budget-remove-confirm":
          commit((t)=>{t.budget=null;}); dialog.close(); notify("Trip budget removed."); break;
        case "settle":
          tx.openPayment(pending[Number(b.dataset.index)]);
          break;
        case "new-form":
          modal(
            "Start an empty trip",
            '<form id="trip-form" class="fields" novalidate><p class="help">Your current trip stays saved. Switch between trips in Trip settings.</p><label>Trip name<input name="title" maxlength="60" placeholder="e.g. Coorg weekend" required></label>' +
              actions("Create trip") +
              "</form>",
          );
          break;
        case "restore-form":
          modal(
            "Restore the sample trip?",
            (corrupt ? "<p>This replaces unreadable local data with the challenge sample.</p>" : "<p>This opens a new sample with four original expenses. Your current trip stays saved.</p>") +
              actions("Restore sample", "restore"),
          );
          break;
        case "restore":
          createTrip(Ledger.sample(), true);
          dialog.close();
          notify("Challenge sample restored.");
          break;
      }
    } catch (error) {
      showError(error.message);
    }
  });
  document.addEventListener("submit", (event) => {
    event.preventDefault();
    const f = event.target;
    try {
      if (tx.handleSubmit(f)) return;
      if (f.id === "trip-switch-form") {
        commitBook((next) => { next.activeTripId = f.elements.tripId.value; });
        filter = "All";
        location.hash = "overview";
        render();
        dialog.close();
      }
      if (f.id === "budget-form") {
        const amount = Insights.validateBudget(Ledger.decimal(f.elements.amount.value,"Budget"));
        commit((t)=>{t.budget=amount;}); dialog.close(); notify("Trip budget saved.");
      }
      if (f.id === "member-form") {
        const n = f.elements.name.value;
        commit((t) => {
          Ledger.addMember(t, n);
        });
        members();
        notify(Ledger.clean(n) + " added to the trip.");
      }
      if (f.id === "expense-form") saveExpense(inputExpense());
      if (f.id === "trip-form") {
        const title = f.elements.title.value;
        createTrip(Ledger.newTrip(title));
        dialog.close();
        members();
        notify("Trip created. Add the people travelling with you.");
      }
    } catch (error) {
      showError(error.message);
    }
  });
  dialog.addEventListener("input", () => {
    if ($("#expense-form")) updatePreview();
    tx.handleInput();
  });
  dialog.addEventListener("change", () => {
    if ($("#expense-form")) updatePreview();
    tx.handleInput();
  });
  render();
})();
