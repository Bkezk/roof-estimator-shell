# The per diem of an imported old bid, and the calculator's decimals (Dec 3, 2026)

The owner: "on the legacy software the notes on the front page were manually added to the per
diem on the final page our bid software adds the notes and chart to the per diem automatically.
we imported a Montgomery bid and it imported the notes properly and added them to the proper per
diem which is great but i also seemed to add the per diem number from the summary page so
essentially the per diem was doubled. also on the summary page if you click to edit the per diem
the boxes have a ton of decimal points. we need the calculations to be correct but visually we
need to round to two decimal points ideally."

## The doubled per diem

The import read the per diem chart out of the old bid's notes (it joins the per diem by itself,
`src/lib/per-diem-from-chart.ts`) and also the old summary page's per diem rate, where the notes'
total had been typed by hand. On the four old files kept for the tests, each old rate is the
chart's total spread over the job's man-days (Summit: 5 men × 11 days, about 55 man-days), so the
same money counted twice.

He was asked how such a bid should come in and picked "Chart drives it": a bid whose notes hold a
per diem chart comes in with a per diem rate of 0, and the import's message names the old rate
("The old per diem rate of $… a man-day was not brought in: it held the per diem chart in the
notes ($…), and the chart is added to the per diem by itself. If the old rate held more than the
notes, type the rest on the Review's Per-Diem Charge."). A bid with no chart keeps its old rate.
The rule is in `convertBax` (`src/lib/bax/bax-import.ts`); proof
`src/lib/bax/per-diem-import-dec03.test.ts`.

Saved bids are not changed. Two imported bids still carried both that day; he said he would fix
them by hand. The Montgomery bid already had its rate at 0.

## The calculator's decimals

The Review's Per Diem Charge calculator showed Man Days as 95.3700027465820 (the man-days are single
precision, as the old program kept them). Its three boxes now show two decimals; the days, rate
and total behind them keep every digit, and Ok stores the rate as worked out
(`src/components/estimate-review-ledger.tsx`; proof
`src/lib/per-diem-calc-decimals-dec03.test.ts`). Seen in a browser on a temporary copy of a bid,
removed afterwards: Man Days showed two decimals, and a typed total showed its rate to the cent.
