# Roof Care: terms 9 and 11 reworded, Dec 1, 2026

The owner: "lets update the terms of the plan. for number 9 'either of us' should be replaced
with Either Party. on number 11 figure out a way to add there is no guarantee every problem will
be found and we are not responsible for leaks or consequential damage from leaks from a
condition that we did not discover."

The terms are now version `2026-12-01.1`. Two of the eleven changed. The other nine are word
for word as they were.

## Term 9

- Before: "Either of us can end the plan in writing. ..."
- Now: "Either party can end the plan in writing. ..."

The rest of the term is as it was. It still says a refund is less "any leak call travel we did
not charge": whether to drop those words is still his to say (they take nothing off now that
Roof Guard has no free leak calls).

## Term 11

- Before: "The plan is not a warranty or insurance and does not cover replacing the roof. An
  inspection is a visual check on the day of the visit and cannot find every problem. We are not
  responsible for leaks or for damage from a leak or from a condition we did not find."
- Now: "The plan is not a warranty or insurance and does not cover replacing the roof. An
  inspection is a visual check on the day of the visit, and there is no guarantee that every
  problem will be found. We are not responsible for leaks, or for consequential damage from
  leaks, from a condition that we did not discover."

The words are the session's arrangement of his. He was shown both terms word for word and told:

- The old last sentence said we are not responsible for leaks, with no condition on it. The new
  one, as he asked, speaks of leaks from a condition we did not discover. A leak from a
  condition we did find and reported, and the customer chose not to repair, is no longer named.
  A sentence for that was offered to him and is not in the terms until he says so.
- His attorney should read this version. Nobody here can say how a court in Kentucky or
  Tennessee treats the term.

## Where it shows

Everywhere the terms show reads the one list (`ROOF_CARE_TERMS` in `src/lib/roof-care-plan.ts`):
the public Roof Care page, the office's sign-up window, the agreement email and the receipt.
Nothing else types a term of its own, and a test says so.

The set that was in use, `2026-11-24.2`, is filed word for word in
`src/lib/roof-care-terms-history.ts`, as every earlier set is. No plan was signed under it that
is still on file: the live database held no plan on Dec 1.

The database holds no terms text. It only checks that the version it is handed looks like a
version, which `2026-12-01.1` does. No database change was needed.

## What a change of version does

- The public page sends the version it showed. A page left open across the publish is told the
  terms moved and to reload (`PUBLIC_TERMS_MOVED`), as before.
- A request ticked under the terms before does not start a plan by itself: the office's window
  opens and says to read them the new terms and tick again (`careStartsItself`). No request was
  waiting on Dec 1.

## Proof

- `src/lib/roof-care-terms-dec01.test.ts`: the two new terms word for word, the new version,
  only terms 9 and 11 changed, the old set filed, an old plan's agreement email prints the old
  words and a new plan's the new ones, the pages print the one list. Seven of its nine tests
  fail on the code before.
- `src/lib/roof-care-terms-history-nov23.test.ts` knows the new set's fingerprint, and that the
  set before was filed unchanged (its fingerprint from when it was in use).
- The local public page was opened and its terms read off the screen: eleven terms, term 9 and
  term 11 in the new words, none of the old words left.
