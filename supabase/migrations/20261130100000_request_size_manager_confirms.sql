/* A size from the public page is always confirmed by a manager (owner, Nov 30, 2026, of the
   audit's number 18: "20% on a 60,000 sq foot roof is a lot more than 20% on a 10,000 sq foot
   roof so manager should confirm either way unless they are signed up on a ticket").

   Since Nov 26 a plan started from a public Roof Care request counted its size as "checked"
   when a map size was known and the size was within 20% of it (20261125300000). 20% of a big
   roof is a lot of money, so that is gone: a plan started from a public request is always
   "not checked". A manager or an admin confirms the size, or corrects it, before a payment is
   asked (No payment before the roof size is confirmed, Nov 24). The map's own size is still
   kept on the plan (size_map_sqft), so the plan says it beside the size they typed.

   A plan signed on a ticket is not touched by this: the technician is on the roof and can
   measure it, and the card page opens there as before.

     roof_care_sign_up_from_request   REPLACED. One change: size_unchecked is always true.
                                      Same settings, same grants.

   Applied on the live database by hand (AGENTS.md). Safe to run twice. */

create or replace function public.roof_care_sign_up_from_request(
  p_request uuid, p_site uuid, p_plan text, p_sqft numeric, p_hours numeric, p_miles numeric,
  p_estimated boolean, p_first text, p_days integer, p_agreed_by text, p_notes text,
  p_terms text, p_pay_method text, p_pay_note text default null,
  p_shown_price numeric default null)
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

  -- The sign-up itself, unchanged: the price, one plan to a property, a size much smaller than
  -- the map's, the terms. It refuses in its own words and nothing is then kept.
  v_plan := public.roof_care_sign_up_await_payment(
    p_site, p_plan, p_sqft, p_hours, p_miles, p_estimated, p_first, p_days, p_agreed_by,
    p_notes, p_terms, p_pay_method, p_pay_note, false, p_shown_price);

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

  select coalesce(nullif(btrim(pr.full_name), ''), nullif(btrim(pr.email), ''), 'Unknown user')
    into v_name from public.profiles pr where pr.id = auth.uid();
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
  text, numeric) from public, anon;
grant execute on function public.roof_care_sign_up_from_request(
  uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text,
  text, numeric) to authenticated;

notify pgrst, 'reload schema';
