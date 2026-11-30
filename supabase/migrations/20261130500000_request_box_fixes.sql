/* A public Roof Care request becoming a plan: the database's part of four faults the audit of
   Nov 30, 2026 found (owner: "do an in depth audit ... Try to break it then list issues ... and
   their solutions", then go on all of them).

   1.  The sign-up window opened from a request signed through the office's own door and tied
       the request in a second step, so the price the page showed was never compared. It now
       signs through roof_care_sign_up_from_request, as Start the plan does. The window is
       where a manager ticks "The typed size is right" for a roof much smaller than the map
       shows, so that tick has to reach the sign-up.

         roof_care_sign_up_from_request   REPLACED, with one more setting at the end,
           p_size_ok (default false): handed to roof_care_sign_up_await_payment, which is not
           changed and still takes the tick from a manager or an admin only. A plan signed with
           that tick is confirmed by that manager, as it is in the office's own window; every
           other plan from a request is "not checked" until a manager confirms it, as before.

   14d. The opportunity a request made kept the price the public page showed when the plan was
        signed at another price.

         roof_care_sign_up_from_request   (the same replacement) sets the opportunity's amount
           to the plan's price in the step that signs the plan. A fault there never undoes the
           sign-up.

   7.  A plan started from a request and then ended before it was ever paid closed the request
       for good: it kept pointing at the ended plan, and neither the opportunity's own form nor
       an answer could put it on another property. A plan that was paid and later ended is a
       finished sale and stays as it is.

         crm_opportunities_request_follow   REPLACED. The request follows the customer and the
           property on its opportunity again while its plan is ended and was never paid
           (roof_care_plans.paid_on is empty). The refusal of Nov 30 while another person holds
           the request is kept.
         public_request_handle              REPLACED. An answer that names the customer and the
           property the request's own opportunity is on now is taken for such a request, so the
           plan can be started again where the opportunity is. Everything else is as it was.

   The site as it is published today calls roof_care_sign_up_from_request with the settings it
   knows and still works: the new one has a default. Run the whole file in one go: the older
   sixteen-setting function is dropped and the new one made in the same run.

   Applied on the live database by hand (AGENTS.md). Safe to run twice. */

-- ── 1 and 14d. The plan a request picked: a manager's tick, and the opportunity's amount ────

drop function if exists public.roof_care_sign_up_from_request(
  uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text,
  text, numeric, text);

create or replace function public.roof_care_sign_up_from_request(
  p_request uuid, p_site uuid, p_plan text, p_sqft numeric, p_hours numeric, p_miles numeric,
  p_estimated boolean, p_first text, p_days integer, p_agreed_by text, p_notes text,
  p_terms text, p_pay_method text, p_pay_note text default null,
  p_shown_price numeric default null, p_price_choice text default null,
  p_size_ok boolean default false)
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
  -- the map's, the terms. It refuses in its own words and nothing is then kept. The tick "The
  -- typed size is right" comes from the sign-up window only, and only a manager's or an
  -- admin's is taken there.
  v_plan := public.roof_care_sign_up_await_payment(
    p_site, p_plan, p_sqft, p_hours, p_miles, p_estimated, p_first, p_days, p_agreed_by,
    p_notes, p_terms, p_pay_method, p_pay_note, coalesce(p_size_ok, false), p_shown_price);

  select coalesce(nullif(btrim(pr.full_name), ''), nullif(btrim(pr.email), ''), 'Unknown user')
    into v_name from public.profiles pr where pr.id = auth.uid();

  -- Nov 30: a size from the public page is never "checked" by itself. A manager or an admin
  -- confirms it: on the plan, or with the tick at the sign-up, which the sign-up kept with
  -- their name. The map's size, the property's or the one the public page read for that
  -- address, is kept beside it for the plan's words.
  select pl.size_map_sqft into v_map from public.roof_care_plans pl where pl.id = v_plan;
  v_ref := coalesce(v_map,
                    case when q.sqft_source = 'map' and q.sqft >= 500 then q.sqft end);
  update public.roof_care_plans
     set size_map_sqft = v_ref,
         size_unchecked = (size_confirmed_on is null)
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

  -- Nov 30 (the audit's 14d): the request's opportunity says the plan's price. It held the
  -- price the public page showed, and was Won at that number when the plan was signed at
  -- another. A fault here never undoes the sign-up: the amount is then typed by hand.
  if q.opportunity_id is not null then
    begin
      update public.crm_opportunities o
         set est_value = pl.price,
             updated_by_name = coalesce(v_name, o.updated_by_name)
        from public.roof_care_plans pl
       where pl.id = v_plan
         and o.id = q.opportunity_id
         and o.deleted_at is null
         and o.est_value is distinct from pl.price;
    exception when others then
      raise warning 'Roof Care plan %: its opportunity''s amount was not set (%)', v_plan, sqlerrm;
    end;
  end if;
  return v_plan;
end;
$function$;

revoke all on function public.roof_care_sign_up_from_request(
  uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text,
  text, numeric, text, boolean) from public, anon;
grant execute on function public.roof_care_sign_up_from_request(
  uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text,
  text, numeric, text, boolean) to authenticated;

-- ── 7. A plan ended before it was paid: the request follows its opportunity again ───────────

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
    -- Nov 30 (the audit's number 7): also while the request's plan is one that was ended
    -- before it was ever paid. It is a start that was taken back, so the plan can be started
    -- again where the opportunity is now. A plan that was paid keeps its request.
    update public.public_requests
       set status = 'matched', account_id = new.account_id, site_id = new.site_id,
           handled_at = coalesce(handled_at, now()),
           handled_by = coalesce(handled_by, auth.uid()),
           handled_by_name = coalesce(handled_by_name, new.updated_by_name)
     where opportunity_id = new.id and status in ('new', 'matched')
       and (roof_care_plan_id is null
            or exists (select 1 from public.roof_care_plans pl
                        where pl.id = public_requests.roof_care_plan_id
                          and pl.status = 'ended' and pl.paid_on is null))
       and (status = 'new' or account_id is distinct from new.account_id
            or site_id is distinct from new.site_id);
  end if;
  return null;
end;
$function$;

revoke all on function public.crm_opportunities_request_follow() from public, anon, authenticated;

-- ── 7. The office's answer to a request: taken where its opportunity is now ─────────────────

create or replace function public.public_request_handle(
  p_id uuid, p_status text, p_account uuid default null, p_site uuid default null,
  p_opportunity uuid default null, p_plan uuid default null, p_reason text default null)
returns public.public_requests
language plpgsql
security definer
set search_path = public
as $function$
declare
  q public.public_requests;
  v_name text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_account uuid;
  v_open_again boolean;
  v_follows boolean;
begin
  if not public.has_access('customers') then
    raise exception 'Only the office handles the requests from the public pages'
      using errcode = '42501';
  end if;
  select * into q from public.public_requests where id = p_id for update;
  if not found then
    raise exception 'That request was not found' using errcode = 'P0002';
  end if;
  if p_status is null or p_status not in ('matched', 'dismissed', 'new') then
    raise exception 'Say what happened to the request: matched or dismissed' using errcode = '22023';
  end if;
  select coalesce(nullif(btrim(pr.full_name), ''), nullif(btrim(pr.email), ''), 'Unknown user')
    into v_name from public.profiles pr where pr.id = auth.uid();
  if p_status = 'dismissed' then
    if q.status = 'matched' then
      raise exception 'This request is already matched to a customer, so it is not dismissed'
        using errcode = 'P0001';
    end if;
    if v_reason is null or char_length(v_reason) > 500 then
      raise exception 'Type why the request is dismissed, in a few words' using errcode = '22023';
    end if;
    update public.public_requests
       set status = 'dismissed', dismiss_reason = v_reason, handled_at = now(),
           handled_by = auth.uid(), handled_by_name = v_name
     where id = p_id returning * into q;
    return q;
  end if;
  if p_status = 'new' then
    -- Put back on the list: a dismissal taken back. A matched request stays matched.
    if q.status <> 'dismissed' then
      raise exception 'Only a dismissed request is put back on the list' using errcode = 'P0001';
    end if;
    update public.public_requests
       set status = 'new', dismiss_reason = null, handled_at = null, handled_by = null,
           handled_by_name = null
     where id = p_id returning * into q;
    return q;
  end if;
  if q.status = 'dismissed' then
    raise exception 'This request was dismissed. Put it back on the list first.'
      using errcode = 'P0001';
  end if;
  -- Nov 26 (the audit of Nov 25, number 15): one answer. The notice of a request goes to every
  -- admin and manager at once, and a second person's answer used to overwrite the first: two
  -- customers, two plans, two agreements. An answer that names another customer or another
  -- property than the one already on the request is refused. The same answer again is taken,
  -- so a retry after a failure half way still works. A wrong customer is still put right on
  -- the opportunity's own form while the request has no plan; and once somebody took the
  -- customer off the request's opportunity again, the request takes a new answer.
  v_open_again := q.roof_care_plan_id is null and exists (
    select 1 from public.crm_opportunities o
     where o.id = q.opportunity_id and o.deleted_at is null and o.account_id is null);
  -- Nov 30 (the audit's number 7): the plan made from this request was ended before it was
  -- ever paid, and the answer names the customer and the property the request's own
  -- opportunity is on now. The request follows its opportunity, so the plan can be started
  -- again there. A plan that was paid keeps its request where it is.
  v_follows := q.roof_care_plan_id is not null
    and exists (
      select 1 from public.roof_care_plans pl
       where pl.id = q.roof_care_plan_id and pl.status = 'ended' and pl.paid_on is null)
    and exists (
      select 1 from public.crm_opportunities o
       where o.id = q.opportunity_id and o.deleted_at is null
         and o.account_id = coalesce(p_account, q.account_id)
         and o.site_id is not distinct from coalesce(p_site, q.site_id));
  if (q.status = 'matched' or q.roof_care_plan_id is not null)
     and not v_open_again
     and not v_follows
     and ((p_account is not null and q.account_id is not null and p_account <> q.account_id)
          or (p_site is not null and q.site_id is not null and p_site <> q.site_id))
  then
    raise exception 'Someone already said whose this request is. Reload the page to see it.'
      using errcode = 'P0001';
  end if;
  -- Another person took the request in the last two minutes (public_request_claim): they are
  -- making its customer right now.
  if (q.status = 'new' or v_open_again)
     and q.claimed_by is not null and q.claimed_by <> auth.uid()
     and q.claimed_at is not null and q.claimed_at > now() - interval '2 minutes'
  then
    raise exception '% is answering this request right now. Wait a minute, then reload the page.',
      coalesce(nullif(btrim(coalesce(q.claimed_by_name, '')), ''), 'Someone else')
      using errcode = 'P0001';
  end if;
  -- A request whose plan is waiting or in force is not pointed at a different plan.
  if p_plan is not null and q.roof_care_plan_id is not null and q.roof_care_plan_id <> p_plan
     and exists (select 1 from public.roof_care_plans pl
                  where pl.id = q.roof_care_plan_id
                    and pl.status in ('awaiting_payment', 'active'))
  then
    raise exception 'This request already has its plan. Reload the page to see it.'
      using errcode = 'P0001';
  end if;
  v_account := coalesce(p_account, q.account_id);
  if v_account is null then
    raise exception 'Pick the customer this request belongs to' using errcode = '22023';
  end if;
  if p_account is not null and not exists (
       select 1 from public.crm_accounts a where a.id = p_account and a.deleted_at is null)
  then
    raise exception 'That customer was not found, or is deleted' using errcode = 'P0002';
  end if;
  if p_site is not null and not exists (
       select 1 from public.crm_sites s
        where s.id = p_site and s.deleted_at is null
          and s.account_id = v_account)
  then
    raise exception 'That property is not this customer''s' using errcode = '22023';
  end if;
  -- Nov 24: the opportunity and the plan a request is pointed at are this customer's own. An
  -- opportunity of another customer would otherwise be handed to this one further down.
  if p_opportunity is not null and not exists (
       select 1 from public.crm_opportunities o
        where o.id = p_opportunity and o.deleted_at is null
          and (o.account_id is null or o.account_id = v_account))
  then
    raise exception 'That opportunity is another customer''s, or is deleted' using errcode = '22023';
  end if;
  if p_plan is not null and not exists (
       select 1 from public.roof_care_plans pl
        where pl.id = p_plan and pl.account_id = v_account)
  then
    raise exception 'That Roof Care plan is not this customer''s' using errcode = '22023';
  end if;
  update public.public_requests
     set status = 'matched',
         account_id = coalesce(p_account, account_id),
         site_id = coalesce(p_site, site_id),
         opportunity_id = coalesce(p_opportunity, opportunity_id),
         roof_care_plan_id = coalesce(p_plan, roof_care_plan_id),
         handled_at = coalesce(handled_at, now()),
         handled_by = coalesce(handled_by, auth.uid()),
         handled_by_name = coalesce(handled_by_name, v_name)
   where id = p_id returning * into q;
  -- Nov 23: the request's own opportunity gets the customer and the property with it.
  if q.opportunity_id is not null then
    update public.crm_opportunities o
       set account_id = q.account_id,
           site_id = coalesce(q.site_id, o.site_id),
           updated_by_name = v_name
     where o.id = q.opportunity_id
       and o.deleted_at is null
       and (o.account_id is distinct from q.account_id
            or (q.site_id is not null and o.site_id is distinct from q.site_id));
  end if;
  -- Nov 23 (owner: "2 go"): the opportunity is Won when the plan is paid, not when it is
  -- signed. A plan that is already paid when the request is pointed at it is Won now.
  if q.roof_care_plan_id is not null and exists (
       select 1 from public.roof_care_plans p
        where p.id = q.roof_care_plan_id and p.status = 'active')
  then
    perform public.roof_care_plan_wins_opportunity(q.roof_care_plan_id);
  end if;
  return q;
end;
$function$;

revoke all on function public.public_request_handle(uuid, text, uuid, uuid, uuid, uuid, text)
  from public, anon;
grant execute on function public.public_request_handle(uuid, text, uuid, uuid, uuid, uuid, text)
  to authenticated;

notify pgrst, 'reload schema';
