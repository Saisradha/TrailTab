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
  let trip,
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
  function loadTrip(raw) {
    const t = JSON.parse(raw);
    if (
      t.version !== 1 ||
      !t.title ||
      ![t.members, t.expenses, t.payments].every(Array.isArray)
    )
      throw Error();
    const members = new Set(t.members.map((m) => m.id));
    if (
      t.members.some((m) => typeof m.name !== "string" || !m.name.trim()) ||
      members.size !== t.members.length
    )
      throw Error();
    const valid = (n) => Number.isSafeInteger(n) && n >= 0;
    t.expenses.forEach((e) => {
      if (
        !members.has(e.payer) ||
        !Ledger.categories.includes(e.category) ||
        !["Equal", "Custom"].includes(e.type) ||
        !e.id ||
        typeof e.description !== "string" ||
        ![e.base, e.rate, e.surcharge, e.total].every(valid) ||
        e.base + e.surcharge !== e.total ||
        !Array.isArray(e.shares) ||
        e.shares.some(
          (s) =>
            !members.has(s.member) ||
            ![s.amount, s.base, s.extra].every(valid) ||
            s.base + s.extra !== s.amount,
        ) ||
        e.shares.reduce((n, s) => n + BigInt(s.amount), 0n) !== BigInt(e.total)
      )
        throw Error();
    });
    if (
      t.payments.some(
        (p) =>
          !members.has(p.from) ||
          !members.has(p.to) ||
          p.from === p.to ||
          !valid(p.amount) ||
          !p.amount ||
          !Number.isFinite(Date.parse(p.date)),
      )
    )
      throw Error();
    return t;
  }
  try {
    previous = localStorage.getItem(storageKey);
  } catch {
    canStore = false;
  }
  try {
    trip = previous ? loadTrip(previous) : Ledger.sample();
  } catch {
    corrupt = true;
    trip = Ledger.sample();
    storageWarning(
      "The saved trip could not be read. A sample is shown. Choose Restore sample in Trip settings to replace the saved copy.",
    );
  }
  if (!previous && canStore) {
    try {
      const raw = JSON.stringify(trip);
      localStorage.setItem(storageKey, raw);
      previous = raw;
    } catch {
      canStore = false;
    }
  }
  if (!canStore)
    storageWarning(
      "Browser storage is unavailable. Changes will last for this tab only.",
    );
  function commit(change, allowReplace = false) {
    if (corrupt && !allowReplace)
      throw Error("Restore the sample in Trip settings before making changes.");
    const next = JSON.parse(JSON.stringify(trip));
    const updated = change(next) || next;
    const raw = JSON.stringify(updated);
    if (canStore) {
      if (localStorage.getItem(storageKey) !== previous) {
        sync();
        throw Error(
          "The trip changed in another tab. Review it and try again.",
        );
      }
      try {
        localStorage.setItem(storageKey, raw);
      } catch {
        throw Error(
          "The browser could not save this change. Free browser storage and try again.",
        );
      }
    }
    trip = updated;
    previous = raw;
    if (corrupt) {
      corrupt = false;
      storageWarning("");
    }
    render();
  }
  function sync() {
    const raw = localStorage.getItem(storageKey);
    if (raw === previous) return;
    if (!raw) {
      previous = null;
      trip = Ledger.sample();
      corrupt = false;
    } else {
      try {
        trip = loadTrip(raw);
        corrupt = false;
      } catch {
        previous = raw;
        corrupt = true;
        storageWarning(
          "The saved trip could not be read. Restore the sample in Trip settings.",
        );
        return;
      }
      previous = raw;
    }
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
  function hero() {
    return (
      '<section class="hero"><div class="hero-body"><div class="eyebrow">' +
      icon("pin") +
      " Group travel ledger</div><h1>" +
      esc(trip.title) +
      '</h1><button class="crew-btn" data-action="members"><span class="avatars">' +
      trip.members.slice(0, 4).map(avatar).join("") +
      '</span><span class="crew-link">' +
      plural(trip.members.length, "member") +
      "</span>" +
      icon("down") +
      "</button></div></section>"
    );
  }
  function stats(s) {
    const same = s.rows.every((r) => r.share === s.rows[0].share);
    const avg = s.rows.length
      ? Number(
          (BigInt(s.total) * 2n + BigInt(s.rows.length)) /
            (2n * BigInt(s.rows.length)),
        )
      : 0;
    const cards = [
      [
        "Total spent",
        money(s.total),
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
          "Mark as settled</button></div></div>",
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
  function history() {
    const rows = [...trip.payments]
      .reverse()
      .map(
        (p) =>
          '<div class="history-row"><div>' +
          pair(p.from, p.to) +
          "<small>Paid · " +
          esc(
            new Date(p.date).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              year: "numeric",
            }),
          ) +
          "</small></div><strong>" +
          money(p.amount) +
          '</strong><button class="link-btn" data-action="undo" data-id="' +
          esc(p.id) +
          '">Undo</button></div>',
      )
      .join("");
    return (
      '<section class="panel">' +
      heading("Payment history", "clock") +
      (rows
        ? '<div class="history">' + rows + "</div>"
        : '<div class="empty"><p>Confirmed repayments will appear here.</p></div>') +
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
        stats(s) +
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
        history() +
        "</div></div>" +
        balances(s);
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
              esc(m.name) +
              "</span>",
          )
          .join("") +
        '</div><form id="member-form" class="fields" novalidate><label>Member name<input name="name" placeholder="e.g. Ananya" maxlength="40" required></label><p class="help">New members join future expenses. Earlier shares stay with the original group.</p><div class="form-actions">' +
        btn("close", "Done", "outline") +
        '<button type="submit" class="btn pine">Add member</button></div></form>',
    );
  }
  function expense() {
    if (!trip.members.length) {
      members();
      showError("Add a member before entering an expense.");
      return;
    }
    modal(
      "Add expense",
      '<form id="expense-form" class="fields" novalidate><label>Description<input name="description" maxlength="80" placeholder="e.g. Tea garden lunch" required></label><div class="two"><label>Base amount (₹)<input name="amount" inputmode="decimal" placeholder="0.00"></label><label>Tax / tip (%)<input name="rate" inputmode="decimal" placeholder="0" value="0"></label></div><div class="two"><label>Paid by<select name="payer">' +
        trip.members
          .map(
            (m) =>
              '<option value="' + esc(m.id) + '">' + esc(m.name) + "</option>",
          )
          .join("") +
        '</select></label><label>Category<select name="category">' +
        Ledger.categories.map((c) => "<option>" + c + "</option>").join("") +
        '</select></label></div><fieldset class="fieldset"><legend class="field-label">Split type</legend><div class="choice">' +
        ["Equal", "Custom"]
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
        '</div></fieldset><div id="custom-fields" hidden><p class="help">Enter each member’s share before tax or tip. Enter 0 for anyone sitting out.</p><div class="custom-grid">' +
        trip.members
          .map(
            (m) =>
              "<label>" +
              esc(m.name) +
              ' (₹)<input data-member="' +
              esc(m.id) +
              '" inputmode="decimal" value="0"></label>',
          )
          .join("") +
        '</div><div id="custom-total" class="receipt-line"></div></div><div class="details-total"><span>Total with tax / tip</span><strong id="preview-total">₹0</strong></div>' +
        actions("Save expense") +
        "</form>",
    );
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
    $("#custom-fields").hidden = input.type !== "Custom";
    try {
      const e = Ledger.buildExpense(trip, {
        ...input,
        type: "Equal",
        description: "Preview",
      });
      $("#preview-total").textContent = money(e.total);
    } catch {
      $("#preview-total").textContent = input.amount ? "—" : "₹0";
    }
    if (input.type === "Custom") {
      try {
        const defined = Object.values(input.custom).reduce(
          (n, x) => n + Ledger.decimal(x || "0"),
          0,
        );
        const base = Ledger.decimal(input.amount || "0");
        $("#custom-total").textContent =
          "Assigned " + money(defined) + " of " + money(base);
      } catch {
        $("#custom-total").textContent =
          "Use positive amounts or zero, with up to two decimal places.";
      }
    }
  }
  let activeTransfer, activePayment;
  function receipt(e) {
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
        details(e.shares.map((s) => [esc(name(s.member)), money(s.amount)])) +
        '<div class="form-actions">' +
        btn("close", "Done", "outline") +
        "</div>",
    );
  }
  function settings() {
    modal(
      "Trip settings",
      '<div class="tools-list">' +
        btn("members", "Manage members", "outline", "group") +
        btn("new-form", "Start an empty trip", "outline", "flag") +
        btn("restore-form", "Restore challenge sample", "outline", "reset") +
        "</div>",
    );
  }
  document.addEventListener("click", (event) => {
    const b = event.target.closest("[data-action]");
    if (!b) return;
    try {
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
        case "settle":
          activeTransfer = { ...pending[Number(b.dataset.index)] };
          modal(
            "Mark as settled",
            '<div class="settle-receipt"><strong>' +
              money(activeTransfer.amount) +
              "</strong>" +
              pair(activeTransfer.from, activeTransfer.to) +
              '</div><p class="help dialog-more">Confirm once ' +
              esc(name(activeTransfer.to)) +
              " has received this payment. It will be added to payment history.</p>" +
              actions("Confirm payment", "confirm-payment"),
          );
          break;
        case "confirm-payment":
          commit((t) => {
            Ledger.recordPayment(t, activeTransfer);
          });
          dialog.close();
          notify("Payment recorded. Member balances updated.");
          break;
        case "undo":
          activePayment = b.dataset.id;
          {
            const p = trip.payments.find((x) => x.id === activePayment);
            modal(
              "Undo this payment?",
              '<div class="settle-receipt"><strong>' +
                money(p.amount) +
                "</strong>" +
                pair(p.from, p.to) +
                '</div><p class="help dialog-more">This removes the payment record and recalculates outstanding balances.</p>' +
                actions("Undo payment", "undo-confirm"),
            );
          }
          break;
        case "undo-confirm":
          commit((t) => {
            t.payments = t.payments.filter((p) => p.id !== activePayment);
          });
          dialog.close();
          notify("Payment undone. Balances recalculated.");
          break;
        case "new-form":
          modal(
            "Start an empty trip",
            '<form id="trip-form" class="fields" novalidate><p class="help">Starting a trip replaces the current members, expenses and payment history on this device.</p><label>Trip name<input name="title" maxlength="60" placeholder="e.g. Coorg weekend" required></label>' +
              actions("Create trip") +
              "</form>",
          );
          break;
        case "restore-form":
          modal(
            "Restore the sample trip?",
            "<p>This replaces the current trip and its payment history with the four original challenge expenses.</p>" +
              actions("Restore sample", "restore"),
          );
          break;
        case "restore":
          commit(() => Ledger.sample(), true);
          filter = "All";
          location.hash = "overview";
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
      if (f.id === "member-form") {
        const n = f.elements.name.value;
        commit((t) => {
          Ledger.addMember(t, n);
        });
        members();
        notify(Ledger.clean(n) + " added to the trip.");
      }
      if (f.id === "expense-form") {
        const input = inputExpense();
        commit((t) => {
          Ledger.addExpense(t, input);
        });
        filter = "All";
        render();
        dialog.close();
        notify("Expense added to the ledger.");
      }
      if (f.id === "trip-form") {
        const title = f.elements.title.value;
        commit(() => Ledger.newTrip(title), true);
        filter = "All";
        location.hash = "overview";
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
  });
  dialog.addEventListener("change", () => {
    if ($("#expense-form")) updatePreview();
  });
  render();
})();
