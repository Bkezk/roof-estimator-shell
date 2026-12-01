# What the three Roof Care plans include, changed

Owner, Nov 30, 2026, with a photo of the Roof Care Plans sheet marked up by hand: "Essentially
anywhere it details what the offer is. The line that's crossed through on roof watch change to
recommended list of repairs, on roof care change gutters and scuppers cleaned to cleared and get
rid of priority scheduling, and on roof guard get rid of next business day leak with no charge on
trips. This will affect profit and revenue so keep that in mind and report the numbers back and
change whatever else necessary to reflect the new plans."

## What each plan says now

- **Roof Watch.** "A recommended list of repairs" in place of "A repair list with a quote for
  each item". Its one line under the name is "We find the problems and give you a recommended
  list of repairs.": it used to promise what things cost to fix.
- **Roof Care.** "Drains and scuppers cleared at both inspections" in place of "cleaned". The
  line "Priority scheduling on leak calls" is gone.
- **Roof Guard.** The line "Next-business-day leak response, with no trip charge on 2 calls a
  year" is gone. Its one line under the name is "Our fullest plan: gutters cleaned, more repairs
  included and a storm inspection.": it used to promise a fast response, which no line backs any
  more. Its gutters are still "cleaned": his sheet marks only the drains' line.

## Where it shows

The lines live in one place, `planIncludes` in `src/lib/roof-care-benefits.ts`. These read it,
so they changed with it and nothing was typed twice:

- the public page `/care` and the office's sign-up window;
- the printed sheet on Setup › QR pages;
- the agreement and receipt emails, and the plan's invoice;
- the plan card on a property.

The inspection says it in the same word: the technician is asked "Were the drains and scuppers
cleared?", and the report and the plan say "Drains and scuppers cleared: Yes". The database's own
refusal, when a plan inspection is finished with that question open, asks in the same word
(`20261130800000_drains_cleared_wording.sql`, one word of `service_jobs_cleaning_rule`; run on
the live database and equal to the file by hash).

## The free leak calls

The number of leak calls with no trip charge is a box on the Roof Care Setup page ("Roof Guard:
leak calls per year"). It was 2 and is 0 since this change, set on the live database at his
word. That one number does all of it:

- a new Roof Guard plan is given no free trips, so no repair invoice takes its travel off;
- the price no longer counts those two drives. Inside the standard drive the price of every plan
  is as it was. For a building farther away Roof Guard's price is lower by the extra drive of
  two trips;
- the cost and profit shown on the Setup page follow.

Nothing was removed from the site for it: with the box above 0 again the plan says "No trip
charge on N leak calls a year", in those plain words, and the trips are counted as before.

There was no plan on file, so no customer's plan changed.

## The numbers

Reported to him in the session and kept in `office_reference_notes`, key
`roof-care-plans-reworded-2026-11-30`. No price, cost or profit is written here.

## Left as it is, and said to him

- **The terms** (version `2026-11-24.2`) still say a refund is less "any leak call travel we did
  not charge". With no free trips that takes nothing off. Dropping the words is a new version of
  the terms, which his attorney is reading: his call.
- **Roof Guard's gutters** are still "cleaned".
- **The sheet he had printed** before today says the old lines: the sheet on Setup › QR pages
  prints the new ones.

## Proven

- `src/lib/roof-care-plans-reworded-nov30.test.ts`: thirteen tests, twelve of which fail on the
  code before.
- The older tests that pinned the old words say the new ones, each with a dated note.
- The whole chain is green.
- On the live database: the public quote, the price and the sign-up each read the leak calls
  from the setup, which is 0. Prices were worked out before and after in a trial that was rolled
  back: the same inside the standard drive, Roof Guard lower by two trips' extra drive beyond it.
- In a browser, on the code as it is: the public page and the printed sheet show the new lines
  and none of the old words.

## Dec 1: the words under four additional services

The back of the printed sheet lists the additional services with one line under each. He gave
his own words for four of them:

- **Re-roofs & new roofs:** "A quote for a new roof or a replacement."
- **Roof inspections:** "A full look at the roof, with a photo report and a list of
  recommendations."
- **Roof Care plans:** "Two inspections a year with preventative maintenance built in. See the
  other side." Shortened the same day so it prints on two lines (he picked it of three).
- **Gutters & downspouts:** "Cleaned, repaired or replaced, so water drains from the roof as
  designed."

The other four lines and the eight names are as they were. The lines are only on the printed
sheet: the public Request service form lists the names with no line. Test:
`src/lib/leave-behind-service-words-dec01.test.ts`, whose four "says" tests fail on the code
before.
