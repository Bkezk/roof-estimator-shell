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
