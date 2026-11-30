/* Two changes of Nov 30, 2026, from that day's audit (owner: "go on" to all of its findings).

   1. A bid no longer marks a Roof Care request's opportunity Won or Lost (the audit's 14a).
      An opportunity made by a public Roof Care request turns Won when its plan is paid
      (Nov 23). A linked ticket has left it alone since Nov 26 and a started repair since
      20261130400000. A bid went by another door: a bid marked Won closed the opportunity as Won
      while the plan was unsigned or unpaid, and a bid marked Lost closed it as Lost, after which
      the plan's payment no longer won it (roof_care_plan_wins_opportunity skips an opportunity
      that is closed).

        sync_opportunity_from_bid   REPLACED. One step is added: when the bid would make the
                                    opportunity Won or Lost and the opportunity came from a Roof
                                    Care request, nothing is moved and the answer says so:
                                    action 'unchanged', reason 'care', with the opportunity's
                                    id, title and status as the ticket's function answers them,
                                    and 'wanted' (the status the bid asked for). A Submitted bid
                                    still makes an Open or Contacted one Quoted. Every other
                                    line is the function as it stands on the live database.

      Whether it came from a Roof Care request is asked of public_requests here, in the
      function's own words, and not through opportunity_from_care_request: that one answers only
      people with Service access, and a bid is saved by people with Estimate access.

      The site published today reads only action 'updated' from this function, so it runs on as
      it is: such a bid simply moves nothing there.

   2. When the customer was last emailed a corrected roof size and its price (the audit's 3).

        roof_care_plans.size_told_at   NEW column, empty until the "Your roof measurement" email
                                       goes for a plan that waits for its payment. With
                                       pay_link_sent_at it says whether a price changed by a
                                       size correction has reached the customer. A card plan's
                                       email also carries the payment link and stamps
                                       pay_link_sent_at, as before; a check plan's email had no
                                       stamp at all. Written by the site's own server only.

      Nothing published reads it, and nothing is refused for it.

   Applied on the live database by hand (AGENTS.md). Safe to run twice. */

-- ── 1. A bid leaves a Roof Care request's opportunity open ──────────────────────────────────

create or replace function public.sync_opportunity_from_bid(p_bid uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_bid public.bids%rowtype;
  v_opp public.crm_opportunities%rowtype;
  v_to text;
begin
  if not (public.followup_is_system() or public.has_access('estimate')) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select * into v_bid from public.bids b where b.id = p_bid;
  if not found then
    return jsonb_build_object('action', 'none', 'reason', 'no bid');
  end if;
  select * into v_opp from public.crm_opportunities o
   where o.deleted_at is null
     and (o.bid_id = p_bid or o.id = v_bid.opportunity_id)
   order by (o.bid_id is not distinct from p_bid) desc, o.updated_at desc
   limit 1
   for update;
  if not found then
    return jsonb_build_object('action', 'none', 'reason', 'no opportunity');
  end if;
  v_to := public.opportunity_status_from_bid(v_bid.status, v_opp.status);
  if v_to is null then
    return jsonb_build_object('action', 'unchanged', 'opportunity_id', v_opp.id,
                              'status', v_opp.status);
  end if;
  -- Nov 30, 2026: an opportunity from a public Roof Care request turns Won when its plan is
  -- paid, never because a bid was won, and a lost bid does not close it either: the plan may
  -- still be paid. Said in the answer, so the page says why it did not move.
  if v_to in ('won', 'lost') and exists (
       select 1 from public.public_requests q
        where q.opportunity_id = v_opp.id and q.kind = 'care') then
    return jsonb_build_object('action', 'unchanged', 'reason', 'care', 'opportunity_id', v_opp.id,
                              'title', v_opp.title, 'status', v_opp.status, 'wanted', v_to);
  end if;
  update public.crm_opportunities
     set status = v_to,
         updated_by_name = public.event_actor_name(auth.uid())
   where id = v_opp.id;
  return jsonb_build_object('action', 'updated', 'opportunity_id', v_opp.id,
                            'from', v_opp.status, 'to', v_to);
end $function$;

-- ── 2. When the customer was last emailed a corrected size and its price ────────────────────

alter table public.roof_care_plans
  add column if not exists size_told_at timestamptz;

comment on column public.roof_care_plans.size_told_at is
  'When the "Your roof measurement" email last went for this plan while it waited for its payment. Empty when it never did.';
