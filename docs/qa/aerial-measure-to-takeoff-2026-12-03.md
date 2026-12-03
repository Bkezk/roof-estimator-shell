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

Not built: the scroll wheel on the ticket's picture (offered, not asked for), and a line on the
opportunity.
