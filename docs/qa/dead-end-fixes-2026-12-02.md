# The dead-end fixes, Dec 2, 2026

The owner: "also check for other dead ends like this and stop workflows in their tracks". Three
read-only readers went through the code; he was given a numbered list and said go on 1, 5, 7, 8,
9, 11 to 20 ("19. go but it should be technicians only not others who have a tech check with
other roles"), then on 3, 4 ("i think option 3 makes the most sense, if we have the payment and
the ticket is done it should take care of itself no?"), 6 and 10.

What the search found, the list he was given, his answer to each number, and what it found and
is not fixed are kept on the live database (`office_reference_notes`, key
`dead-ends-2026-12-02`), never in this repository.

Each fix was built by a helper in its own copy of the code, merged, run through the whole check
chain, and proven on temporary rows that were then removed with every child row. The last chain:
lint 0 errors, types clean, 768 test files and 12,526 tests pass, the build passes.

## Sales and estimating

- **An opportunity whose bid was deleted (8).** The deleted bid counts as no bid: Start a bid is
  offered again, one muted line says which bid was deleted and where it is restored, and a new
  bid may take its place. The estimator opened on a deleted bid shows a banner with Restore
  (`src/lib/opportunity-bid-gone.ts`). Seen in a browser.
- **A deleted document (9).** Undo on the "Document deleted" message, a folded "Recently
  deleted" at the foot of a ticket's or a bid's Documents, and a banner with Restore in the
  editor (`src/lib/document-deleted.ts`, `src/lib/recently-deleted.ts`). An uploaded PDF is
  still removed with its file and is not listed. Seen in a browser, Undo included.
- **A message's Undo over an open window.** Found while proving 9: on a ticket the Documents
  list is a window, and the message's Undo could not be pressed through it. Every message now
  takes presses over a window, and a press on a message does not close the window
  (`src/lib/toast-over-window.ts`, read by `src/components/ui/dialog.tsx`, `sheet.tsx` and
  `sonner.tsx`). Seen in a browser.
- **The two report templates (14).** "Inspection report" and "Care plan report" are not deleted
  or renamed, on the screen and on the server, with one sentence that says why
  (`src/lib/documents/report-templates.ts`). Seen in a browser on Setup › Documents.
- **Deleted customers (18).** A folded "Recently deleted" at the foot of the Customers list for
  admins and managers, never a merged customer (`src/lib/customers-deleted.ts`). Seen in a
  browser, Restore included.
- **The Assignee box (19).** A technician-only person is not offered for an opportunity, and the
  server refuses a new assignment to one; an admin, a manager or an office person also ticked
  Technician stays (`src/lib/opportunity-assignee.ts`). Seen in a browser: 7 of 9 people
  listed.
- **Wording (20).** A deleted trade bid's refused save names the Trade Bids list; the takeoff
  says in words why Create bid is grey.

## Tickets

- **The repair date (3).** The date box beside Create repair ticket on a finished inspection is
  named "Repair date", and while it is empty one line says "Pick the repair date first."
  (`REPAIR_DATE_LABEL`, `repairDateHint` in `src/lib/inspection-next-step.ts`). The box still
  starts blank. Seen in a browser: the button is grey with the line, and turns on with the line
  gone once a day is picked. The banner at the top of a finished inspection repeats the same
  choices (since Nov 2), and each copy's line follows its own box.
- **A paid ticket closes by itself (4).** An Invoiced ticket goes Closed when it has at least one
  invoice that is not void and every one of them is paid in full. A part payment, or a draft on
  the ticket, keeps it Invoiced. A ticket that closed by itself goes back to Invoiced when a
  payment is taken off or another invoice is made on it; one a manager closed by hand is never
  reopened by this. Every path that changes what a ticket's invoices owe asks the one helper
  (`settleTicketStage` in `src/lib/ticket-auto-close.server.ts`; the rule and the words are
  `src/lib/ticket-auto-close.ts`): Mark paid and Edit payment, deleting a draft or voiding an
  invoice, and making another invoice. The move is the same body as a manager's own stage move
  (`stageMove` in `src/lib/service.functions.ts`), and the stage is written by the database
  function `ticket_stage_from_payment` (`20261202800000`, run on the live database), which looks
  at the invoices itself and writes one Timeline row: "Closed by itself: every invoice is paid
  in full (payment recorded by …)." or "Back to Invoiced: …". The Mark paid window says "The
  ticket closes by itself when every invoice on it is paid in full." A rolled-back trial on the
  live database passed seven cases, and in a browser Mark paid closed a temporary ticket and
  taking the payment off put it back to Invoiced. No ticket on the live database was Invoiced
  and already paid in full that day, so none waits to be closed by hand.
- **My tickets (5).** A technician-only login is no longer shown "Every stage, on the Service
  page", which sent him straight back. A folded "Finished this week" lists his tickets finished
  in the last seven days, each opening the workflow (`src/lib/my-finished-week.ts`). Seen in a
  browser.
- **Authorize card (7).** A Done ticket always shows Needs authorization, with its Invoice card
  under it when it still has an invoice (`invoiceCardsFor` in `src/lib/ticket-invoice-cards.ts`).
  Seen in a browser.
- **A ticket taken from a technician while his clock runs (12).** Every write that takes a person
  off a ticket first stops that person's clock with the office's own routine, so the time is
  kept as an entry under his name, and the Timeline says "Clock stopped by the office: taken off
  the ticket" (`stopClocksOfPeopleTakenOff` in `src/lib/ticket-taken-off.server.ts`). Deleting a
  ticket stops a clock still running on it. Seen in a browser: the time entry and the line were
  written.
- **A deleted ticket from an old link (16).** A banner at the top of the ticket page and the
  workflow, with Restore for a manager or an admin; the page is read-only and the server refuses
  the writes (`deletedTicketProblem` in `src/lib/ticket-deleted.ts`). Seen in a browser, Restore
  included.
- **The outcome after its repair ticket is deleted (17).** The inspection's "Outcome: Repair
  ticket" is cleared as a deleted bid's already was, and put back on restore
  (`syncInspectionOutcomeAfterRepairChange`, rule `src/lib/inspection-outcome-follows.ts`).
- **Wording (20).** A paid invoice in the way of a change of customer is answered with the delete
  rule's own words (`PAYMENT_OFF_THEN_VOID`); one muted line by the stage picker says who deletes
  a ticket or marks it Done without a technician.

## Roof Care

- **The same day words (1).** The sign-up's choice reads "The same day, if your payment is
  received today before noon", with "Otherwise your first inspection is in the inspection
  window." under it; the waiting plan, the agreement email and the dates line say the same
  (`SAME_DAY_CHOICE`, `SAME_DAY_OTHERWISE` in `src/lib/roof-care-same-day.ts`, `DATES_SAME_DAY`
  in `src/lib/roof-care-plan.ts`). Proven by tests; the choice is offered only before noon, so it
  was not drawn in a browser that afternoon.
- **Back on the ticket from the card page (6).** A card page opened from a ticket comes back to
  that ticket, in the workflow when it was opened there or the person is technician-only, with
  one line at the top that follows the plan's real state: green "Payment received. The plan has
  started." only once the plan has started; while the payment company has not told the site yet
  it says so and looks again; amber "The card payment was not finished. Nothing was charged."
  when the customer backed out; a bank payment on its way is said as such. The address is built
  on the server from the ticket it checked; the marker is read once and taken out of the
  address, so a reload says nothing (`src/lib/roof-care-card-return.ts`, `planCardReturn` in
  `src/lib/roof-care-checkout.functions.ts`). Opened anywhere else it comes back to the property
  as before. Seen in a browser with a temporary plan in force: the green line, and nothing after
  a reload. The card page itself is Stripe's and was not opened.
- **A plan at a quoted price (10).** On a roof the price list calls a custom quote, a manager or
  an admin sees a box "Quoted price for the year" under the line; everyone else reads "A manager
  signs this plan at a quoted price." Whole dollars only. The three plans then show that price
  and the rest of the sign-up is as for any plan. The database signs it through its own door,
  `roof_care_sign_up_quoted` (and `roof_care_sign_up_quoted_from_request` from a public
  request), which takes only a manager or an admin and only a custom quote roof, hands the price
  to `roof_care_sign_up_await_payment` for that one call (patched in place at its custom quote
  refusal, which stands word for word without it) and keeps who quoted it in
  `roof_care_plans.quoted_price` (read through a loose cast). The plan says "Signed at a quoted
  price of … by …". Correct the roof size and Renew are refused for such a plan, each with what
  to do (`SIZE_QUOTED`, `RENEW_QUOTED`). The rule and the words are `src/lib/roof-care-quoted.ts`;
  the migration is `20261202930000`, run on the live database. A rolled-back trial passed six
  cases. Later that evening one plan was signed through the real screen on a temporary
  property, by check: it was saved at the typed price with the quote and the name kept, its draft
  invoice was at the same amount, no notice was sent, and Correct the roof size opened with the
  refusal and a locked size box. The plan and its rows were then removed and the plan counter put
  back.
- **An expired plan's owed inspection (11).** Its ticket takes any day once its plan is over; one
  carried from last plan year is refused in words that are true of it (`20261202900000`, patched
  in place). Tried in a rolled-back trial.
- **A public request whose typed size is far under the map's (13).** The admins and managers are
  told once for the request, and the manager's sentence says where the tick is
  (`src/lib/request-size-told.ts`; `public_requests.size_told_at`, `20261202920000`).
- **Undo skip (15).** A manager or an admin has Undo skip on a skipped inspection; the ticket
  comes back to the board, or is made when it had none (`roof_care_unskip`,
  `20261202910000`; `roof_care_visits.skip_undone_on`, `skip_undone_by_name`). Seen in a
  browser: the row said "Skip undone Dec 2, 2026 by Claude." and the ticket was back.
- **Wording (20).** "End the renewal first" is said as the button is named, and money to send back
  says "A manager or an admin records it." to the people with no button (`MANAGER_RECORDS_IT`).

## Kept in mind

- Anything new that changes an invoice's paid state, or the invoices a ticket has, calls
  `settleTicketStage` after its own write. The stage is never written directly for it.
- `roof_care_sign_up_await_payment` joins the functions patched in place on the live database: it
  is not replaced from a file.
- A quoted plan is never re-priced from the price list.
- The test bell notices about the temporary tickets went to six people while the fixes were
  proven, and were removed within minutes. The dev server sends no phone notice and no email.
