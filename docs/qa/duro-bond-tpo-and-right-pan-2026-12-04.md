# Duro-Bond TPO, and a right-button drag on the takeoff (Dec 4, 2026)

## Duro-Bond TPO

Owner: "Duro tech has another attachment method that mimics durabond where the material is welded
to plates. we need to make another attachment method option called Durabond TPO for duro tech that
calculates the same and uses induction plates rather than poly plates. take a look and tell me
what you think". Asked four things, he said: "1. yes keep duro techs roll layout 2. yes count them
the way durotech counts now. 3. give it its own numbers but prefill it to match durobond to start. 4. durobond". The name is "Duro-Bond TPO", in Duro-Last's spelling.

What it is. A third Attached With choice on a Duro-Tech TPO roof, after Duro-Tech TPO Fasteners,
on Setup and on each section. The section stays Duro-Tech TPO, mechanically attached, with
`duroBondTpo: true` beside it (`src/lib/engine/duro-bond-tpo.ts`); a section takes the bid's
choice unless it says its own, and a flag left after the section moved to another system does
nothing. Changed in the estimator at his word (it is under `src/lib/engine`).

What follows Duro-Bond:

- The spacing is plates per 4×8 board from Duro-Bond's fastener table. Duro-Bond lists 40, 50 and
  60 mil (40 and 50 read the same on the live table); Duro-Tech's 45 reads 50 and its 80 reads 60.
- Accessories count induction plates, not poly plates, and no membrane screws in rows (the Duro-Tech
  row count read "6 per 4×8" as 6 inches). The boards under it are held by the plates: "Section
  Fastened w/ Durobond", layout labor only, no insulation plates.
- The section labor is Duro-Bond's model: membrane with overlap × layout hours ÷ 2,500 × the
  thickness labor × the sheet multiplier, plus plates × minutes per plate by deck.

What stays Duro-Tech's: the membrane's price and roll layout, the thickness labor, the Duro-Tech
labor table for everything else, and walls (a wall is never offered the choice and keeps the
Duro-Tech wall rule).

Its own numbers. The layout hours and the minutes per plate by deck are a labor row of their own,
"Duro-Tech TPO — Duro-Bond TPO" under Estimate Pricing › Labor › Roof deck
(`rdl_combos` Duro-Tech TPO / durobond, `20261204200000_duro_bond_tpo_labor.sql`, run on the live
database on Dec 4), prefilled from Duro-Bond's: 10 h per 2,500 sq ft, and Wood 0.342, Steel,
Retrofit and Purlin 0.462, LWC/Steel 0.858, Concrete and LWC/Concrete 2.185 minutes per plate. A
bid whose pricing was frozen before this row existed says so and falls back to the Duro-Tech rate.

Found and fixed while proving it: switching the bid to Duro-Bond TPO did not re-derive the
spacing (the attachment stays "mechanical"), so a new section showed Duro-Tech's 15 in the plates
box. The Setup choice now snaps the chain whenever Duro-Bond TPO goes on or off, and a new section
reads the bid's choice.

Proof: `src/lib/engine/duro-bond-tpo-dec04.test.ts`, and new cases in
`src/lib/engine/bid-builder.test.ts` (the same section as a Duro-Bond roof counts the same
plates; the membrane quantity and price equal plain Duro-Tech's; a frozen bid falls back with a
warning) and `src/lib/engine/accessories.test.ts`. In a browser on a new bid that was never saved:
Setup offered "Duro-Tech TPO Fasteners, Duro-Bond TPO" and the three TECH-Bond adhesives; a 100 ×
80 ft Wood section showed "Plates per 4×8" with 6 and "Calc'd spacing: 6 per 4x8"; the Underlayment
screen forced "Section Fastened w/ Durobond"; Accessories › Wood said Fasteners 1500, Poly Plates 0,
Induction Plates 1500 (8,000 ÷ 32 × 6); the section said 53.55 man hours, which is 9,000 sq ft of
membrane × 10 ÷ 2,500 × 1.25 for 60 mil, plus 1,500 plates × 0.342 minutes.

## A right-button drag on the takeoff

Owner: "on the takeoff when you use the select tool can you make it to where when you right
click you can drag the picture?". With the Select tool, a right-button drag pans the drawing and
the browser's menu does not open. With a drawing tool, an outline in progress, side roles being
picked or copies being stamped, the right button keeps its own job (Stop, finish, create). The
middle button and Space + drag pan as before. The rule is `selectRightPans` in
`src/lib/takeoff/right-pan.ts`.

Proof: `src/lib/takeoff/right-pan-dec04.test.ts`. In a browser on a temporary takeoff: with Select,
a right drag of 120 × 60 px moved the drawing 120 × 60; with the Area tool the same drag moved
nothing. The temporary takeoff and its file were removed.
