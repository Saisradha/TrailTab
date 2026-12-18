# TrailTab Phase 1 manual smoke checklist

Run these checks in a new browser profile or an incognito window so you do not change your saved trips. Keep the same window open for the refresh checks. The demo uses fictional data; recording a payment never moves real money.

| Check | What to do | Expected result |
| --- | --- | --- |
| Sample trip | Open the challenge sample in the Overview. | ₹8,000 in expenses and ₹3,000 to settle. |
| Duplicate warning | Add two ₹4,500 Stay expenses with the same title and payer within five minutes. Cancel the warning on the second. | Only the first receipt is saved. |
| Budget | Set a ₹20,000 budget in a fresh trip and add a ₹15,000 expense. | The trip shows 75% used and ₹5,000 remaining. |
| Repayment | Restore the sample and record ₹400 from Arjun to Rahul on the ₹1,000 suggestion. | ₹600 remains on that suggestion; the payment is in Activity history. |
| Persistence and undo | Refresh the page, then undo that payment from Activity history. | The ₹400 was still recorded after refresh. Undo restores the ₹1,000 due and marks the payment as reversed. |
| Refund | In a fresh four-person trip, record a ₹1,200 equal expense paid by Rahul. Settle the balances, then record a ₹400 vendor refund received by Rahul. | The group’s spending drops by ₹400. Rahul owes ₹100 to each other member, and the earlier payments stay in history. |

For automated ledger checks, run `node --test tests/*.test.js` from the repository root.
