# In progress on Work Overview, and the close-out made clearer (Dec 4, 2026)

The owner picked five mockups from his ticket test: "go on 1, 2, 3, 4, 5". All five are built,
the database part is run on the live database, and each was seen working in a browser with
temporary tickets of the session's own, which were then removed with everything they made (no
notice went out; the next ticket number was put back).

## 1. In progress, without a new tab

A ticket past its date that somebody worked on in the last 3 working days is "in progress".

- **Work Overview.** It stays in the Overdue column, at the bottom, with an amber edge. In place of
  the red "Overdue N days" and "Reminders every 3 days" it says "In progress · last work
  yesterday" and what the work was with "Reminders paused" ("3 h on site · Reminders paused").
  It has no Snooze. The column's number is the untouched ones; under the heading an amber line
  says "1 in progress, reminders paused". On a phone the tab reads "Overdue (1 · 1 in progress)".
  The heading is red only while something untouched is in it.
- **Reminders.** Its past-due reminder is not sent and not claimed, so it stays due: on the first
  pass after 3 working days with no work it goes out again. Work on a Monday holds it through
  Wednesday; on Thursday it is reminded. A weekend does not count. Reminders before the ticket's
  date are never held. If the database cannot answer, the reminders go out as before.
- **What counts as work.** Field work only: a time line (on the day the work was done), a clock
  running on the ticket, a picture (not the office's aerial), the clock's own on site and leave
  site marks, the customer's signature. An office note, a date move, an edit, a stage change or a
  call in the contact log is not work.
- **Where.** The database function `ticket_last_work` (`20261204400000`, run live), the rule in
  `src/lib/ticket-in-progress.ts`, the column in `src/lib/my-work.ts` `groupWork` and
  `src/components/my-work-page.tsx`, the reminder pass in `src/lib/notify.server.ts`
  (`dueFollowups`, counted as `inProgress`). Tests: `src/lib/ticket-in-progress-dec04.test.ts`.
- **Seen.** A temporary ticket overdue since Nov 25 with 3 hours logged yesterday showed at the
  bottom of Overdue in amber, "In progress · last work yesterday"; one with no work stayed red.
  The function answered the one real overdue ticket (#6058) with its last work on Nov 9, so it
  is not in progress and is reminded as before.
- **Not changed.** The "not started" escalation after 2 working days still asks whether any time
  was ever logged, as before.

## 2. The repair boxes

- "What was wrong" says "optional": it was never required.
- "What you did to fix it" has a "Required" tag and, while empty, an amber outline and "Needed
  before the next step."
- The Before or After photo the step waits for has an amber outline and "· Required".
- Under a grey Next, the line is an amber button: "Still needed: Say what you did and take the
  After photo on 1 repair. Tap here to go to it." It opens that repair and puts the cursor in its
  "What you did" box.

## 3. The Time step

- **The clock used** (running here, the On site stamp, or a line the clock wrote): a green line
  says "Done: your clock is logging this. Nothing to press." No travel estimate is offered.
- **No clock:** the travel estimate is a line, "Travel, estimated round trip 0.75 h", with "Saved
  by itself when you press Next. Change the hours first if they are wrong." and two buttons,
  Change hours and No travel. Next saves it, and so does Complete when Next was never pressed on
  the step. The hours shown are the hours saved, to the quarter hour.
- While Change hours is open, nothing saves itself: Next waits and says "Press Add travel to save
  the hours you changed". Found in the session's own review: before that, Next saved the estimate
  over the hours typed.
- With no labor line: "Labor: press Add time for the hours on site."
- `src/components/service/travel-suggestion.ts`.

## 4. The notes are optional

Next works with the box empty; the "Skip — nothing to add, next step" button is gone. The box says
"optional".

## 5. The inspection's findings

One question, "What does the roof need?", with three answers: "Nothing right now, it's in good
shape", "Repairs", "A new roof". One answer lets the technician go on; a note or a picture alone
does not. "Nothing right now" stands alone (it clears the other two); Repairs and A new roof can go
together. "Nothing to add" is gone. The note is "Anything the checklist didn't cover", optional. The
answers are kept where they were: "Nothing right now" is the ticket's `notes_skipped_at`, Repairs
the inspection's `recommend_repairs`, A new roof `recommend_new_roof`. The office still decides the
outcome after Done, as before.

Tests for 2 to 5: `src/lib/closeout-dec04.test.ts`, and the older close-out tests updated to the
new rules.
