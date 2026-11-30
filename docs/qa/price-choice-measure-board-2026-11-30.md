# The price the page showed, the form's lock, the measure button and the Tech Board drag, Nov 30, 2026

The owner answered the morning's report (`docs/qa/audit-follow-ups-2026-11-30.md`) the same day:

- "go on 16, but for 16 give me an example text of one of those emails please."
- "go on the aerial pictures measure button please."
- "go on issue 5."
- "also for the tech board for mobile, can we have the setup we have now but you drag the
  unassigned ticket to the day and when you drop it on the day the techs pop up and you select
  the tech then. then you can drag it back off if you want or tap it to change like it is now.
  also when a ticket is dragged to a day it should become due on that day. then if its
  unassigned it reclaims it previously assigned due date."

No price of a plan is written here. The amounts below are made up.

## 1. The price the page showed is not today's (the audit's 16)

- **Before:** a public Roof Care request started its plan at today's price for the size they
  typed. When that was not the price the page had shown them, nobody was asked and nobody was
  told.
- **Now:** when the two prices differ the plan does not start by itself. The request box on the
  opportunity says "The page showed them $1,111 a year. Today's price at this property is
  $1,234 a year. Choose which price the plan starts at." with two buttons: "Start at $1,111,
  the price they were shown" and "Start at $1,234, today's price".
- The pick is kept on the plan (`roof_care_plans.page_price`: both prices, the pick, who and
  when) and said beside who signed it up.
- **At the price they were shown** the customer is told nothing more.
- **At today's price** the agreement email has one paragraph after the thank-you. A higher
  price: "The price of your plan is $1,234 for the year, not the $1,111 our page showed when you
  signed up: we worked the price out again for your building when we set the plan up. You have
  not been charged. If you would rather not go ahead at this price, reply to this email and we
  will cancel the plan at no cost." A lower price says "less than the $1,234 our page showed".
- The same price on both sides: nothing is asked, as before.
- Only the request's own plan and size count: a request the office changes to another plan or
  another size in the sign-up window is priced as the window shows it.
- A size correction afterwards prices from the size, as every correction does.

Database: `supabase/migrations/20261130200000_request_price_choice_and_form_lock.sql`.
`roof_care_sign_up_from_request` takes one more argument, `p_price_choice`. It asks the same
question as the screen and signs nothing without the pick, so a press from an old page cannot
start a plan at a price nobody chose. The published code calls it without the new argument and
still works when the two prices are the same.

## 2. The opportunity's own form and the one answer (issue 5)

- **Before:** the "one answer" lock of Nov 26 guarded the request box's buttons only. A second
  person could pick a customer in the opportunity's own form and save while the first was
  making a new customer in the box: the form won and the new customer was left attached to
  nothing.
- **Now:** while one person holds a request (two minutes from their press), another person's
  change of customer or property on that opportunity's form is refused: "Ann is answering this
  request right now. Wait a minute, then reload the page." The holder's own form still saves.

## How 1 and 2 were proven

- **Tests:** `src/lib/request-price-choice-nov30.test.ts` (21 tests) and four more at the foot
  of `src/lib/public-request-fixes-nov26.test.ts`. None can pass on the code before.
- **The live database, one trial run and rolled back,** every line true: no pick is refused and
  no plan is left behind; a pick that is neither word is refused; "today" and "shown" each sign
  at their price and keep the record; a later size correction prices from the size; a request
  changed to another size is not asked; the same price is not asked, with or without a pick;
  the published site's call still works; a second person's form is refused while the first
  holds the request, is taken after the hold, and the holder's own form is taken. The
  fingerprints of both functions on the live database equal the file's. The plan and ticket
  counters were put back.
- **On a screen,** with a temporary request, opportunity and property of our own, removed
  afterwards: Start the plan was pressed once. No plan was signed. The box showed both prices
  and the two buttons, the plain Start button was gone, and both buttons stayed on the screen
  at a phone's width. Neither price button was pressed, so nothing was signed and nobody was
  told anything.

## 3 and 4. The measure button and the Tech Board drag

Being built the same day. Their sections are added here when each is merged and proven.
