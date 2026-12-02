-- Roof Care: a plan signed at a quoted price (owner, Dec 2, 2026: "also check for other dead
-- ends like this and stop workflows in their tracks", then of the audit's number 10: "10. go").
--
-- A roof over the custom quote size ended at "A roof this size gets a custom quote. Call the
-- office.": the sign-up showed no plans and the database refused, so a plan the office had
-- quoted could not be recorded at all. What the owner was told and approved: "a manager or an
-- admin sees one more box under that line, 'Quoted price for the year'. The rest of the
-- sign-up carries on as usual, and the plan is signed at that price with the manager's name
-- kept beside it."
--
-- Nothing that exists is replaced, and no function's arguments change:
--
--   1. roof_care_plans.quoted_price   one new jsonb column: {price, by, by_name, at}. Null on
--                                     every plan priced from the price list.
--   2. roof_care_sign_up_await_payment
--                                     PATCHED IN PLACE, the way 20261202600000 does: its
--                                     definition is read as it stands on the database and one
--                                     piece is replaced. When the price list says "custom
--                                     quote" and the transaction holds a quoted price
--                                     (jbk.care_quoted_price), the plan's price row is that
--                                     price (list = price, travel 0) instead of the refusal.
--                                     With no quoted price the refusal stands word for word.
--                                     The minor repairs amount, the leak calls and the storm
--                                     inspections come from the settings by plan, as for every
--                                     plan: they are not touched.
--   3. roof_care_sign_up_quoted, roof_care_sign_up_quoted_from_request
--                                     NEW. The only way the quoted price is handed over: a
--                                     manager or an admin (the check the size tick uses), a
--                                     whole positive number of dollars, a roof the price list
--                                     itself calls a custom quote. They hand the price over for
--                                     their one call of the existing sign-up, take it back, and
--                                     keep who quoted it on the plan. The second is for the
--                                     sign-up window opened from a public request: it calls
--                                     roof_care_sign_up_from_request, which ties the request
--                                     and sets its opportunity's amount as it always does.
--
-- Safe to run twice.

alter table public.roof_care_plans
  add column if not exists quoted_price jsonb;

comment on column public.roof_care_plans.quoted_price is
  'Set when the plan was signed at a quoted price and not from the price list (Dec 2, 2026): {price, by, by_name, at}. Written by roof_care_sign_up_quoted only.';

-- ── 2. The one piece of the sign-up ─────────────────────────────────────────────────────────
do $$
declare
  v_def text;
  -- As it stands on the live database (read by the main session on Dec 2, 2026) and in
  -- 20261120842000_roof_care_first_inspection_must_fit.sql, the newest file that defines it.
  v_old text := E'  if coalesce((v_price->>''custom_quote'')::boolean, false) then\n'
             || E'    raise exception ''A roof this size gets a custom quote. Call the office.'';\n'
             || E'  end if;\n'
             || E'  select e into v_row from jsonb_array_elements(v_price->''plans'') e where e->>''plan'' = p_plan;\n';
  v_new text := E'  if coalesce((v_price->>''custom_quote'')::boolean, false) then\n'
             || E'    -- Dec 2, 2026: a custom quote is signed at a manager''s quoted price, which\n'
             || E'    -- roof_care_sign_up_quoted hands over for its one call. With none, the refusal stands.\n'
             || E'    if coalesce(nullif(current_setting(''jbk.care_quoted_price'', true), '''')::numeric, 0) <= 0 then\n'
             || E'      raise exception ''A roof this size gets a custom quote. Call the office.'';\n'
             || E'    end if;\n'
             || E'    v_row := jsonb_build_object(\n'
             || E'      ''plan'', p_plan,\n'
             || E'      ''list'', nullif(current_setting(''jbk.care_quoted_price'', true), '''')::numeric,\n'
             || E'      ''travel'', 0,\n'
             || E'      ''price'', nullif(current_setting(''jbk.care_quoted_price'', true), '''')::numeric);\n'
             || E'  else\n'
             || E'    select e into v_row from jsonb_array_elements(v_price->''plans'') e where e->>''plan'' = p_plan;\n'
             || E'  end if;\n';
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'roof_care_sign_up_await_payment';
  if v_def is null then
    raise exception 'roof_care_sign_up_await_payment was not found';
  end if;
  if position('jbk.care_quoted_price' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'roof_care_sign_up_await_payment does not hold the piece this change replaces';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- ── 3. The quoted price is handed over, and taken back ──────────────────────────────────────

-- Before the sign-up: who may, what a quoted price is, and only for a roof the price list
-- itself calls a custom quote. Then the price is handed over for this transaction.
create or replace function public.roof_care_quoted_hand_over(
  p_sqft numeric, p_hours numeric, p_miles numeric, p_quoted numeric)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_price jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  -- The check the sign-up uses for the tick "The typed size is right".
  if not (public.is_admin() or public.is_manager()) then
    raise exception 'A manager or an admin signs a plan at a quoted price' using errcode = '42501';
  end if;
  if p_quoted is null or p_quoted = 'NaN'::numeric or p_quoted <= 0
     or p_quoted <> round(p_quoted) or p_quoted > 10000000
  then
    raise exception 'Type the quoted price for the year in whole dollars: a number above 0';
  end if;
  v_price := public.roof_care_price(p_sqft, p_hours, p_miles);
  if not coalesce((v_price->>'ready')::boolean, false) then
    raise exception 'The Roof Care plan prices are not set up yet. Ask an admin.';
  end if;
  -- A roof the price list has a price for is signed at that price, never at a typed one.
  if not coalesce((v_price->>'custom_quote')::boolean, false) then
    raise exception 'This roof has a price on the price list, so it is not signed at a quoted price. Show the price again and sign it up at that price.';
  end if;
  perform set_config('jbk.care_quoted_price', p_quoted::text, true);
end;
$function$;

-- After the sign-up: the price is taken back, the plan is checked to hold it, and who quoted
-- it is kept on the plan.
create or replace function public.roof_care_quoted_keep(p_plan uuid, p_quoted numeric)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_name text;
  v_saved numeric;
begin
  perform set_config('jbk.care_quoted_price', '', true);
  select pl.price into v_saved from public.roof_care_plans pl where pl.id = p_plan;
  if v_saved is null or v_saved <> p_quoted then
    raise exception 'The plan was not saved at the quoted price, so nothing was signed. Reload the page and sign it up again.';
  end if;
  select coalesce(nullif(btrim(pr.full_name), ''), nullif(btrim(pr.email), ''), '')
    into v_name from public.profiles pr where pr.id = auth.uid();
  update public.roof_care_plans
     set quoted_price = jsonb_build_object(
           'price', p_quoted,
           'by', auth.uid(),
           'by_name', coalesce(v_name, ''),
           'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
   where id = p_plan;
end;
$function$;

revoke all on function public.roof_care_quoted_hand_over(numeric, numeric, numeric, numeric)
  from public, anon, authenticated;
revoke all on function public.roof_care_quoted_keep(uuid, numeric)
  from public, anon, authenticated;

-- The office's own sign-up window, at a quoted price. The sign-up's arguments, without the
-- price the screen showed (a quoted plan has none of the price list's), and the quoted price.
create or replace function public.roof_care_sign_up_quoted(
  p_site uuid, p_plan text, p_sqft numeric, p_hours numeric, p_miles numeric,
  p_estimated boolean, p_first text, p_days integer, p_agreed_by text, p_notes text,
  p_terms text, p_pay_method text, p_pay_note text, p_size_ok boolean, p_quoted numeric)
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_plan uuid;
begin
  perform public.roof_care_quoted_hand_over(p_sqft, p_hours, p_miles, p_quoted);
  -- The sign-up itself, with every rule of it. A refusal ends the whole call, and the price
  -- that was handed over goes with it.
  v_plan := public.roof_care_sign_up_await_payment(
    p_site, p_plan, p_sqft, p_hours, p_miles, p_estimated, p_first, p_days, p_agreed_by,
    p_notes, p_terms, p_pay_method, p_pay_note, coalesce(p_size_ok, false), null);
  perform public.roof_care_quoted_keep(v_plan, p_quoted);
  return v_plan;
end;
$function$;

-- The sign-up window opened from a public request, at a quoted price: signed and tied to its
-- request in the one step roof_care_sign_up_from_request always was.
create or replace function public.roof_care_sign_up_quoted_from_request(
  p_request uuid, p_site uuid, p_plan text, p_sqft numeric, p_hours numeric, p_miles numeric,
  p_estimated boolean, p_first text, p_days integer, p_agreed_by text, p_notes text,
  p_terms text, p_pay_method text, p_pay_note text, p_size_ok boolean, p_quoted numeric)
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_plan uuid;
begin
  perform public.roof_care_quoted_hand_over(p_sqft, p_hours, p_miles, p_quoted);
  v_plan := public.roof_care_sign_up_from_request(
    p_request, p_site, p_plan, p_sqft, p_hours, p_miles, p_estimated, p_first, p_days,
    p_agreed_by, p_notes, p_terms, p_pay_method, p_pay_note, null, null,
    coalesce(p_size_ok, false));
  perform public.roof_care_quoted_keep(v_plan, p_quoted);
  return v_plan;
end;
$function$;

revoke all on function public.roof_care_sign_up_quoted(
  uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text, text,
  boolean, numeric) from public, anon;
grant execute on function public.roof_care_sign_up_quoted(
  uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text, text,
  boolean, numeric) to authenticated;
revoke all on function public.roof_care_sign_up_quoted_from_request(
  uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text,
  text, boolean, numeric) from public, anon;
grant execute on function public.roof_care_sign_up_quoted_from_request(
  uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text,
  text, boolean, numeric) to authenticated;

notify pgrst, 'reload schema';
