# Automatic renewal of a Roof Care plan, part 1 (Dec 4, 2026)

The owner: "go with option A" (the customer's card is saved at the payment and charged on the
renewal day; the site keeps the price, the owed inspection credit and the size corrections), and
"ensure the terms meet the tn and ky requirements".

## What the two states ask

Read from their own text that day: Kentucky KRS 365.400 to 365.408 (2023 SB 30, Chapter 81, in
force January 1, 2024) and Tennessee 47-18-133. Both cover a "consumer": "an individual who
acquires goods or services for personal, family, or household purposes". A business buying for
its building is outside them, but every plan is treated the same way.

| What is asked                                                                                                                                                                                                                                                                                      | Where it is met                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| The offer's terms shown clearly and conspicuously, next to the request for consent: it continues until cancelled, the cancellation policy, the recurring charge, that it may change and to what when known, the length of the term, any minimum purchase (KY 365.400(2), 365.402(1)(a); TN (a)(1)) | The box beside the tick, set off in amber, in the sign-up window and on the payment page (`autoRenewOffer`); term 12              |
| The customer's affirmative consent before the card is charged for it, a discounted price included (KY 365.402(1)(b); TN (a)(2))                                                                                                                                                                    | Its own tick, never ticked for them; who, how, when and the words shown are kept on the plan                                      |
| An acknowledgment they can keep, with the terms, the cancellation policy and how to cancel (KY 365.402(1)(c), (2); TN (a)(3), (b))                                                                                                                                                                 | The agreement and the receipt emails' "Automatic renewal" part                                                                    |
| A cost-effective, timely, easy way to cancel; online when they agreed online (KY 365.402(2), (3); TN (b), (c))                                                                                                                                                                                     | The renewal page `/renewal/<token>` linked from the emails, a reply to any email, a phone call; the office's Turn off on the plan |
| Notice of a material change (KY 365.402(4); TN (d)); in Tennessee, clear notice of when the charge will be when it is more than 60 days after the consent (TN (a)(2)(B))                                                                                                                           | The 30-day email before each renewal, which says the date and the amount: part 2                                                  |

Tennessee also refunds, on request within 7 days, a charge made without consent; Kentucky's
first violation is a prorated refund. None of this is legal advice: the owner's attorney reads
the terms, version `2026-12-04.1`.

## Built

- **Terms `2026-12-04.1`.** Term 10 says a plan renews by the customer or, with automatic
  renewal, by itself. Term 12 is automatic renewal. `2026-12-01.2` is kept in
  `src/lib/roof-care-terms-history.ts`.
- **The tick.** In the office's sign-up window and on a ticket, for Card at a price-list price,
  not from a public request: its terms in an amber box beside it, with this plan's own amounts.
  On the customer's payment page `/pay/<token>`, the same box and tick before Pay by card, for a
  customer who signed up online or by phone. The server works the words out again from the
  saved plan and keeps them (`roof_care_auto_renew_agree`; `roof_care_plans.auto_renew_words`,
  `auto_renew_agreed_by`, `auto_renew_agreed_how` in person or online, `auto_renew_agreed_at`).
- **The saved card.** Stripe's page makes a customer and saves the card (`customer_creation`,
  `setup_future_usage=off_session`) and says why beside its Pay button. The webhook keeps the
  customer, the card and its brand and last four digits (`roof_care_card_saved`). A page Stripe
  refuses to make with the card saved is made without it.
- **The discount.** The Setup box "Automatic renewal discount, % of the price before travel",
  set on the live database by hand to the percent the owner named earlier (the number is kept
  out of this repository, as Roof Care costing numbers are). It comes off each year that renews by itself, not the first year: the
  first year's price is on its invoice before a customer online can tick the box, and changing
  it then would break the invoice and payment checks. The box beside the tick shows it in
  dollars at today's price.
- **Turning it off.** The office's "Turn off automatic renewal" on the plan, a second press to
  be sure, and the customer's renewal page, a second press too. Either way the saved card is
  forgotten and the customer is emailed a confirmation.
- **The plan card.** "Automatic renewal: on, Visa ending 4242" under Plan details, or "turned
  off".

## Part 2, still to build

The 30-day email before each renewal, the renewal-day charge of the saved card, a charge that
fails (an email with the payment link and a notice to the office), the office's notices. A plan
agreed today first renews a year from now; its 30-day email is due eleven months from now.

## Asked of the owner

The restricted Stripe key needs three more permissions: Customers: Write, PaymentMethods: Read,
PaymentIntents: Write (`docs/keys-and-secrets.md`).
