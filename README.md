# TrailTab

TrailTab is a Smart Group Expense Splitter with a Munnar travel-journal theme. It comes with the four members and four expenses from the HCL Training JavaScript Team Challenge.

## Run Phase 1 locally

1. Download and extract the ZIP, or clone this repository and open the project folder.
2. Open `dist/index.html` in a modern browser. No `npm install` is needed on this branch.
3. For a consistent browser storage location, serve the app from the project folder: run `py -m http.server 8000 --directory dist` on Windows, or `python3 -m http.server 8000 --directory dist` on macOS/Linux. Open [http://localhost:8000](http://localhost:8000) and use that same address on later visits.

This `main` branch is the standalone Phase 1 app. The separate [Phase 2 team repository](https://github.com/Archer7788/trial-tab) has its own setup steps and uses a server and MongoDB.

There is no installation or build step. The app saves members, receipts and repayment confirmations in browser LocalStorage. Each browser profile and site address has its own copy. Use **Trip settings → Restore challenge sample** to open a new rehearsal, or **Start an empty trip** to enter a new group. Both preserve existing trips. Use **Saved trips → Open trip** to switch.

## Live demo

1. Open **Overview**. Point out ₹8,000 in expenses, ₹2,000 per person and ₹3,000 to settle. Rahul receives ₹3,000, Arjun owes ₹1,000, Sneha owes ₹2,000 and Priya is even.
2. On the Arjun-to-Rahul row, choose **Record payment → Pay Full Amount → Confirm payment** to record the simulated ₹1,000 repayment. Open **Settlements**. Arjun's balance is ₹0, Rahul is due ₹2,000 and the confirmed payment is in history.
3. Confirm Sneha’s ₹2,000 repayment. Show **All expenses settled**, two payment records and four zero balances. Refresh to show that both confirmations persist. Use **Undo Payment** to demonstrate correcting a mistaken confirmation.
4. Restore the sample. Add **Tea garden lunch**, base amount **₹100**, paid by **Rahul**, category **Food**, with **Custom split** and **10% tax / tip**. Enter ₹60, ₹30, ₹0 and ₹0 to show that the form rejects a ₹90 split. Change Arjun’s share to ₹10 and save.
5. Open the receipt. The total is ₹110, split as Rahul ₹66, Priya ₹33, Arjun ₹11 and Sneha ₹0. In **Trip members**, try adding ` rahul ` to show duplicate validation, then add a new name.

**Record payment** records a repayment that happened outside the app. **Paid** in the member balance table is the total each person paid on expense receipts. **Balance** accounts for both the expenses and confirmed repayments. A positive balance receives money. A negative balance owes money.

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

## Feature walkthrough

1. **Expense Detective.** In a sample or new trip, add a Stay expense called *Hotel booking* for ₹4,500. Repeat it for the same payer within five minutes. Review the two entries; try **Cancel**, then repeat and choose **Add Anyway** once. Open a receipt to edit it. For a high-spend warning, add three differently named ₹100 Food expenses, then try a ₹300 Food expense. Detection only compares the active trip and never blocks a confirmed legitimate receipt.
2. **Trip budget.** In a new trip with at least one member, set a ₹20,000 budget on Overview. Add ₹15,000, then ₹3,000, ₹2,000 and another ₹2,000 using different receipt names. The statuses are approaching (75%), critical (90%), full (100%), and exceeded (110%, ₹2,000 over). Edit or remove the limit from the same panel. No budget pop-up appears on reload.
3. **Vendor refund.** In a new trip with Rahul, Priya, Arjun, and Sneha, add a ₹1,200 expense paid by Rahul and split equally. Use **Record payment → Pay Full Amount** on each suggested transfer. Open the original receipt, select **Record Refund**, enter ₹400 received by Rahul, review four ₹100 shares, and confirm. Rahul now owes each of the other three ₹100. A member who joined later gets nothing; archived members keep their original shares. Open **Settlements → Activity history** to view the shares or reverse the refund. The prior repayments remain in history. To try an unequal split, use **Custom** rupee shares or **Percentage** shares totaling 100%. Only active refunds count toward the original receipt's cap, and a receipt with active refunds cannot be edited or deleted.
4. **Partial payment.** Create a trip with Rahul and Arjun. Add a ₹2,000 equal expense paid by Rahul. From Arjun’s ₹1,000 suggestion, select **Record payment → Record Partial Payment**, enter ₹400, review the ₹600 left, then confirm. Refresh to check persistence and confirm another partial payment or pay in full from the current suggestions. Use **Undo Payment** in Activity history; the original payment stays visible as Reversed. Recording a payment does not transfer any money.

## Data and accounting

- The existing LocalStorage key is unchanged. A version-2 container holds the active trip ID and the saved trips. Version-1 data is read into a deterministic legacy trip; the container is saved on the next successful change without rewriting original receipts, member IDs, or completed payments. Creating a trip never deletes a readable saved trip.
- Each trip has its own members, expenses with original share snapshots, vendor refunds, actual repayments, transaction reversals, and optional budget (integer paise). New receipts also record their creation time. Archived members keep their original identity and are excluded only from new expense splits.
- Expenses credit the payer and debit original shares. A refund debits its receiver and credits the original participants. A repayment credits its sender and debits its receiver. These effects balance to zero. Reversals are independent audit records; only active financial transactions affect balances. Suggestions are recalculated, never saved as completed payments.
- Fractional paise are allocated by largest remainder with original member order breaking ties. Active refunds cannot collectively return more than the original receipt or more than a participant's original share. The full original receipt values remain intact. Budget spending is gross receipts less active vendor refunds, never increased by repayments.
- Older receipts without a timestamp are not assumed to be recent duplicates. If an imported legacy receipt lacks verifiable original shares, its gross spending is still counted, but the app labels balances incomplete and blocks new repayments or refunds against that receipt rather than inventing split data.
- LocalStorage is specific to browser profile and site address. Use the same browser and localhost URL to resume a trip. There is no cloud sync, payment service, or build dependency.
- High-spend detection defaults to 3 times the category mean with at least 3 prior receipts. The multiplier and sample size are configurable in the dependency-free utility.

## Checks

Use the [manual smoke checklist](docs/manual-checklist.md) to rehearse the app without touching your existing trips.

Run `node --test tests/*.test.js` for accounting, warnings, budgets, legacy migration and trip isolation. Run `node --check dist/js/app.js` (and the same check on the other `dist/js` files) for syntax. There is no build or lint tool configuration in this static project.
