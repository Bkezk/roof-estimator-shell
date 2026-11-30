# The audit's follow-ups, Nov 30, 2026

The owner read the report of the audit's fixes (`docs/qa/audit-fixes-2026-11-26.md`) and
answered on Nov 30. Two things were to change, and three were to be seen on a screen:

- "on 18 20% on a 60,000 sq foot roof is a lot more than 20% on a 10,000 sq foot roof so manager
  should confirm either way unless they are signed up on a ticket."
- "on the issues list fix 4": marking a check paid did not close an open card page.
- "7 test and rport back please": a final invoice stopping a change of customer, the metals
  Remove button, and the customer's payment page.

## What changed

### A size from the public page is always confirmed by a manager

- **Before (Nov 26):** a plan started from a public Roof Care request counted its size as
  checked when a map size was known and the size was within 20% of it.
- **Now:** a plan started from a public request is always "not checked". A manager or an admin
  confirms the size, or corrects it, before a payment is asked. The map's own size is still kept
  on the plan and said beside the size they typed.
- A plan signed on a ticket is not touched: the technician is on the roof, and the card page
  opens there as before.
- Database: `supabase/migrations/20261130100000_request_size_manager_confirms.sql` replaces
  `roof_care_sign_up_from_request`. One line differs from the Nov 26 function, and a test
  compares the two.

### Mark paid closes the plan's open card pages

- **Before:** a check was marked paid on a plan's invoice and a card page opened earlier stayed
  open for up to 75 minutes. A card payment in that time had to be sent back.
- **Now:** when a payment is recorded on a Roof Care plan's invoice, or taken off it, the plan's
  open card pages are closed (`markInvoicePaid` in `src/lib/invoices.functions.ts`, through
  `closeCardPages`). It never stops the payment being recorded.

## How it was proven

- **Tests:** `src/lib/request-size-and-mark-paid-nov30.test.ts`, 8 tests. None can pass on the
  code before. The whole suite: 707 files, 11,064 tests, all pass. Lint has no errors, types are
  clean, the build passes.
- **The live database, run and rolled back:** a request whose size is the map's own to the foot
  still waits for a manager; a manager's Confirm then checks it; a size within 20% waits too;
  the office's own sign-up window is as it was. The function's fingerprint on the live database
  equals the file's.

## The three things seen on a screen

All with temporary rows of our own, removed afterwards.

1. **A final invoice stops a change of customer.** On a temporary ticket with a final invoice,
   another customer was picked. The page said, in red, before Save: "This ticket has an invoice
   that is already final (invoice 999902). Make the invoice void first, then change the
   customer." Save was pressed and refused with the same sentence. The database still held the
   ticket on its own customer and property.
2. **The metals Remove button.** On a new bid that was never saved: two pitch pan rows, a price
   typed on the second, Remove pressed on the first. The first row went and the second kept its
   typed price and its mark. Its quantity was then changed from 3 to 5: a yellow triangle showed
   beside the Bid total, and under Details the notice read "The price typed for … was for a
   quantity of 3. The quantity is now 5: check the price." A pasted "1,234.50" was read as
   $1,234.50.
3. **The customer's payment page, on the published site,** for a temporary plan:
   - Size not confirmed: "We are confirming your roof's size. We will email you when your
     payment page is ready." No amount, no button.
   - Size confirmed: the amount and a Pay by card button. The button was pressed and Stripe's
     own test checkout page opened for that plan. No card was typed.
   - A bank payment marked as on its way: "A payment from your bank account is on its way. It
     takes a few business days, and there is nothing more to do." No button.

## What that also proved about Stripe

The Nov 26 record said Stripe itself had not been run. On Nov 30, on the published site in test
mode:

- Stripe accepted the card page with its two new settings, and the page was kept on its plan
  with the time it closes by itself.
- The roof size of that temporary plan was then corrected on the published site. The open page
  was closed and marked closed on the plan, so closing a page works with the key in use.

Still not run: a bank payment end to end. That needs bank payments turned on in Stripe.

## Cleaned up

- The temporary plan, its invoice, the temporary property, the temporary ticket and its invoice
  are removed with their history lines. No notice about them reached anybody.
- The plan and ticket counters are back at the largest number in use.
- No real ticket, bid, plan or customer was changed.

## Left with the owner

- Publishing.
- One test bank payment before bank payments are turned on in Stripe.
- His answers on the questions put to him that day: finding 16, the office's own sign-up
  window, and the measure button on the aerial picture.
