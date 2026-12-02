# The owner's second list, Dec 2, 2026

The owner: "on 3 how are the inspection tickets generated? go on 5 but show the bids that will
be marked unused. get rid of that care plan it was a test please. can you add the ability to
upload a document when clicking the documents tab and just be able to upload a PDF so its
associated with the ticket/bid etc. also you should be able to click and drag to place snippets
like the other modules. also when you import a document i wasnt able to delete individual pages
... the attached screenshot shows a bid that was able to be created with no due date ... on the
[a customer's] bank when we did a planswift import the flat coping cap was added as a custom
item rather than associating it with the proper inventory item. also test the merge function
works well. also can you take an inspection then take it to a bid? or take it to a repair?"

Each build was made by a helper in its own copy of the code, merged, run through the whole
check chain together and proven in a browser on temporary rows, which were then removed. What
the dead-end search of the same day found and has not been fixed is not written here: it is
kept on the live database (`office_reference_notes`, key `dead-ends-2026-12-02`).

## 1. A bid marked Won offers the project's other bids as Unused

Right after a bid becomes Won, from any screen, a popup asks "Mark the other bids of this
project Unused?" and lists them: a tick (on to start), the name, the status, the total and a
few words of why it is on the list. Buttons: "Leave them as they are" and "Mark N Unused".
Nothing changes until the button is pressed. With no other bids, nothing is shown.

- The project's other bids: not deleted, Draft or Submitted, the same kind, the same customer,
  and at least one tie: the same opportunity, a copy, the same inspection, the same takeoff,
  the same property, or the same name. The rule and its words are `src/lib/bid-siblings.ts`.
- A copy now keeps which bid it was made from (`bids.copied_from`); older copies are found by
  the name.
- The opportunity follows the won bid: when the won bid has none of its own and exactly one
  opportunity is tied to the bids being marked, the popup says so and the opportunity is tied
  to the won bid and turns Won by the database's own rule. An opportunity from a Roof Care
  request is left alone.
- `sync_opportunity_from_bid` answers "other bid" when the opportunity's pointer is on another
  bid that is still on file, so a set-aside bid marked Lost later cannot turn a Won
  opportunity Lost. Patched in place on the live database on Dec 2.
- Undo on Work Overview sets the won bid back; the bids already marked Unused stay Unused.

Proof: `src/lib/bid-siblings-dec02.test.ts`, 102 tests. In a browser, three sample bids for one
project and one opportunity: marking one Won listed the other two with their totals and the
line about the opportunity; unticking one changed the button to "Mark 1 Unused" and took the
line off; "Leave them as they are" changed nothing; "Mark 2 Unused" marked both, tied the
opportunity to the won bid and turned it Won. On a phone's width the popup fits.

## 2. A new bid always has a due date

The bid in his picture was a copy made on Nov 9 at 4:39 PM. The copy's due date became
required in a change stamped that same morning, so the site published at that hour most likely
still ran the build before it; publish times cannot be seen. Every way a bid is made was read:
the estimator's save, a copy and a trade bid already asked the rule; "Import old bids" did not
and now asks for a day for each file that comes in Draft or Submitted. A test reads the code
and fails when anything inserts a bid without asking `bidDueDateProblem`
(`src/lib/bid-due-date-dec02.test.ts`). Left as it is and said to him: a closed bid whose day
was cleared can be reopened with none.

## 3. Upload a PDF to a ticket or a bid

Every Documents list of a ticket or a bid has "Upload a PDF" beside New document. A PDF only
(the file's own first bytes are checked), at most 25 MB. It is kept with that ticket or bid in
the same table and bucket as the made documents, marked `documents.source = 'upload'`, and
shows as "Uploaded" with who and when. It opens, can be shared by link and emailed, and is
never opened in the editor. Deleting it removes its file too. The same people who can make a
document can upload one; a technician-only login cannot. The rule is
`src/lib/document-upload.ts`.

Proof: `src/lib/document-upload-dec02.test.ts`, 56 tests. In a browser on a temporary ticket:
plain text named .pdf was refused with "Only a PDF can be uploaded here."; an empty file was
refused; a real PDF was listed as "Uploaded · … by Claude" and its file was in the bucket; the
editor's address for it said it cannot be opened there; Delete removed the row and the file.

## 4. The document editor: drag a snippet, delete one page of an imported PDF

- Every row of Saved snippets drags onto a page and lands where it is dropped, as one undo
  step. A whole-page snippet lands as its modules in their order; its + still adds a new page.
- Each page of an imported PDF has its own Delete, on the sheet and in the Pages list, with
  "Deleted, Undo". The file is not rewritten: the pages left are kept on the document
  (`keptPages`), so Undo brings one back and an older document shows every page. The made PDF
  leaves the deleted pages out. The rule is `src/lib/documents/pdf-kept-pages.ts`.

Proof: 53 new tests. In a browser on a temporary document: a three page PDF was imported; page
2 was deleted, brought back by Undo and by Ctrl+Z, deleted again by redo; after Save and a
reload it stayed deleted; the made PDF had three pages (the document's own and the two left).
A page snippet was dragged onto a page: 10 modules became 20 with the blue drop line showing,
one Ctrl+Z took them off, redo put them back.

## 5. PlanSwift: a row named as a catalog row goes on that row

A sheet row that would become a custom Non-DL line (coping, sheet metal, a Non-DL line) is
looked up in the Non-DL catalog by its name, ignoring case, spacing, plain punctuation and one
plural "s". On a match the feet go on the catalog's own row, with the catalog's price and
labor; two sheet rows of one name add up; no match is a custom line as before. The review
screen says where each went ("the catalog's Sheet Metals row" against "a Sheet Metals line").
The rule is `src/lib/planswift/nondl-catalog.ts`. Bids already saved are not touched: in his
bid the custom line is removed by hand and the feet typed on the catalog's row.

Proof: 25 new tests. In a browser, a made-up sheet with "Flat Coping Cap" 41.5 ft and "flat
coping caps" 10 ft: the review read 51.5 ft on the catalog's Sheet Metals row, and a row with
no catalog match stayed a Sheet Metals line.

## 6. The same day inspection at payment

Asked how the plan's inspection tickets are made, he was told: by the site, 14 days before an
inspection is due or at once when it is due sooner, with nobody on them, except the same day
one. He then said "go with you same day ticket suggested fix", and of its first version's two
weeks "so wouldn't the first inspection be due during one of the windows or one of the dates
chosen? why two weeks?".

Now: the same day inspection stands only when the plan is paid on the day it was signed and
the office's clock is not past noon. Any other payment of a plan signed with that choice puts
the first inspection in the inspection window, by the rule of the sign-up's third choice.
`roof_care_start` and `roof_care_make_tickets` are patched in place
(`supabase/migrations/20261202600000_roof_care_same_day_at_payment.sql`).

Proof, on the live database in trials that rolled themselves back, at 10:59 AM: signed and
paid that day, the ticket was scheduled for that day and given to the technician who signed
it; signed the day before, the first inspection was due Dec 2 to Dec 31 and its ticket was
open with no day and nobody.

## 7. A finished inspection with no checklist saved

A Done inspection with no checklist showed "The checklist has not been saved on this ticket."
and none of the three next steps. He chose: show the three buttons anyway. Now the line reads
"No checklist was saved on this inspection. You can still choose what happens next." over the
same three buttons, and the server no longer refuses a repair ticket for the missing
checklist. The rule is `src/lib/inspection-next-step.ts`.

Proof: 45 new tests. In a browser on a temporary inspection set to Done with no checklist: the
line and the three buttons showed; No action needed was recorded and taken back; Create bid
carried the inspection; Create repair ticket went on to the same-ticket question because a
repair ticket had been made at that property that day.

## 8. Done by the session itself

- The test care plan RC-1001 was removed at his word, with its draft invoice and notices, and
  the request it came from, whose opportunity had already been deleted. The next plan is
  RC-1001 and the next request R-4004.
- The customer merge was tested on the live database in trials that rolled themselves back:
  properties, contacts, tickets, bids, opportunities, tasks and follow-ups moved; the kept
  customer's primary contact stayed primary; a person who is not an admin was refused. One
  gap was found and closed: a request from the public pages now moves with its customer
  (`supabase/migrations/20261202500000_merge_accounts_public_requests.sql`, patched in place).
- An inspection can be taken to a repair ticket and to a bid: both were done on a temporary
  finished inspection.

## The chain

Lint 0 errors, types clean, the build passes, 747 test files and 12,144 tests pass.
