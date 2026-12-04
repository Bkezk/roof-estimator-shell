# The owner's ticket test, and what it changed (Dec 4, 2026)

The owner went through a ticket and the Inventory page and listed what was unclear or broken.
What was clear is built; what was a design question was answered with a mockup and waits for his
word.

## Built

1. **Open ticket on My tickets' clock banner** (owner: "once someone is on site and its tracking
   their time and the header pops up on my tickets that header ideally needs a open ticket button
   as well"). Under Leave site and Complete, a full-width Open ticket opens the ticket's own page,
   as a card's Open ticket does. `src/lib/banner-open-ticket-dec04.test.ts`.
2. **Roofing material condition** (owner: "membrane condition needs to be updated to roofing
   material condition"). The first checklist row on the live database (`20261204300000`) and in
   `DEFAULT_CHECKLIST`. Inspections already saved keep the label they were saved with; the next
   save of an inspection takes the new one.
3. **An inspection's findings picture counts as a finding.** Found while answering "it wont let you
   move forward without saying additional repairs or recommend a new roof": a picture on the
   findings roll with no note hid "Nothing to add" (`findingsBlank` counts pictures) while the step
   still waited for a note, and the technician was stuck. `findingsGiven` counts the pictures now.
4. **Inventory: Tyler's material that was not chosen** (owner: "he selected a type of material then
   a pop up happened and the material he selected was not selected and he had to search it again.
   this was on his phone"). The dialog's search was built only from the priced catalog
   (`listPriceTargets`), which a technician may not read. For a technician the list held only
   service materials with no catalog twin: a material tapped on a stock card opened the dialog
   with nothing chosen, the search box took the focus (the keyboard is the "pop up"), and the
   material could not be found. Every stocked cell is an option now, for everyone, merged with the
   catalog where the person may read it (`src/lib/inventory-product-options.ts`), and the priced
   catalog is asked for only by people allowed to read it.
5. **Inventory: every place is offered** (owner: "when you click put in inventory shop is auto
   selected all the options should be available"). The place list shows every place every time,
   the chosen one marked; it used to show only the chosen place with a small Change. A new place
   keeps the material when it can take it (anything can be put anywhere; a take keeps it only where
   it is in stock), so a slip of the finger does not lose it.
6. **Inventory: what it is for keeps the amount** (owner: "on take from inventory changing what is
   it for deletes the amount of material entered previously"). No choice of purpose clears the
   amount; "Only N on …" still re-checks it against the place.
7. **Inventory: the buttons' names** are "Take from inventory/vehicle" and "Put in
   inventory/vehicle", on the page, the rows, the dialog's title and its Save. The phone cards keep
   their short "Take" and "Put in". The History tab's "Put in inventory" (a ledger line's kind) is
   unchanged.

Proof: the tests named above and `src/lib/inventory-dialog-dec04.test.ts`; the full suite passes.
In a browser on a phone, as the test login (an admin): Put in listed Shop (marked) and the four
service vehicles; Take from a stock card opened with the material chosen; an amount of 2 stayed
through A job and then two vehicle choices. Nothing was saved. Tyler's case itself could not be
run in a browser: the test login may read prices, as Tyler may not; it is proven by the tests of
the list and of the page's wiring.

## Answered with a mockup, waiting for his word

The mockups are on the session's mockup page, screens 7 to 9.

- In progress without a new column or tab: the worked-on ticket stays in Overdue, sorted to the
  bottom, with an amber line in place of the red one, and the column's count says "1 · 1 in
  progress".
- The repair's two boxes: "What was wrong" marked optional (it was never required), "What you did
  to fix it" marked Required, and a tappable line under Next naming what is still needed.
- Time: with the clock used, the step says it is done and offers nothing to press; with no clock,
  the estimated travel is saved by itself on Next, with Change hours and No travel beside it.
- Notes: optional, so Next works with the box empty and the Skip button goes away.
- Inspection findings: one question, "What does the roof need?", with "Nothing right now, it's in
  good shape", "Repairs" and "A new roof"; "Nothing to add" goes away.

## Photo limits (asked)

No limit on how many pictures a ticket or a repair takes. A picture over 1.5 MB is shrunk on the
phone to 2,048 px on its long side (JPEG at 85%), else kept as taken; the storage takes up to 25 MB
a file, in JPEG, PNG, WebP and HEIC. Two shrink and three upload at once; without signal they wait
on the phone and go up when it returns.
