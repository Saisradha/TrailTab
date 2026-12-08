# TrailTab

TrailTab is a Smart Group Expense Splitter with a Munnar travel-journal theme. It comes with the four members and four expenses from the HCL Training JavaScript Team Challenge.

## Run the prototype

1. Extract the ZIP.
2. Open `dist/index.html` in a modern browser. All styles, scripts and artwork are included.
3. If the browser restricts LocalStorage when opening HTML files directly, serve the folder over localhost. From the extracted `TrailTab` folder, run `python -m http.server 8000 --directory dist` (or `py -m http.server 8000 --directory dist` on Windows), then open [http://localhost:8000](http://localhost:8000).

There is no installation or build step. The app saves members, receipts and repayment confirmations in browser LocalStorage. Each browser profile and site address has its own copy. Use **Trip settings → Restore challenge sample** to reset the rehearsal, or **Start an empty trip** to enter a new group.

## Live demo

1. Open **Overview**. Point out ₹8,000 in expenses, ₹2,000 per person and ₹3,000 to settle. Rahul receives ₹3,000, Arjun owes ₹1,000, Sneha owes ₹2,000 and Priya is even.
2. On the Arjun-to-Rahul row, choose **Mark as settled → Confirm payment** to record the simulated ₹1,000 repayment. Open **Settlements**. Arjun's balance is ₹0, Rahul is due ₹2,000 and the confirmed payment is in history.
3. Confirm Sneha’s ₹2,000 repayment. Show **All expenses settled**, two payment records and four zero balances. Refresh to show that both confirmations persist. Use **Undo** to demonstrate correcting a mistaken confirmation.
4. Restore the sample. Add **Tea garden lunch**, base amount **₹100**, paid by **Rahul**, category **Food**, with **Custom split** and **10% tax / tip**. Enter ₹60, ₹30, ₹0 and ₹0 to show that the form rejects a ₹90 split. Change Arjun’s share to ₹10 and save.
5. Open the receipt. The total is ₹110, split as Rahul ₹66, Priya ₹33, Arjun ₹11 and Sneha ₹0. In **Trip members**, try adding ` rahul ` to show duplicate validation, then add a new name.

**Mark as settled** records a repayment that happened outside the app. **Paid** in the member balance table is the total each person paid on expense receipts. **Balance** accounts for both the expenses and confirmed repayments. A positive balance receives money. A negative balance owes money.

## Project files

| Path | Purpose |
| --- | --- |
| `dist/index.html` | HTML5 app shell and navigation |
| `dist/css/trail.css` | Responsive travel-journal theme |
| `dist/js/app.js` | DOM rendering, form events, dialogs and LocalStorage |
| `dist/js/ledger.js` | Expense validation, tax and shares, balances and settlement planning |
| `dist/assets/` | Munnar artwork and app icon |
| `dist/vendor/` | Local Bootstrap 5.3.3 Grid and its MIT license |
| `tests/ledger.test.js` | Sample calculations, validation, rounding, persistence and settlement tests |

Bootstrap 5 supplies the responsive grid. Vanilla JavaScript renders and updates the Document Object Model (DOM). The app has no data dependency that requires the Fetch API.

## Explain the JavaScript

- Arrays store members, expenses and repayments. A `Map` lets the ledger update each member’s totals by ID. `reduce()` adds totals and validates custom shares.
- The ledger stores money as integer paise. It rounds the tax or tip once, then allocates it proportionally using the pre-tax shares. Any leftover paisa goes to the largest fractional remainder, with member order breaking ties.
- Balance equals expense payments minus share, plus repayments sent, minus repayments received. New members join future expenses. Earlier receipts remember the members who shared them.
- The settlement planner explores ways to match debtors and creditors and caches equivalent balance states to minimize the number of transfers. The exact search is designed for small travel groups and can slow down for large groups.
- A repayment is added to history after confirmation. The app recalculates balances and pending transfers from the updated ledger.

Run the automated tests from the `TrailTab` folder with Node.js 18 or later:

```sh
node --test tests/ledger.test.js
```

The sample, custom split, member form, and browser layouts at 375, 768 and 1200 pixels were checked in Chromium.
