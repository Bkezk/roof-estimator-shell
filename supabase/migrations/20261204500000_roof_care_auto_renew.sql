-- Automatic renewal of a Roof Care plan, part 1 (Dec 4, 2026, owner: "go with option A",
-- "ensure the terms meet the tn and ky requirements"). The customer's agreement, the card
-- Stripe saves for it, turning it off, and the discount's setting. The renewal-day charge and
-- the 30-day notice are part 2 (src/lib/roof-care-auto-renew.ts says what is built).
--
-- Kentucky KRS 365.400 to 365.408 and Tennessee 47-18-133: the terms shown clearly next to the
-- request for consent, the customer's affirmative consent before a card is charged for a
-- renewal, an acknowledgment they can keep with how to cancel, cancelling online when they
-- agreed online, and notice of a material change. What was shown and agreed is kept word for
-- word on the plan, with who agreed, how and when.

alter table public.roof_care_plans
  add column if not exists auto_renew boolean not null default false,
  add column if not exists auto_renew_agreed_at timestamptz,
  add column if not exists auto_renew_agreed_by text,
  add column if not exists auto_renew_agreed_how text,
  add column if not exists auto_renew_words text,
  add column if not exists auto_renew_off_at timestamptz,
  add column if not exists auto_renew_off_by text,
  add column if not exists renewal_token uuid not null default gen_random_uuid(),
  add column if not exists stripe_customer text,
  add column if not exists stripe_payment_method text,
  add column if not exists card_brand text,
  add column if not exists card_last4 text;

create unique index if not exists roof_care_plans_renewal_token_key
  on public.roof_care_plans (renewal_token);

alter table public.roof_care_plans
  drop constraint if exists roof_care_plans_auto_renew_how_check;
alter table public.roof_care_plans
  add constraint roof_care_plans_auto_renew_how_check
  check (auto_renew_agreed_how is null or auto_renew_agreed_how in ('in_person', 'online'));

-- The customer's agreement, kept on the plan. Only a plan paid by card that is not at a quoted
-- price, before it is paid. The server calls it with the service key after checking who asks
-- (roof-care-auto-renew.functions.ts), never a signed-in person directly.
create or replace function public.roof_care_auto_renew_agree(
  p_plan uuid, p_by text, p_how text, p_words text)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  p public.roof_care_plans;
begin
  select * into p from public.roof_care_plans where id = p_plan for update;
  if p.id is null then
    raise exception 'That plan is not on file.';
  end if;
  if p.status <> 'awaiting_payment' or p.paid_on is not null then
    raise exception 'Automatic renewal is agreed before the plan is paid.';
  end if;
  if coalesce(p.pay_method, '') <> 'card' then
    raise exception 'Automatic renewal is for a plan paid by card.';
  end if;
  if p.quoted_price is not null then
    raise exception 'A plan at a quoted price is renewed by the office.';
  end if;
  if btrim(coalesce(p_by, '')) = '' or btrim(coalesce(p_words, '')) = '' then
    raise exception 'The name of the person agreeing and the words they agreed to are needed.';
  end if;
  if p_how not in ('in_person', 'online') then
    raise exception 'Say how automatic renewal was agreed.';
  end if;
  update public.roof_care_plans
     set auto_renew = true,
         auto_renew_agreed_at = now(),
         auto_renew_agreed_by = left(btrim(p_by), 120),
         auto_renew_agreed_how = p_how,
         auto_renew_words = left(p_words, 4000),
         auto_renew_off_at = null,
         auto_renew_off_by = null
   where id = p_plan;
end;
$function$;

-- Turning it off: by the office, or by the customer on the renewal page. Any time before the
-- renewal day; the plan itself goes on to its end. The card Stripe saved is forgotten here.
create or replace function public.roof_care_auto_renew_off(p_plan uuid, p_by text)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_was boolean;
begin
  select auto_renew into v_was from public.roof_care_plans where id = p_plan for update;
  if v_was is null then
    raise exception 'That plan is not on file.';
  end if;
  if not v_was then
    return false;
  end if;
  update public.roof_care_plans
     set auto_renew = false,
         auto_renew_off_at = now(),
         auto_renew_off_by = left(btrim(coalesce(p_by, '')), 120),
         stripe_payment_method = null
   where id = p_plan;
  return true;
end;
$function$;

-- The card Stripe saved at the payment, from Stripe's own message (the webhook).
create or replace function public.roof_care_card_saved(
  p_plan uuid, p_customer text, p_payment_method text, p_brand text, p_last4 text)
returns void
language sql
security definer
set search_path = public
as $function$
  update public.roof_care_plans
     set stripe_customer = coalesce(nullif(p_customer, ''), stripe_customer),
         stripe_payment_method = coalesce(nullif(p_payment_method, ''), stripe_payment_method),
         card_brand = coalesce(nullif(p_brand, ''), card_brand),
         card_last4 = coalesce(nullif(p_last4, ''), card_last4)
   where id = p_plan and auto_renew;
$function$;

revoke all on function public.roof_care_auto_renew_agree(uuid, text, text, text)
  from public, anon, authenticated;
revoke all on function public.roof_care_auto_renew_off(uuid, text)
  from public, anon, authenticated;
revoke all on function public.roof_care_card_saved(uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.roof_care_auto_renew_agree(uuid, text, text, text) to service_role;
grant execute on function public.roof_care_auto_renew_off(uuid, text) to service_role;
grant execute on function public.roof_care_card_saved(uuid, text, text, text, text) to service_role;

-- The discount for automatic renewal is the Setup box auto_renew_discount_pct, a percent of the
-- plan's price before travel, on each year that renews by itself. Its value is set on the live
-- database by hand (Dec 4, 2026), as every Roof Care costing number is: never in this file.
