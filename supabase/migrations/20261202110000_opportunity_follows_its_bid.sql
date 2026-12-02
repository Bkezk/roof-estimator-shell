/* An opportunity follows the bid it names (Dec 2, 2026; owner, of marking a project's other bids
   Unused: "go on 5 but show the bids that will be marked unused.").

   When a bid is marked Won and the project's other bids are marked Unused, the site ties the
   project's opportunity to the won bid: the opportunity's own pointer (crm_opportunities.bid_id)
   moves to it. Nothing is untied, so a bid that was set aside still says which opportunity it
   came from (bids.opportunity_id).

   That left one door open. sync_opportunity_from_bid finds a bid's opportunity by either side
   of the link, so a set-aside bid that still names the opportunity could move it later: marked
   Lost by hand, it would have turned the Won opportunity Lost.

     sync_opportunity_from_bid   REPLACED. One step is added, straight after the opportunity is
                                 found: when the opportunity's own pointer names ANOTHER bid
                                 that is not deleted, this bid moves nothing and the answer says
                                 so: action 'unchanged', reason 'other bid', with the
                                 opportunity's id and status. A pointer that is empty, names
                                 this bid, or names a deleted bid is as before. Every other line
                                 is the function as 20261130700000 wrote it.

   Before today the two sides of the link were only ever written together, so on the data as it
   stands this step changes one thing: a bid brought back from Recently deleted after another
   bid took over its opportunity no longer moves that opportunity.

   The site published today reads only action 'updated' and reason 'care' from this function, so
   it runs on as it is. The new site does not depend on this file either: it can be run before
   or after publishing.

   BEFORE RUNNING: compare the function on the live database with 20261130700000 (select
   pg_get_functiondef('public.sync_opportunity_from_bid(uuid)'::regprocedure)). This file is
   that one plus the step marked below; if the live one has been changed by hand since, add the
   step to the live text instead of running this.

   Applied on the live database by hand (AGENTS.md). Safe to run twice. No grant is changed. */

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
  -- Dec 2, 2026: the opportunity follows the bid it names. A bid that only names the
  -- opportunity from its own side (a bid set aside as Unused when another was Won) moves
  -- nothing while the opportunity's pointer is on another bid that is still on file.
  if v_opp.bid_id is distinct from p_bid and exists (
       select 1 from public.bids b
        where b.id = v_opp.bid_id and b.deleted_at is null) then
    return jsonb_build_object('action', 'unchanged', 'reason', 'other bid',
                              'opportunity_id', v_opp.id, 'status', v_opp.status);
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
