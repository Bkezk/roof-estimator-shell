# Duro-Tech walls count wall-tab fasteners as Duro-Last, Dec 2, 2026

The owner asked why a Duro-Tech 45 mil bid asked for almost 1,000 more wall fasteners than the
same job as Duro-Last and as Duro-Tech 60 mil. Read only, on the three bids:

- The two-piece metal was not the cause. Its fasteners go by size only (42 per 10 ft for a 5",
  63 for a 6"), and all three bids carried the same typed count.
- The difference was the Parapet Wall-Tabs line. Each wall has its own roof system. On the 45 mil
  bid the walls were Duro-Tech TPO; on the 60 mil bid they were still Duro-Last. Duro-Tech had no
  wall rule of its own when it was added on Sep 22 (it is web-only) and borrowed Duro-Tuff's: a
  row for every 24" of membrane girth, a fastener every 15". On that job's three walls this was
  3,607 against Duro-Last's 2,643.

The owner: "Duro tech should mirror durolast for those fasteners counts". Built that day, with
his word for the change to the estimator's own formulas:

- A Duro-Tech wall counts its wall-tab fasteners by the Duro-Last rule, mechanical and adhered
  (`wallTabsAsDuroLast` in `src/lib/engine/accessories.ts`). A wall of 30" or less has none, and
  the Parapets screen says so for Duro-Tech as it does for Duro-Last.
- Duro-Tuff, Non-DL TPO and EPDM keep the rule they had.
- Saved bids are not changed: a typed fastener count on a bid stays as typed until somebody
  changes it.

Proof: `src/lib/engine/duro-tech-wall-tabs-dec02.test.ts`, 6 tests on the job's three walls,
which fail on the old rule and pass on the new one.

## The wall system warning

The owner, the same evening: "go ahead and build the wall system warning". A wall whose own Roof
System does not fit its roof is said in three places, from one rule and one set of words
(`src/lib/wall-system.ts`):

- at the top of the Parapets screen, naming the walls and their system against the bid's, with
  what each wall prices by its own system and how to change it (Use bid defaults under the
  wall's Membrane Options);
- on the wall itself, beside its membrane summary: "This wall is Duro-Last. The bid is Duro-Tech
  TPO.";
- in the save's "Are you sure?" and the checks chip beside Save (`lib/bid-sanity.ts`, rule
  `wall-system`). Save anyway is remembered for the same walls on the same roof; a change of
  either asks again.

Which differences are said: the old estimating program let a wall run any of its five Duro-Last
systems (Duro-Last, Duro-Bond, Duro-Tuff, Duro-Roof, Duro-Fleece) whatever the roof was, and
seven saved bids that day had Duro-Last walls on a Duro-Bond roof. So a wall is said only when it
and its roof are not both among those five, such as Duro-Last walls on a Duro-Tech TPO roof. A
wall that matches a section's own Roof System is not said; a wall with no system of its own
follows the bid. On the live bids of that day exactly one bid would show it: the Duro-Tech 60 mil.

Proof: `src/lib/wall-system-dec02.test.ts`. In a browser on a temporary copy of that bid's walls
(removed afterwards): the warning at the top named the three walls, the wall's own line showed,
Use bid defaults on one wall took it off the list, and Save asked about the two left.

## Two-piece fasteners: one row

The owner, the same evening: the two-piece compression fasteners on Base & Snap Cover "are coming
up almost double what they should". The footage matched the PlanSwift sheet; the rate was the
old program's, 42 per 10 ft for 3" to 5" (two rows) and 63 for 6" to 8" (three rows), where term
bar, fascia and drip edge count one row, 21. He was asked what the 6" to 8" sizes should be and
said "The single row". Every size now counts 21 per 10 ft (`SNAP_FASTENERS_PER_10FT` in
`src/lib/engine/accessories.ts`, changed at his word). On that job's 5" two-piece, 1,530 ft asks
3,213 instead of 6,426. Saved bids keep the count typed on them. Proof:
`src/lib/engine/two-piece-fasteners-dec02.test.ts`.
