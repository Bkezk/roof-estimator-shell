# The fixes of the Nov 30 audit

Owner, Nov 30, 2026, after the list of sixteen findings (`docs/qa/audit-2026-11-30.md`):
"go on 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16".

All sixteen are built. Each has a test that fails on the code before and passes after. The three
database changes are run on the live database and match their files by hash. What is left open is
small and is listed at the end.

## What each one does now

### Money, and what a customer is told

1. **The sign-up window opened from a request asks the price question.** It signs through the same
   door as Start the plan (`signUpRoofCareFromRequest`, then `roof_care_sign_up_from_request`),
   so the request is tied in the same step. When the page's price and today's differ, the window
   shows both and the same two buttons as the request box, and nothing is signed until one is
   picked. A size that came from the public page waits for a manager there too, unless a manager
   ticks "The typed size is right" in the window. The office's own window, with no request, is
   as it was.
2. **Measure does not use a size while an area is unfinished.** The Use button is off and one
   sentence says to finish the area or undo it.
3. **A corrected price the customer was not told is said, and can be sent.** The Save says the
   customer has not been told. The plan shows an amber line that the price changed and was not
   emailed, with one button, Email the new price, for a manager or an admin. The Card payment
   link box no longer reads as if the link had been emailed at this price. The email box still
   starts unticked.
4. **Mark paid from a screen that is behind is refused.** The screen sends what it showed. When
   the invoice was paid meanwhile, the refusal names the method and the day and says to reload.
5. **Mark paid while a bank payment is on its way asks first.** The invoice shows that a bank
   payment is on its way, and the press must be confirmed.

### Steps that could not be finished

6. **A refused start keeps its button.** The reason stays on the box. The button reads "Try
   again", or the two price buttons stay when a price is being asked.
7. **A plan ended before it was paid can be started again from its request,** at the same or
   another property of the customer, with the price asked afresh. A plan that was paid and later
   ended stays a finished sale.

### Tech Board

8. **The ticket's form shows the saved date after a save,** and says when the date went back.
9. **The board says what it saw.** A move from a board that is behind is refused and the board
   reads itself again. A ticket that is not Open or Scheduled is not moved from any screen.
10. **A ticket that had no date goes back to no date** when it is taken off the board. This is
    nearly every Roof Care inspection ticket.
11. **Deleting a person takes them off their open tickets by the board's own rule,** and says how
    many went back to Unassigned. What a ticket kept from before the board is emptied when the
    ticket is finished or reopened.

### Smaller

12. **The property card:** a greyed-out button, a click with Ctrl, Cmd, Shift or Alt, the second
    click of a double-click, and a click while a box on the card is being typed in no longer open
    the property.
13. **A changed address clears the old map point and map size** of the property, and the Measure
    window never shows an earlier answer.
14. **Opportunities from a Roof Care request.** A won or lost bid leaves the opportunity as it is
    and the page says why. The sentence about Won now says to mark it by hand when no plan is
    coming. The request box shows the plan's own property when the opportunity was moved. The
    opportunity's amount follows the plan's price.
15. **Measure, small.** Sides that cross are refused. Close asks first when areas are drawn, and
    leaving the tab does not lose the drawing. A measured note is dropped when another size is
    typed over it. A picture that did not load says so, with Try again.
16. **The drive is worked out once for a press,** and a price pick is checked against the number
    on its button. When the price moved meanwhile, nothing is signed and the box asks again.

## The database

Run by hand on the live database, each compared with its file by hash afterwards:

- `20261130500000_request_box_fixes.sql`: `roof_care_sign_up_from_request` (one more setting at
  the end, with a default, so the published site still calls it), `crm_opportunities_request_follow`,
  `public_request_handle`.
- `20261130600000_ticket_board_date_fixes.sql`: the column `service_jobs.no_date_before_board` and
  the trigger `service_jobs_board_date_ends`.
- `20261130700000_care_request_bid_and_paid_guard.sql`: `sync_opportunity_from_bid` and the column
  `roof_care_plans.size_told_at`.

## How it was proven

- **The chain** on the merged code: lint with no errors, type check clean, 732 test files with
  11,603 tests green, build good.
- **Trials on the live database,** each rolled back:
  - The published site's call still signs a plan from a request. The plan is "not checked", the
    request is tied, and the opportunity's amount is the plan's price.
  - A roof far under the map's size is refused without the manager's tick and signed with it.
  - While a plan waits, moving the opportunity leaves its request. After the plan is ended unpaid
    the request follows the opportunity, an answer where the opportunity is now is taken, and an
    answer anywhere else is refused. A plan that was paid keeps its request.
  - Started again at the price the page showed: a new plan at that price, and the opportunity
    says that price.
  - The ticket trigger: a put-on keeps the date, a move and another technician keep it, Done
    empties it, a reopen empties it, nobody empties the mark.
  - A bid on a Roof Care request's opportunity: Won and Lost both leave it and answer why.
    Submitted still moves an Open one to Quoted. An ordinary opportunity still goes Won.
- **In a browser,** on the code as merged, with temporary rows that were removed afterwards:
  - 1: the window opened from a request showed both prices and the two buttons, the sign button
    off, and nothing was signed.
  - 2: one area finished and a second left open: Use off, the sentence shown. Finished: Use on
    with both.
  - 3: a correction saved with the box unticked gave the warning, the amber line and the button.
  - 6: a refused start left the reason and the buttons on the box.
  - 12: a greyed-out button, Ctrl and Shift kept the page. A plain click opened the property.
  - 15: crossed sides refused with the sentence. Close asked first and the window stayed.
- **Afterwards:** no plan, no temporary row and no notice from the proofs is left. The next plan is
  RC-1001, the next ticket #6079, the next request R-4004.

## Proven by tests and the database, not yet seen on a screen

4, 5, 7, 8, 9, 10, 11, 13, 14, 16 and the picture that does not load in 15. Each has its tests,
and 7, 10, 11 and 14 have their live database trials above. Trying them on a screen means saving
tickets and invoices, which tells the office by bell and phone, so it waits for the owner's own use
after he publishes.

## Left as it is

- The first click of a double-click on a property card still opens the property. Stopping it
  would mean delaying every click.
- Taking a technician off on the ticket's own form leaves the stage Scheduled, as before. The
  board and deleting a person set it Open.
- After an address change nothing looks the map size up again by itself. The sign-up and the
  Measure window read the map live, and the size waits for a manager.
- The published site's board sends no "what I saw" until the site is published.
