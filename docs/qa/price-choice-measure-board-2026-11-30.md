# The price the page showed, the form's lock, the measure button and the Tech Board drag, Nov 30, 2026

The owner answered the morning's report (`docs/qa/audit-follow-ups-2026-11-30.md`) the same day:

- "go on 16, but for 16 give me an example text of one of those emails please."
- "go on the aerial pictures measure button please."
- "go on issue 5."
- "also for the tech board for mobile, can we have the setup we have now but you drag the
  unassigned ticket to the day and when you drop it on the day the techs pop up and you select
  the tech then. then you can drag it back off if you want or tap it to change like it is now.
  also when a ticket is dragged to a day it should become due on that day. then if its
  unassigned it reclaims it previously assigned due date."

No price of a plan is written here. The amounts below are made up.

## 1. The price the page showed is not today's (the audit's 16)

- **Before:** a public Roof Care request started its plan at today's price for the size they
  typed. When that was not the price the page had shown them, nobody was asked and nobody was
  told.
- **Now:** when the two prices differ the plan does not start by itself. The request box on the
  opportunity says "The page showed them $1,111 a year. Today's price at this property is
  $1,234 a year. Choose which price the plan starts at." with two buttons: "Start at $1,111,
  the price they were shown" and "Start at $1,234, today's price".
- The pick is kept on the plan (`roof_care_plans.page_price`: both prices, the pick, who and
  when) and said beside who signed it up.
- **At the price they were shown** the customer is told nothing more.
- **At today's price** the agreement email says so after the thank-you. The first wording was
  one plain paragraph. The owner read it that evening: "we need some sort of explanation that's
  friendly and they can understand not just were jacking up pricing". It is now two paragraphs
  for a higher price:
  - "A word about your price. The price on our page is an instant one, worked out by the website
    the moment you signed up. Before any plan starts, our office goes over the sign-up and the
    price is worked out again for the building itself. For yours that comes to $1,234 for the
    year, not the $1,111 the page showed."
  - "We are sorry for the difference, and we wanted you to know before anything is paid. You
    have not been charged. If you would rather not go ahead at this price, reply to this email
    and we will cancel the plan at no cost."
- A lower price is one paragraph: "Good news about your price. Before any plan starts, our
  office goes over the sign-up and the price is worked out again for the building itself. For
  yours that comes to $1,111 for the year, less than the $1,234 our page showed."
- The words never say what makes a building's price differ: what the distance adds is not told
  to a customer (owner, Nov 19), and a test says so.
- The same price on both sides: nothing is asked, as before.
- Only the request's own plan and size count: a request the office changes to another plan or
  another size in the sign-up window is priced as the window shows it.
- A size correction afterwards prices from the size, as every correction does.

Database: `supabase/migrations/20261130200000_request_price_choice_and_form_lock.sql`.
`roof_care_sign_up_from_request` takes one more argument, `p_price_choice`. It asks the same
question as the screen and signs nothing without the pick, so a press from an old page cannot
start a plan at a price nobody chose. The published code calls it without the new argument and
still works when the two prices are the same.

## 2. The opportunity's own form and the one answer (issue 5)

- **Before:** the "one answer" lock of Nov 26 guarded the request box's buttons only. A second
  person could pick a customer in the opportunity's own form and save while the first was
  making a new customer in the box: the form won and the new customer was left attached to
  nothing.
- **Now:** while one person holds a request (two minutes from their press), another person's
  change of customer or property on that opportunity's form is refused: "Ann is answering this
  request right now. Wait a minute, then reload the page." The holder's own form still saves.

## How 1 and 2 were proven

- **Tests:** `src/lib/request-price-choice-nov30.test.ts` (21 tests) and four more at the foot
  of `src/lib/public-request-fixes-nov26.test.ts`. None can pass on the code before.
- **The live database, one trial run and rolled back,** every line true: no pick is refused and
  no plan is left behind; a pick that is neither word is refused; "today" and "shown" each sign
  at their price and keep the record; a later size correction prices from the size; a request
  changed to another size is not asked; the same price is not asked, with or without a pick;
  the published site's call still works; a second person's form is refused while the first
  holds the request, is taken after the hold, and the holder's own form is taken. The
  fingerprints of both functions on the live database equal the file's. The plan and ticket
  counters were put back.
- **On a screen,** with a temporary request, opportunity and property of our own, removed
  afterwards: Start the plan was pressed once. No plan was signed. The box showed both prices
  and the two buttons, the plain Start button was gone, and both buttons stayed on the screen
  at a phone's width. Neither price button was pressed, so nothing was signed and nobody was
  told anything.

## 3. Measure on the aerial

- **What it is:** a button, "Measure on the aerial", beside Confirm the roof size on a plan
  whose size is not confirmed, and inside the Correct the roof size window. It opens the
  property's aerial picture with the ticket Aerial's own Area tool. Each part of the roof is
  drawn, the parts are added up, and "Use 4,680 sq ft" puts the total in the correction's size
  box with the note "Measured on the aerial picture: 4,680 sq ft." Nothing is saved by the
  measuring: the correction's own Save does that, with its price shown first, as before.
- **Who:** a manager or an admin, the people who confirm and correct a size.
- **The map's outline** of the building, when our map has one, is drawn as a dashed guide. It is
  not counted.
- **Pressed beside Confirm** with a size the plan already has, it says "That is the size the
  plan already has. Press Confirm the roof size." and opens nothing.
- **No picture:** Kentucky and Tennessee only. Another state, or an address the map cannot find,
  says so in one sentence.
- **A pitched roof** is measured flat, as seen from above, and the window says so.
- Code: `src/components/roof-care/measure-roof.tsx`, the words and rules in
  `src/lib/roof-care-measure.ts`, one read-only server function in
  `src/lib/roof-care-measure.functions.ts`. The drawing and the arithmetic are the ticket
  Aerial's (`Stage` in `src/components/service/aerial-markup.tsx`, `src/lib/aerial-area.ts`): the
  window has none of its own, and a test says so. No database change.

### How it was proven

- **Tests:** `src/lib/roof-care-measure-nov30.test.ts` (36) and
  `src/components/roof-care/measure-roof-nov30.test.tsx` (20).
- **On a screen, on the merged code,** at the test customer's property with a paid plan, reading
  only: the picture came in about a second with all its tiles. Two areas were drawn and added
  up; Remove, Undo, Start over, zoom and a drag kept the sizes right. Use put the total in the
  size box and the note in the note box; Show the new price answered. Save was never pressed and
  the plan's size line read the same before and after. The same at a phone's width, by touch,
  with no sideways scroll.
- **How close it measures: the arithmetic.** A made-up outline of a known size was drawn corner
  by corner: the tool read 0.17% over the outline's true size.
- **How close it measures: a known size on the real picture.** The owner asked that evening
  "thats super close though right? definitely close enough to price these plans on". A football
  field is 360 ft by 160 ft inside its white border, 57,600 sq ft. The window was opened on a
  college field in Lexington on the Kentucky picture. Its four corners were found by colour in
  a sharp copy of the picture, not by eye: the rectangle came out 2.255 times as long as wide,
  against 2.25 for a real field. Those four corners were drawn in the tool with Snap off. It
  read **57,246 sq ft, 0.6% under**. That is the picture's scale and the tool together, on
  edges that are easy to see. A roof with trees over an edge, or an addition newer than the
  picture, is as close as its edges can be followed. A pitched roof is measured flat.

## 4. The Tech Board on a phone: drop on a day, then pick the technician

- **Before:** holding a ticket on a phone raised a block of every technician over the lower two
  thirds of the screen, and the ticket was dropped on a technician. A drop on a day only changed
  the date. A ticket taken off the board kept the day it had been on: the date it was due
  before was written over and gone.
- **Now, on a phone:** hold an unassigned ticket and the day cards stay on the screen. Over a
  day the held ticket says "Put on Tue, Dec 1 / Then pick the technician". Let go and a sheet
  comes up: "Who gets #6079 on Tuesday, Dec 1?" with a large button for every technician and
  "free" or "2 tickets" under each name. A tap gives them the ticket. Cancel, the X or a tap
  outside changes nothing: nothing is written until a technician is tapped.
- A ticket on the board is still dragged to another day (it keeps its technician) or back to
  Unassigned, and a tap still opens Move or reassign. The block of technicians under a held
  ticket is gone for every ticket, so a ticket on the board is given to another technician by
  the tap, not by a drag (`tech-board-phone-days-2026-11-20.md` describes the block as it was).
- The desk's board is as it was.
- **The date.** Dropped on a day, the ticket is due that day, as before. The date it had is now
  kept (`service_jobs.date_before_board`) and given back when its technician is taken off: the
  board says "Take it off Garry Peters / Unassigned, back to Tue, Dec 1" before the drop, and
  "Ticket #6090 is unassigned, back to Tue, Dec 1." after. Moving from day to day keeps the
  first date.
- **A date somebody states is the date.** Taken off and given another day in the same step, the
  ticket gets that day. A date typed on the ticket's form while a technician has it, or a Roof
  Care inspection pushed back, clears the kept date. A ticket that was already on the board
  before this change has nothing kept and behaves as before. Only an Open or Scheduled ticket.
- The rule is `src/lib/ticket-board-date.ts`, asked by `assignServiceJob`, `saveServiceJob`,
  `claimServiceJob` and `moveCarePlanTicketDate` in `src/lib/service.functions.ts`. The column
  is read and written through loose casts: the generated types are not edited.
- No notice was added or changed.

Database: `supabase/migrations/20261130300000_ticket_date_before_board.sql`, one empty column.
Run on the live database before the code was pushed. The published site never names it.

### How it was proven

- **Tests:** `src/lib/ticket-board-date-nov30.test.ts` (40) and
  `src/lib/board-touch-day-drop-nov30.test.ts` (34). Six older board tests were brought up to
  date with dated notes.
- **The live database, through the real server functions,** on one temporary ticket due Dec 10
  with nobody on it, with every notice switched off for the run so nobody was told anything:

  | Step                                     | Date   | Kept   | Technician | Stage     |
  | ---------------------------------------- | ------ | ------ | ---------- | --------- |
  | At the start                             | Dec 10 | none   | nobody     | Open      |
  | Dropped on Dec 3, a technician picked    | Dec 3  | Dec 10 | test login | Scheduled |
  | Moved to Dec 4                           | Dec 4  | Dec 10 | test login | Scheduled |
  | Dragged back to Unassigned               | Dec 10 | none   | nobody     | Open      |
  | Put on again, taken off with Dec 4 named | Dec 4  | none   | nobody     | Open      |

  The board's own read answered Dec 10 as the date it would go back to. The ticket's History
  named each change ("date before board — → '2026-12-10'"). The ticket, its follow-ups and its
  History rows were removed and the ticket counter put back.

- **On a phone's screen** (an emulated iPhone 13 and a 320 px phone, by touch, with every save
  blocked): a short press lifts nothing; a hold lifts the ticket and the days stay; the day
  under the finger lights; letting go opens the sheet with eight technicians, each button 56 px
  tall; Cancel leaves the ticket where it was; a swipe scrolls the page; a tap opens the
  ticket's details. No sideways scroll and no page error.
- **On his own phone:** the owner published and tried it the same evening: "i tested the new
  drag it seemed to work".
- **Not seen:** the "back to …" words on a real ticket, by us.

## 5. A repair started from a Roof Care request's opportunity does not mark it Won (issue 6)

The owner asked why a ticket would be started from such an opportunity at all, was told it
would be rare (a customer asks for a plan and also writes about a leak), and said "go on 6".

- **Before:** Start a ticket with a repair marked the opportunity Won, though an opportunity
  from a Roof Care request turns Won when its plan is paid. Link an existing ticket has followed
  that rule since Nov 26.
- **Now:** the database leaves it where it is and answers why
  (`move_opportunity_from_ticket`, `supabase/migrations/20261130400000_care_request_not_won_by_a_ticket.sql`),
  and the page says the sentence the link says: "The opportunity was not marked Won: it came
  from a Roof Care request and turns Won when its plan is paid." An inspection still makes an
  Open one Contacted, and a repair from any other opportunity still marks it Won.
- **Proven:** `src/lib/care-request-not-won-by-ticket-nov30.test.ts` (11 tests). On the live
  database, one trial run and rolled back: a repair from a Roof Care request's opportunity
  left it Open with the reason; an inspection from it made it Contacted; the repair again left
  it Contacted; a repair from an opportunity that is not from a request made it Won. The
  function's fingerprint on the live database equals the file's, and its grants are as before.

## 6. The owner's own test of every way to sign up

He asked for the order and the accounts, then said "go ahead and set up the test properties
and ill work through them". Under his test customer, six properties named Test 1 to Test 6 were
added, with a repair ticket at Test 3 for himself and one at Test 4 for his test technician
login. They are his test rows and are removed at his word, with whatever his tests make.

## The whole suite

713 files, 11,225 tests, all pass. Lint has no errors, types are clean, the build passes.
