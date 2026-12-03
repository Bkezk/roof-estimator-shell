# Measuring on a ticket's Aerial, and Open as takeoff (Dec 2 to 3, 2026)

The owner asked what the scroll wheel does on the aerial pictures, then: "could we make the
tickets aerial more like the takeoff as far as the labeling capabilities go? Potentially allowing
it to become imported to a takeoff file to be edited further or imported straight to a bid?" He
was given three ways and told the gap: "technicians don't have access to the takeoff tool as that
allows access to the bids." He was offered measuring tools on the ticket with a button for the
office, and answered: "It should be on every tickets, it doesn't need to notify anyone it just
needs to be visually seen, the tags and texts should show in the takeoff as they do now.
Everything needs to be optimized to work on and iPad and phone as well".

## What a technician has on every ticket's Aerial

- **Line.** Tap along an edge; a tap near an Area's corner or another Line's point joins it
  exactly. Tap the last point again, double-tap or press Finish line to end it (Enter on a
  keyboard; Esc drops it; Undo takes the last point off). Its form asks what it is, in the
  takeoff's own words: Parapet wall, Gutter, Expansion joint, Walkway pad or Other. A parapet
  wall takes its height in inches. Its length in feet is read off the imagery's own scale.
- **Count.** Tap a spot; its form asks Drain, Pipe stack, Vent, Curb, Scupper or Other. A curb
  takes its width, length and height above the roof; a pipe or a drain its size (a pipe has the
  takeoff's quick sizes). A deficiency stays a Tag.
- Every number box starts blank, and blank means not measured. A size of 0, words or over 600 in
  is refused in one sentence. Either one can have a name of the technician's own.
- Each one is listed under the picture with its sizes ("Parapet wall 1 · 92 ft, 36 in high",
  "Curb 1 · 26 × 26 in, 12 in high"): a tap shows it on the picture, the pencil changes it in the
  same form, the bin removes it. The saved picture draws them and lists them in its legend.
- **Seen without opening anything:** the Aerial box's line on the ticket says what was measured,
  "1 tag, 1 area, 1 line, 2 counts · saved Dec 3". Nobody is notified.
- **A phone or an iPad:** the form is the bottom sheet the tags already use, with thumb-sized
  buttons (44 px) and the number keyboard for sizes; a new Count moves where the picture is
  tapped while its sheet is open. On a computer the form opens beside the mark.

The rules and words are `src/lib/aerial-measure.ts`; the marks (`run` and `count`) are in
`src/lib/aerial-markup.ts`; the screen pieces are `src/components/service/aerial-measure-ui.tsx`.

## Open as takeoff

Only for people who have the takeoff (`canAccess(profile, "takeoff")`), beside Save markup. It
makes a takeoff named "Ticket #N · customer", tied to the ticket's customer, and opens it:

- the picture is the ticket's imagery at the ticket's zoom, widened so every mark is on it (a
  picture past 4,000 px steps out one zoom level), with the tags and text painted on it as the
  ticket shows them and the tags' legend under it;
- every Area, Line and Count is made by the takeoff's own `buildObject`, so it is named,
  coloured and edged as one drawn there: a parapet keeps its height, a curb its sizes, a pipe its
  size, a named one its name. A wall drawn on an Area's corners tags that Area's side;
- the page is scaled from the imagery as "New takeoff › Satellite picture" is. A step that fails
  takes the new takeoff with it. The ticket's own markup is not changed.

The rule is `src/lib/aerial-to-takeoff.ts`. From the takeoff, Create bid works as for any takeoff.

## Proof

- `src/lib/aerial-measure-dec02.test.ts`: the marks, the feet, the words, the form's numbers,
  joining a corner, the picture's size, every object and its sizes, the length matching within
  0.1% in the takeoff, the side tag, and the screen's parts (who sees the button, the phone
  sheet, no notice). The whole chain passed: lint with no errors, types, 774 test files and
  12,573 tests, the build.
- In a browser on a temporary customer, property and ticket in Kentucky: on a computer an Area,
  a parapet Line with its height, a curb and a pipe (a size of 0 was refused in words) and a Tag
  were drawn and saved; the box line read "1 tag, 1 area, 1 line, 2 counts"; Open as takeoff
  opened a takeoff with "1 area, 1 line and 2 counts came from the ticket.", Section 1 with its
  top side tagged parapet, Parapet 1 at 36 in, Curb 1 at 26 × 26 × 12, Pipe 1 at 4 in, and the
  Ponding tag on the picture. On an iPhone and an iPad (emulated) a Count and a Line were drawn
  by touch through the bottom sheet, with no sideways scroll. The takeoff, the pictures, the
  ticket, the property and the customer were then removed and the ticket counter put back.

- Asked the next day whether what came from the ticket can be changed in the takeoff: in a
  browser on a second temporary ticket, the imported parapet's height was changed from 36 to 42
  in, its end was dragged out (92.4 ft to 113.2 ft) and the imported pipe was deleted; all three
  saved. They are ordinary takeoff objects. The tags and text are part of the picture and are not
  objects there. The temporary rows and files were removed again and the counter put back.

## Tags and text in the takeoff (Dec 3)

He asked why the tags and text could not be edited in the takeoff (they were painted on its
picture) and whether editing a takeoff changes the ticket. Told: the takeoff is a copy, and the
ticket keeps what the technician saved. Given what a tag as an "Other" pin and as a "Deficiency"
pin would each do to a bid, he said "go with deficiency and build the text too".

- **A tag** opens as the takeoff's Deficiency pin: its label the name, its note kept, movable,
  editable and deletable. It is never counted, never on the bid, and is listed on the marked-up
  PDF's Deficiencies page. It is always red there.
- **Text** is a new kind of takeoff object (`src/lib/takeoff/text.ts`, built by a helper and
  reviewed and merged here): a Text tool (key T) places it, a press selects it, a drag moves it,
  a second press retypes it, Delete removes it, and Undo, Duplicate and page turns work. The
  Objects tab lists it under "Text" with "Words on the plan", Smaller and Bigger, and five
  colours. A locked takeoff refuses it. It is never a quantity and never reaches the bid. On a
  phone or an iPad the words are typed in a sheet at the bottom of the screen above the
  keyboard, with 44 px buttons. A ticket's text opens as one, in the ticket's colour and size.
- The takeoff's picture is now the imagery alone: every mark from the ticket is an object.
- **Export marked-up PDF on an aerial takeoff printed none of its marks**, found while proving the
  text: the aerial sheet was drawn with a scale, a move and a turn that stayed on the canvas the
  marks are then drawn on, so every mark landed off the page. The code from before that day did
  the same (checked by exporting the same takeoff from it). A plan sheet (a PDF) never showed it.
  Fixed in both places (`src/components/takeoff/underlay.ts`, `drawMarkup` in
  `src/lib/takeoff/markup-pdf.ts`); proof `src/lib/takeoff/markup-pdf-aerial-dec03.test.ts`.
- The ticket's Aerial line says a text as "1 text" (it said "1 mark").

Proof in a browser on another temporary ticket: the takeoff opened with "1 area, 1 line, 2 counts,
1 tag and 1 text came from the ticket."; the tag was the Deficiency "Ponding" with its note "3 in
deep"; the text "HVAC" was retyped to "HVAC unit 2" in its card and saved; a new text "Ladder here"
was placed with the Text tool on a computer and "Roof hatch" on an iPad (emulated) through the
bottom sheet; the marked-up PDF printed the section, the parapet, the curb, the pipe, the
deficiency and the three texts on the picture, and the deficiency with its note on its own page.
Everything temporary was then removed and the ticket counter put back.

## Saving by itself, and moving a mark (Dec 3)

Owner: "the markup should auto save please instead of having to manually save", then "you cant
move the text once you have it on there can you fix that?".

- The ticket's Aerial saves itself 1.5 seconds after the last change. There is no Save markup
  button. It waits while a Line or an Area is being drawn or a form is open, saves one at a time,
  and says where it stands under the picture: "Saving…", "Saved 3:26 PM", "Saves once this is
  added", or "Not saved: …" with Try again (said loudly once; the next change tries again).
  Leaving the page with a change not saved asks first; closing the box saves it. The rules are
  `src/lib/aerial-autosave.ts`.
- The ticket's timeline gets one "Photo added" line per sitting: a save by the same person within
  30 minutes of their last aerial line adds none (`aerialEventDue`, in `saveTicketAerial`).
- The editor is no longer started over by its own saves (its key was the saved picture's id).
- With the Move tool a Tag, a Text or a Count is dragged to a new spot (a finger gets a wider
  target); a drag anywhere else still moves the picture. One drag is one Undo. The hint under the
  toolbar says so. The hit rule is `markAt` in `src/lib/aerial-markup.ts`.

Proof: `src/lib/aerial-autosave-move-dec03.test.ts`. In a browser on a temporary ticket: on a
computer a text saved itself ("Saving…" then "Saved"), was dragged and saved itself again, with
one picture row and one timeline line; on an iPhone (emulated, real touch events) a Count was
added and dragged by touch and saved itself both times; a text from the ticket was dragged in the
takeoff with the Select tool and stayed there. Everything temporary was removed and the ticket
counter put back by the largest number left (a real ticket, #6079, had been made that day).

## Pinch to zoom, and a property with no aerial (Dec 3)

Owner: "you also need to be able to zoom by pinching on the iphone and ipad. also on the properties
list for a customer if theres no picture the text that fills the box spills over badly".

- Two fingers on the ticket's Aerial picture (and the Roof Care Measure window, which is the same
  picture) zoom it: the picture stretches while the fingers are down and lands on the nearest
  imagery level when they lift, with the ground between the fingers kept under them
  (`src/lib/aerial-pinch.ts`). Two fingers never draw: a Tag, Text, Count or Line tap waits for
  its finger to lift, and an Area press is dropped when a second finger comes.
- A customer's property with no aerial says "No aerial" in its small box, and why is a line of its
  own under the card's row. On a phone the card's details take the whole width and its buttons go
  under them.

Proof: `src/lib/aerial-pinch-dec03.test.ts`. In a browser with real two-finger touch on an iPhone
and an iPad (emulated): spreading went from zoom 20 to 21, pinching back to 20, a pinch with the
Count tool zoomed and placed nothing, and a one-finger tap still placed a count. The customer page
on a computer and a phone showed the box and the line under it. Everything temporary was removed
(the aerial cover the customer page made for the temporary property included).

## The two buttons renamed (Dec 3)

Asked for better names for Count and Tag, he was offered Issue for Tag (a problem seen on the roof,
which opens in a takeoff as a Deficiency) and Penetration for Count (the takeoff's own word), and
said "go with issue and penetration". Every word on the ticket's Aerial follows: the buttons, the
forms ("New issue", "Add penetration"), the lists under the picture, the hint under the Move tool,
the box's line on the ticket ("1 issue, 2 penetrations") and the takeoff's message when it opens.
The marks keep their names in the code and in the saved data (`pin`, `count`), so saved markups
read as before.

## Ticket to takeoff to bid, end to end (Dec 3)

Owner: "so the whole workflow from ticket aerial to takeoff to bid works correctly and everything
is calculated correctly?". Run on a temporary ticket in a browser, the bid not saved: on the
ticket an Area of 6,398 sq ft, a parapet Line of 92 ft at 36 in drawn on the Area's top corners,
a curb 26 × 26 × 12, a 4 in pipe and a drain. The takeoff's Quantities: Section 1 6,398 sq ft
with its top side tagged parapet (92.4 ft), Parapet 1 92.4 ft at 36 in, Curb 1 26 × 26, Pipe 1 at
4 in, Drain 1. Create bid opened the estimator with one section of 6,397.7 sq ft (323.3 ft of
edge), Parapet 1 at 92.4 ft with a 36 in vertical (band 31"-48"), and Curb 1 at A 26, B 26, C 12;
the pipe was placed, and the drain was listed to add by hand because no boot and ring were
picked, as for a drain drawn in the takeoff. Everything temporary was removed.

Not built: the scroll wheel on the ticket's picture (offered, not asked for), and a line on the
opportunity.

## Before the bid (Dec 3)

Owner: "can you make a popup occur if someone tries to make a bid without selecting a roof
system?", then "go with A and include the drains". A bid takes its roof from the takeoff's Setup,
and with none it quietly started on Duro-Last, 40 mil, White, on a wood deck; a takeoff opened
from a ticket's Aerial always starts with an empty Setup. Now Create bid on a takeoff asks first
("Before the bid") when the Setup has not said the roof system, attachment, mil, colour or deck,
or when a drain has no boot and ring. The roof questions are the Setup tab's own
(`RoofMembraneGroup`, `DeckTypeField` in `src/components/takeoff/setup-tab.tsx`, their lists from
`useSetupChoices` in `src/components/takeoff/setup-choices.ts`), so the two always offer the same
choices. Create bid in the popup stays grey until the five roof answers are given, and says which
are missing. The drain picks are optional: they fill only what each drain is missing and become
the Setup's drain defaults; left blank, the drains stay on the bid's add-by-hand list as before.
The answers are saved on the takeoff, so the next Create bid goes straight to the bid. Update bid
(a copy's) never asks. The rules and words: `src/lib/takeoff/bid-ask.ts`; the popup:
`src/components/takeoff/bid-ask-dialog.tsx`.

Proof: `src/lib/takeoff/bid-ask-dec03.test.ts`. In a browser on a temporary ticket: Open as
takeoff, then Create bid opened the popup with Create bid grey and "Pick the roof system,
attachment, membrane mil, colour and deck type first."; with Duro-Tech TPO, Mechanically fastened,
45, White, Steel and a 2" boot and ring picked, the estimator opened with Steel, Duro-Tech TPO,
45 mil, White on the section and "Everything measured has been placed" (the drains priced). The
takeoff kept the answers and both drains their boot and ring, and a second Create bid went to the
estimator without asking. On a phone the popup fits the screen and scrolls. Everything temporary
was removed.
