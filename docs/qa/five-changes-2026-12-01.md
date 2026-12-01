# Five things from the owner, Dec 1, 2026 (evening)

The owner: "i have a few things i need to add. if someone makes the same ticket for the same
property within 24 hours we need a popup that says are you sure so we dont duplicate tickets
unintentionally. Does the merge function merge two of the same tickets or tickets to inspection
or what? the same day inspection on the care plan should only be offered with the technician
that is offering it has no other jobs assigned to them that day or the other jobs are completed
and its not past noon. if it is the same day inspection should not be offered. also on
individual users should have the option to customize the nav bar by putting a small colored dot
by whichever nav menu option they want, this should be under my account and appearance, this
allows for quicker navigation. id also like to add another status to bids called unused, this
should appear after lost on the list ... also on work overview if you diselect tickets on show
will that still show inspections since inspections are technically a ticket?"

Four things were built, each by a helper in its own copy of the code, then merged, run through
the whole check chain together and proven in a browser on temporary rows. Two were questions.

## 1. The same ticket twice: "Are you sure?"

- **The same ticket** is the same type (repair, warranty, inspection, other) at the same
  property, not deleted, made in the last 24 hours. Any stage counts. A Roof Care plan's own
  inspection counts as one already there.
- A ticket with no property: the same customer, the same type, and the older ticket also has no
  property. No customer and no property: never asked.
- It asks only when a person makes a NEW ticket. Saving a ticket never asks. The tickets the
  site makes for a Roof Care plan are not asked.
- Both ways a person makes a ticket ask: the ticket form (every "new ticket" button leads to
  it) and "Create repair ticket" on a finished inspection.
- The popup: "Are you sure?", one sentence naming what was found ("A repair ticket for this
  property was already made today: #6079, made at 5:10 PM."; a ticket a person made also says
  by whom), and three buttons: Cancel, Make it anyway, Open #N. Open #N is the lit one, so the
  easy press is the safe one. Nothing is written until the person answers.
- "Make it anyway" makes the ticket and writes one line in its activity: "Made although #6079
  was made for this property in the last 24 hours."
- The server asks the same question itself: without the confirmation it makes nothing, whatever
  the screen sent.

The rule and the words are `src/lib/ticket-duplicate.ts`; the lookup and the activity line are
`src/lib/ticket-duplicate.server.ts`; the popup is
`src/components/service/ticket-duplicate-dialog.tsx`. Anything new that makes a ticket from a
person's action must call `duplicateTicketAsk` before the insert and `noteMadeAnyway` after it:
a test reads the whole of `src/` and fails until it does.

Proof: `src/lib/ticket-duplicate-dec01.test.ts`, 58 tests. In a browser, on a temporary customer
with two temporary properties:

- A repair at the other property: made, no popup.
- A repair at the property that already had one: the popup, with the first ticket's number and
  time. Cancel made nothing and kept what was typed. Open #N went to the first ticket. Make it
  anyway made the ticket, and its activity holds the line.
- With two there already, the sentence listed both, newest first, with who made the one a
  person made.
- On a phone's width the popup stayed inside the screen.

Not built, and said to him: two people pressing at the same instant can both get through, and a
ticket brought back from deleted is not asked.

## 2. The same day inspection

The sign-up's first choice for the first inspection, "As soon as your payment is received", is
the same day inspection: when the plan is paid the day it is signed, the first inspection's
ticket is made for that day and given to the person who signed it up, if they are a technician.
So it is that person's own day that is asked about. It is offered only when all three hold:

1. The person signing the plan up is a technician.
2. They have no other job today that is not finished. A job is a ticket dated today that is
   theirs, as its technician or on its crew. Finished is Done, Authorized, Invoiced or Closed.
   The ticket they are standing on, at that property, is not another job.
3. The office's clock is not past noon: offered through 12:00 PM, not from 12:01 PM.

When it is not offered the choice is not drawn at all, and one muted line under the choices
says why: "A same day inspection is not offered after noon." or "A same day inspection is not
offered while you have other jobs today that are not finished." A person who is not a
technician is told nothing: the choice is simply not there. The server refuses the same thing
with its own clock and a fresh read of the jobs, and says what to do: "It is past noon, so a
same day inspection can no longer be offered. Pick another time for the first inspection."

The rule and the words are `src/lib/roof-care-same-day.ts`; the reads are
`src/lib/roof-care-same-day.functions.ts`; `signUpPlan` asks it for every door (the office's
window, the window opened from a request, Start the plan). A plan started by itself from a
public request always uses the inspection window, so it is not touched. The renewal and the
public page offer no such choice. Plans already signed, what happens at payment, the terms and
the emails are as they were. No database function was changed.

Decided by the session and said to him:

- The office (a person who is not a technician) is no longer offered the choice at all.
- Noon holds even with no other jobs. His sentence can also be read as "no other jobs at any
  hour, or other jobs finished and not past noon".
- Only tickets dated today count. One dated yesterday and still open does not hold it back.
- By check, or by a card link paid later, the inspection is dated the day the payment is
  recorded, which can be another day or late in the day. That is as it was; a solution was
  offered and is not built.

Proof: `src/lib/roof-care-same-day-dec01.test.ts`, 43 tests. In a browser, at a temporary
property, signed in as the test login (a technician):

- At the real time, 5:22 PM: two choices, and the after noon line.
- With the browser's clock set to 10:00 AM and no job today: three choices, no line. Signing
  with the same day choice was then refused by the server, whose own clock was past noon, with
  the sentence above. Nothing was signed.
- With a temporary ticket dated today in the test login's name: two choices, and the other jobs
  line. With that ticket marked Done: three choices again.
- At 12:00 PM three choices; at 12:01 PM two, and the line.

Not seen on a screen: a person who is not a technician, and a ticket the person is on only as
crew. Both are in the tests.

## 3. Menu dots

Each person can put a small coloured dot beside any option of the left menu. It is their own,
kept with their account (`profiles.nav_dots`), so it follows them to every device.

- My account, Appearance, "Menu dots": a button "Choose dots" opens the person's own menu
  options in the menu's order, each with eight colours (red, orange, yellow, green, teal, blue,
  purple, pink). A tap saves at once and the menu shows it at once. A tap on the picked colour
  takes the dot off. "Clear all dots" shows only when there is one.
- The dot sits after the option's name; in the folded menu it sits on the icon's corner; on a
  phone it is as on the wide menu. Nothing in the menu moves.
- The five pages inside Estimate Pricing carry dots. The tabs inside those pages do not.
- A person writes only their own dots, through the database function `set_my_nav_dots`, which
  touches that one column. Run on the live database on Dec 1
  (`supabase/migrations/20261201300000_profiles_nav_dots.sql`) and tried there: a person's own
  dots saved, their role and access untouched, another person's row untouched, a wrong colour, a
  wrong key, a list and nobody signed in all refused.

The rule is `src/lib/nav-dots.ts`. A new menu row needs a line in `MENU_OPTIONS` and in
`menuGroupsFor` there (a test fails until it has one).

Proof: `src/lib/nav-dots-dec01.test.ts`, 58 tests. In a browser as the test login: 20 options
listed; blue on Project Bids showed in the menu at once and after a reload; in the folded menu
the dots sat on the icons and no icon moved; on a phone's width no sideways scroll; a second tap
took the dot off; Clear all took the rest off. The test login was left with no dots.

## 4. Bids: the status Unused

A fifth status, after Lost, for a bid variation that was not the one picked.

- Closed like a lost bid for everything about work to do: not on Work Overview, never overdue,
  no due or past due notice, not a step its opportunity waits on, its due date may be cleared.
- Not a loss: no reason is asked, and it is in neither the Won nor the Lost number on the Owner
  page.
- It does not move the opportunity. The project's opportunity follows the bid that was picked.
- Project bids and trade bids both have it. The order everywhere is Draft, Submitted, Won, Lost,
  Unused. The badge is violet.
- The database needed no change: the status column takes any word, and its rules ask for the
  statuses they act on by name.

The rule is `src/lib/bid-status.ts` (`BID_CLOSED_STATUSES`, `bidIsClosed`,
`bidMovesOpportunity`). Anything new that asks whether a bid is still open asks `bidIsClosed`.

Proof: `src/lib/bid-status-unused-dec01.test.ts`, 30 tests. In a browser, on a temporary draft
bid three days past its due date: the status list read Draft, Submitted, Won, Lost, Unused;
picking Unused said "Status: Unused" and asked nothing; the bid moved to a group "Unused bids"
after Lost and no longer said Overdue.

Not built, and said to him: asking "mark the other bids of this project Unused?" when a bid is
marked Won.

## 5. The two questions

- **Show on Work Overview.** Inspections have their own tick. With Tickets unticked the
  inspections stay. Tried on the local page: 1 ticket and 2 inspections showed, Tickets was
  unticked, the 2 inspections stayed; the tick was put back. He was asked whether to rename the
  tick and said: "Just leave it as it is."
- **Merge.** The only Merge is for customers ("Merge into…" on a customer, admins only). "Link
  an existing ticket" is on an opportunity and ties a ticket to it. Nothing folds one ticket
  into another, and at his word nothing is built for it.

## The chain and the cleanup

Lint 0 errors, types clean, the build passes, and the whole test run passes. The temporary
customer, its two properties, four tickets and one bid were removed with their activity, their
notices and their history lines, and the ticket counter was put back to the largest number left.
