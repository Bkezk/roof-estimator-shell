# Coming back, and the Owner page's Timing tab (Dec 4, 2026)

Owner: "We need a way to keep things from being untouched and overdue and notifying people when
work is being done on the ticket any ideas? Also we need to keep track of stats of average ticket,
oops, and bids open to close times any ideas?". He was given seven ideas and a mockup, asked
where each would be ("I'm trying to add more relevant data but not overwhelm"), and said "go on
2, 4, 5, 6, 7". Not built: 1 (any work on a ticket pauses its overdue reminders, with an In
progress chip on Work Overview) and 3 (the reminder says what was last done).

## 2. Coming back

Leave site, on My tickets' clock banner and on the ticket's own clock line, opens a sheet:

- "Not finished, I'm coming back", picked to start with: the next two working days as buttons
  ("Tomorrow, Fri" when the next working day is tomorrow), or Pick a day. The day must be after
  today and within 90 days; a day out of range is said under the buttons and Leave site is grey.
- "Just leaving for now": Leave site as it always was.

With a day, the server (`setFieldStatus`, `back_on`) checks it before anything is written, stops
the clock as before, then moves the ticket's date to that day (`moveTicketForReturn` in
`src/lib/service.functions.ts`). A day stated this way is the ticket's date, as a date typed on the
form is: a date the Tech Board had kept is done with (`boardDateWrite`, "form"). The activity says
the date move and "Not finished on Thu, Dec 4. Coming back Mon, Dec 7.", and the ticket's reminders
follow the new date, so it is not overdue before then. As with every moved day, the admins and
managers on the tickets' "Each step" line hear of it. The rule and words are
`src/lib/coming-back.ts`; the sheet is `src/components/service/leave-site-sheet.tsx`.

Work Overview needs nothing new for it: the ticket is simply on its new day, and not red.

Proof: `src/lib/coming-back-dec04.test.ts`. In a browser on a phone, on a temporary ticket of the
test login: On site, then Leave site opened the sheet with "Tomorrow, Fri" and "Mon, Dec 7"; a day
a year out said "The day you are coming back must be within 90 days." with Leave site grey; Mon,
Dec 7 sent `to: "leave"` with `back_on: "2026-12-07"`. That press was stopped before it reached the
server, because a moved day tells every admin and manager, the owner included, and a temporary
ticket's notice should not reach them; the move itself is proven by the tests. "Just leaving for
now" then left the site for real ("Left #6080 · 0.25 h labor logged"). Everything temporary was
removed and the ticket number put back.

## 4, 5 and 6. The Timing tab

A third tab on the Owner page, beside People and Business, which are unchanged. It opens on:

- a tile each for tickets (made to closed), opportunities (made to won, lost or no response) and
  bids (made to won or lost): the typical days, how that compares with the period before, and how
  many it is of ("few yet" under five). 30 days, 90 days (the start) or 12 months;
- open now, by age: one bar each, under a week, one to four weeks, over a month; a tapped colour
  lists those items, each a link;
- By person, folded shut: tickets by technician, opportunities by who they are assigned to, bids by
  who started them; closed in the period, typical, open now and over a month old.

A tapped tile opens where its days go (tickets: made to Done, Done to Invoiced, Invoiced to Closed;
opportunities: made to first contact, first contact to closed; bids: made to sent, sent to
decided), the longest step, and for tickets each ticket type with its slowest ticket. Typical is
the middle one, so one very slow job does not pull it up; the average is said under it.

What closes each: a ticket, its last Closed in the stage history; an opportunity, `decided_at`
(below); a bid, the day it was marked Won or Lost. Unused is not a decision. Open: a ticket not
Closed (Done and Invoiced included), an opportunity not Won, Lost or No response, a bid in Draft or
Sent. Admins only. The rules are `src/lib/owner-timing.ts`, the read `getOwnerTiming` in
`src/lib/owner-timing.functions.ts`, the tab `src/components/owner-timing.tsx`.

Proof: `src/lib/owner-timing-dec04.test.ts`. In a browser, desktop and phone, as the test login on
the live data: the bids tile said 30 days of 12 decided and the open bars 7 tickets, 1 opportunity
and 16 bids; a separate count on the live database gave 12 bids decided in 90 days with a middle of
30.5 days, 16 open bids and 7 open tickets. A tapped tile, a tapped colour, By person and 12 months
all opened; no sideways scroll on a phone; no page errors.

## 7. The day an opportunity is decided

`crm_opportunities.decided_at` (`20261204100000_opportunity_decided_at.sql`, run on the live
database on Dec 4): set by the database when the status becomes Won, Lost or No response, kept on a
re-save, emptied when it is opened again. Earlier ones were filled from the audit history. Proven
on the live database in a block that was rolled back: blank while open, set on Won, the same on a
re-save, emptied when moved back to Contacted. Read through a loose cast.

## The Bids tile measures bids that went overdue (Dec 4, 2026, evening)

The owner: "On the timing page, percent of bids going overdue is probably a better metric than
open to close date do we have that info anywhere else? If not can we make the bid info on the
timing page reflect the percent of bids going overdue rather than the open to close dates".
Nothing showed it: Work Overview and Owner › People show only the bids overdue now.

- The Bids tile: the share of the bids due in the period that went overdue, with "N of M bids
  due in this period" and the change from the period before in points.
- Overdue, as Work Overview says it: sent after the due day, by the office's day the bid was
  first marked Sent, or still a Draft once its due day has passed. Sent on the due day is on
  time. Not counted: a Draft due today or later, a bid with no due day, and a bid marked Won,
  Lost or Unused that was never marked Sent.
- Tapped: the late bids, the latest due first, with the due day, the sent day or "not sent
  yet", the days late and who started it, and how many drafts are past due now.
- By person › Bids: each person's bids due, how many went overdue, and the share.
- Bids are no longer in Open now by age.
- Seen on the live data that evening: 5 of 8 bids due in the last 90 days, 63%.
- `src/lib/owner-timing.ts` `bidOverdue`; tests `src/lib/owner-timing-bids-overdue-dec04.test.ts`.

### A draft marked Won or Lost without being Sent (Dec 5, 2026)

The owner: "my fear is people make them won or lost to avoid it ending up on the overdue tab",
"we really need to know if we lost a bid because it went overdue", "1 would count won bids late
when we wouldn't have won them if they were late", then "go with 1". A bid never marked Sent:

- marked Lost after its due day counts as overdue, from the due day to the day it was marked
  Lost, and the late list says "marked Lost, never Sent";
- marked Lost on or before its due day counts as on time;
- marked Won counts as on time: a late bid would not have been won;
- marked Unused is not counted, as another version of a project.

It counts in the period its due day falls in, as every bid on the tile does.
