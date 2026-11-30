/* Two changes of Nov 30, 2026, both at the owner's word that day.

   1. "go on 16". A plan started from a public Roof Care request was saved at today's price for
      the property, and nobody was told when that was not the price the page had shown the
      customer (the price list changed in between, or the drive to the property on file is not
      the drive the page worked out). Now the plan does not start by itself when the two differ:
      the office is shown both and picks one.

        roof_care_sign_up_from_request   REPLACED, with one more setting, p_price_choice:
          'shown'   the plan is saved at the price the page showed;
          'today'   the plan is saved at today's price, and its agreement says so;
          empty     when the two prices differ, nothing is signed and the refusal says both.
        The price the page showed is the request's own (public_requests.shown_price), never
        one the caller sends, and it counts only for the plan and the size the request names.

        roof_care_plans.page_price       NEW column. Kept only when the two differed: the price
          the page showed, today's price, which one was picked, who picked it and when.

      A plan saved at the price shown keeps its travel part and takes the difference on its
      list part (price = list_price + travel_price still holds), so a later correction of the
      roof size, which adds only the part that comes from the size, carries it along.

   2. "go on issue 5". Whose a request is can be said in two places: the request's own box,
      and the Customer field on the opportunity's form. Only the box asked the "one answer"
      lock of Nov 26 (public_request_claim). Picking a customer on the form while another
      person was answering the request in the box won, and the other person's new customer was
      left with no request.

        crm_opportunities_request_follow   REPLACED, with one refusal added: a customer or a
          property is not put on the opportunity while another person holds its request (the
          same two minutes, the same words).

   Applied on the live database by hand (AGENTS.md). Safe to run twice. */

alter table public.roof_care_plans
  add column if not exists page_price jsonb;

comment on column public.roof_care_plans.page_price is
  'Only for a plan started from a public request whose price was not the one the page showed: shown, today, choice (''shown'' or ''today''), by_name, at.';

-- ── 1. The plan a request picked, at the price the office chose ─────────────────────────────

drop function if exists public.roof_care_sign_up_from_request(
  uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text,
  text, numeric);

create or replace function public.roof_care_sign_up_from_request(
  p_request uuid, p_site uuid, p_plan text, p_sqft numeric, p_hours numeric, p_miles numeric,
  p_estimated boolean, p_first text, p_days integer, p_agreed_by text, p_notes text,
  p_terms text, p_pay_method text, p_pay_note text default null,
  p_shown_price numeric default null, p_price_choice text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
declare
  q public.public_requests;
  v_plan uuid;
  v_site_account uuid;
  v_map numeric;
  v_ref numeric;
  v_name text;
  v_shown numeric;
  v_today numeric;
  v_price jsonb;
  v_differs boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not public.has_access('customers') then
    raise exception 'Only the office handles the requests from the public pages'
      using errcode = '42501';
  end if;
  -- The request is held until the plan is signed and tied: a second press, by anyone, waits
  -- here and then finds the plan.
  select * into q from public.public_requests where id = p_request for update;
  if not found then
    raise exception 'That request was not found' using errcode = 'P0002';
  end if;
  if q.kind <> 'care' then
    raise exception 'This request did not pick a plan.' using errcode = 'P0001';
  end if;
  if q.status = 'dismissed' then
    raise exception 'This request was dismissed, so no plan is started from it.'
      using errcode = 'P0001';
  end if;
  if q.roof_care_plan_id is not null and exists (
       select 1 from public.roof_care_plans pl
        where pl.id = q.roof_care_plan_id and pl.status in ('awaiting_payment', 'active'))
  then
    raise exception 'This request already has its plan. Reload the page to see it.'
      using errcode = 'P0001';
  end if;
  if q.status <> 'matched' or q.account_id is null then
    raise exception 'Say whose this request is first. The plan is started after that.'
      using errcode = 'P0001';
  end if;
  select s.account_id into v_site_account
    from public.crm_sites s where s.id = p_site and s.deleted_at is null;
  if q.site_id is distinct from p_site or v_site_account is distinct from q.account_id then
    raise exception 'This request is not on this property. Reload the page to see whose it is.'
      using errcode = 'P0001';
  end if;

  -- Nov 30 (the audit's number 16): the price the page showed them against today's price for
  -- this property. It counts only for the plan and the size the request itself names. When
  -- the two differ, the office picks one, and nothing is signed until it has.
  if q.shown_price > 0 and q.plan = p_plan and q.sqft is not null
     and round(q.sqft) = round(p_sqft)
  then
    v_shown := round(q.shown_price);
    v_price := public.roof_care_price(p_sqft, p_hours, p_miles);
    if coalesce((v_price->>'ready')::boolean, false)
       and not coalesce((v_price->>'custom_quote')::boolean, false)
    then
      select round((e->>'price')::numeric) into v_today
        from jsonb_array_elements(v_price->'plans') e where e->>'plan' = p_plan;
    end if;
    if v_today is not null and v_today <> v_shown then
      if p_price_choice is null or p_price_choice not in ('shown', 'today') then
        raise exception 'The page showed them $% a year, and today''s price at this property is $% a year. Choose which price the plan starts at.',
          trim(to_char(v_shown, '999,999,990')), trim(to_char(v_today, '999,999,990'))
          using errcode = 'P0001';
      end if;
      v_differs := true;
    end if;
  end if;

  -- The sign-up itself, unchanged: the price, one plan to a property, a size much smaller than
  -- the map's, the terms. It refuses in its own words and nothing is then kept.
  v_plan := public.roof_care_sign_up_await_payment(
    p_site, p_plan, p_sqft, p_hours, p_miles, p_estimated, p_first, p_days, p_agreed_by,
    p_notes, p_terms, p_pay_method, p_pay_note, false, p_shown_price);

  select coalesce(nullif(btrim(pr.full_name), ''), nullif(btrim(pr.email), ''), 'Unknown user')
    into v_name from public.profiles pr where pr.id = auth.uid();

  -- Nov 30: a size from the public page is never "checked" by itself. A manager or an admin
  -- confirms it. The map's size, the property's or the one the public page read for that
  -- address, is kept beside it for the plan's words.
  select pl.size_map_sqft into v_map from public.roof_care_plans pl where pl.id = v_plan;
  v_ref := coalesce(v_map,
                    case when q.sqft_source = 'map' and q.sqft >= 500 then q.sqft end);
  update public.roof_care_plans
     set size_map_sqft = v_ref,
         size_unchecked = true
   where id = v_plan;

  -- The price that was picked, kept on the plan. At the price shown the plan's price is set
  -- to it: the travel part stays, the list part takes the difference.
  if v_differs then
    update public.roof_care_plans
       set price = case when p_price_choice = 'shown' then v_shown else price end,
           list_price = case when p_price_choice = 'shown' then v_shown - travel_price
                             else list_price end,
           page_price = jsonb_build_object(
             'shown', v_shown,
             'today', v_today,
             'choice', p_price_choice,
             'by_name', coalesce(v_name, ''),
             'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
     where id = v_plan;
  end if;

  update public.public_requests
     set roof_care_plan_id = v_plan,
         handled_at = coalesce(handled_at, now()),
         handled_by = coalesce(handled_by, auth.uid()),
         handled_by_name = coalesce(handled_by_name, v_name)
   where id = p_request;
  return v_plan;
end;
$function$;

revoke all on function public.roof_care_sign_up_from_request(
  uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text,
  text, numeric, text) from public, anon;
grant execute on function public.roof_care_sign_up_from_request(
  uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text,
  text, numeric, text) to authenticated;

-- ── 2. The opportunity's own form asks the "one answer" lock too ────────────────────────────

create or replace function public.crm_opportunities_request_follow()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_held text;
begin
  if new.deleted_at is not null and old.deleted_at is null then
    -- Deleted before anyone said whose it is: the request is not left waiting.
    update public.public_requests
       set status = 'dismissed', dismiss_reason = 'Its opportunity was deleted',
           handled_at = now(), handled_by = auth.uid(), handled_by_name = new.updated_by_name
     where opportunity_id = new.id and status = 'new';
  elsif new.deleted_at is null and old.deleted_at is not null then
    update public.public_requests
       set status = 'new', dismiss_reason = null, handled_at = null, handled_by = null,
           handled_by_name = null
     where opportunity_id = new.id and status = 'dismissed'
       and dismiss_reason = 'Its opportunity was deleted';
  end if;
  -- The customer or the property on the opportunity is the request's, until a plan is signed.
  if new.deleted_at is null and new.account_id is not null
     and (old.account_id is distinct from new.account_id
          or old.site_id is distinct from new.site_id
          or old.deleted_at is not null)
  then
    -- Nov 30 (owner: "go on issue 5"): another person took this opportunity's request in the
    -- last two minutes (public_request_claim) and is making its customer right now. The form
    -- is refused as the request's own box is, so their customer is not left with no request.
    select coalesce(nullif(btrim(coalesce(q.claimed_by_name, '')), ''), 'Someone else')
      into v_held
      from public.public_requests q
     where q.opportunity_id = new.id and q.status = 'new'
       and q.claimed_by is not null and q.claimed_by <> auth.uid()
       and q.claimed_at is not null and q.claimed_at > now() - interval '2 minutes'
     limit 1;
    if v_held is not null then
      raise exception '% is answering this request right now. Wait a minute, then reload the page.',
        v_held using errcode = 'P0001';
    end if;
    update public.public_requests
       set status = 'matched', account_id = new.account_id, site_id = new.site_id,
           handled_at = coalesce(handled_at, now()),
           handled_by = coalesce(handled_by, auth.uid()),
           handled_by_name = coalesce(handled_by_name, new.updated_by_name)
     where opportunity_id = new.id and status in ('new', 'matched')
       and roof_care_plan_id is null
       and (status = 'new' or account_id is distinct from new.account_id
            or site_id is distinct from new.site_id);
  end if;
  return null;
end;
$function$;

revoke all on function public.crm_opportunities_request_follow() from public, anon, authenticated;

notify pgrst, 'reload schema';
