# The owner's own test of the Roof Care sign-ups, and what it changed, Nov 30, 2026

The owner worked through the ways to sign up for a plan on the published site, with the test
properties set up for it (`docs/qa/price-choice-measure-board-2026-11-30.md`, section 6), and
wrote back what he found. No price of a plan is written here.

## What his tests did, read from the database

| Test                                         | What is on file                                                                                                   | His word                                             |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 1. Property page, check                      | RC-1005 at Test 1: size confirmed, invoice marked paid, plan in force. Receipt sent 24 minutes after the payment. | Worked.                                              |
| 2. Customer page, card by emailed link       | RC-1006 at Test 2: link emailed after the size was confirmed, card payment, receipt at once.                      | Worked.                                              |
| 3. On a ticket, as the office, card          | RC-1007 at Test 3: signed, one card page opened, not paid.                                                        | Did not work: he was in Lovable's editor, he thinks. |
| 4. On a ticket, as the technician, card      | RC-1008 at Test 4: card payment on site, plan in force, receipt at once.                                          | Worked.                                              |
| 5. The public page                           | Request R-4005, then RC-1009 at Test 5, waiting for its payment.                                                  | Two faults, below.                                   |
| 6. The public page, size range, new customer | Not run yet.                                                                                                      |                                                      |
| 7. Correct the size of a paid plan           | RC-1005: one correction, and a draft invoice for the difference.                                                  | Seemed to work.                                      |

A card page cannot show inside Lovable's editor: Stripe's checkout does not open in a frame.
Test 3 is to be tried again on jbkbid.com itself.

## What changed

1. **A property card opens its page.** "on the properties you should be able to click the card
   to open that properties page not just its title." A click on the card itself opens the
   property. A click on one of its buttons, links, pictures or windows is theirs
   (`src/lib/card-click.ts`). The title stays a link.
2. **Correct the roof size: the email box starts unticked.** "have the box to send the customer
   the new price auto unchecked". It was ticked whenever the plan had an email address.
3. **Measure on the aerial: Snap starts off.** "snapping on the aeral drawing defaulted to off".
   The ticket's own Aerial keeps its start.
4. **The public page's estimate sentence stands out.** "this disclaimer needs to be more
   noticeable". The same words, in a box of their own at the page's reading size, right under
   the prices. It was one small line among the footnotes.
5. **The plan's invoice says which plan and what it includes.** "it doesnt say which roof care
   plan they chose and the details dont say whats included". "Roof Care" names one plan and all
   three together. The first line is now "Plan RC-1005: the Roof Care plan, one of our three
   Roof Care plans, for one year, on about 1,700 sq ft of roof. The plan year starts the day
   this invoice is paid." Under it, "What the Roof Care plan includes:" and a line for each
   thing, in the words of the agreement, with the plan's own numbers and its small print
   (`planInvoiceDescription`). An invoice already made keeps its old words.
6. **The request box lists every property at the address.** "when i clicked bell county it auto
   selected the first property which had a care plan and messed it up." A customer was offered
   once, with the first property found at the request's address. Now each property there is
   its own line, the ones with no plan first, the button names the property, and one that
   already has a plan says so (`matchPerProperty`).
7. **Start the plan comes back after the property is changed.** "i put it on test 5 but no i can
   only open the sign up." What a refused start said stayed on the box. Now the box starts
   over when the opportunity is moved to another property.

## Looked at, and not a fault

- **"i selected check but its gibing card payment options."** Request R-4005 is on file as
  card, and its plan took card from it. The public page was run three ways with the send stopped
  before it left: Check picked, Card then Check, and a tap on the word. Each would have sent
  check. He was asked to send one more with Check so it can be read as it arrives.
- **"why does test 1 say the receipt hasnt been emailed yet?"** A card payment's receipt goes at
  once. A check's goes with the half-hourly email run: RC-1005's went 24 minutes after the
  payment was marked.

## For the renewal test

At his asking ("for 2 yes please make a temp one") a temporary plan was made at Test 6: RC-1010,
Roof Care, paid by check, dated so its year ends on Dec 20, 2026, with both inspections done
(tickets #6086 and #6087). It has no email address. Nobody was sent a notice. The plan and
ticket counters were put back to the largest number in use.

## How it was proven

- **Tests:** `card-and-defaults-nov30`, `roof-care-invoice-words-nov30` and
  `request-match-per-property-nov30` (all under `src/lib/`), 41 tests. Five older tests were
  brought up to date with dated notes. The whole suite: 716 files, 11,259 tests, all pass. Lint
  has no errors, types are clean, the build passes.
- **On a screen:** a click on a property card's own ground opened that property; the Care Plan
  button on the same card opened its window and left the page where it was. The estimate
  sentence showed in its box.
- **Not seen on a screen:** the request box with several properties. It needs a request that
  nobody has answered, and making one tells the office. His next public request shows it.

## Removed at his word

Later the same day: "Remove all the other care plans and care plan test and reset the counter
please." Removed, in one step that would have stopped had anything real been attached:

- The ten plans RC-1001 to RC-1010, with their nine invoices, four card payment records, their
  inspections and the tickets #6079 to #6087.
- The requests R-4004 and R-4005 and their two opportunities.
- The six properties Test 1 to Test 6, and the test customer in his own name with its property
  and contact.
- Every notice that named any of them, and the one invoice PDF in the file store.

Checked afterwards: no plan, inspection, card payment or plan invoice is left; the largest
ticket is #6078; the requests left are R-4001 to R-4003. The counters were put back: the next
plan is RC-1001, the next ticket #6079, the next request R-4004. His test customer "bell county"
and its two first properties were kept. The Stripe test payments stay in Stripe's own test
records, where they bill nobody.

Still his to run: test 6, a request from the public page with a size range only, a new name and
Check. Test 3 and the renewal test were not finished either; a plan near its end is made again
when he asks.
