/* A repair started from a Roof Care request's opportunity does not mark it Won
   (owner, Nov 30, 2026: "go on 6").

   An opportunity made by a public Roof Care request turns Won when its plan is paid (Nov 23).
   "Link an existing ticket" has followed that since Nov 26. "Start a ticket" did not: a repair
   started from such an opportunity (the customer asked for a plan and also wrote about a leak)
   marked it Won while the plan was still unsigned or unpaid, and the request dropped off the
   follow-up lists.

     move_opportunity_from_ticket   REPLACED. One step is added: when the move would be to Won
                                    and the opportunity came from a Roof Care request
                                    (opportunity_from_care_request), nothing is moved and the
                                    answer says so: action 'unchanged', reason 'care'. An
                                    inspection still makes an Open one Contacted, and "No action
                                    needed" still closes it as Lost or No response. Every other
                                    line is the function of 20261113100000.

   The site published today reads only action 'updated' from this function, so it runs on as it
   is: such a repair simply moves nothing there.

   Applied on the live database by hand (AGENTS.md). Safe to run twice. */

create or replace function public.move_opportunity_from_ticket(p_job uuid, p_to text default null::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_job public.service_jobs%rowtype;
  v_opp public.crm_opportunities%rowtype;
  v_to text;
  v_note text;
begin
  -- The people who create tickets and decide what comes of an inspection: an admin, a manager,
  -- or the office with Service access (the rule of service_jobs_insert). Never a technician-only
  -- user, and never a signed-out caller.
  if not (
    public.followup_is_system()
    or (
      public.has_access('service')
      and (public.is_admin() or public.is_manager() or not public.is_technician())
    )
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select * into v_job from public.service_jobs j where j.id = p_job;
  if not found or v_job.deleted_at is not null or v_job.from_opportunity_id is null then
    return jsonb_build_object('action', 'none', 'reason', 'no opportunity');
  end if;
  select * into v_opp from public.crm_opportunities o
   where o.id = v_job.from_opportunity_id
   for update;
  if not found or v_opp.deleted_at is not null then
    return jsonb_build_object('action', 'none', 'reason', 'no opportunity');
  end if;
  if p_to is not null then
    if p_to not in ('lost', 'no_response') then
      raise exception 'An inspection closes its opportunity as Lost or No response only'
        using errcode = '22023';
    end if;
    if v_job.service_type <> 'inspection' or v_job.inspection_outcome is distinct from 'none' then
      raise exception 'Only an inspection marked "No action needed" closes its opportunity this way'
        using errcode = '22023';
    end if;
  end if;
  -- Closed is closed: Won, Lost and No response are never moved from here.
  if v_opp.status in ('won', 'lost', 'no_response') then
    return jsonb_build_object('action', 'unchanged', 'opportunity_id', v_opp.id,
                              'title', v_opp.title, 'status', v_opp.status);
  end if;
  if p_to is not null then
    v_to := p_to;
    v_note := 'from ticket #' || v_job.number || ': no action needed';
  elsif v_job.service_type in ('inspection', 'warranty') then
    -- A visit, not a sale: the customer has been reached.
    v_to := case when v_opp.status = 'open' then 'contacted' else null end;
    v_note := 'from ticket #' || v_job.number;
  else
    v_to := 'won';
    v_note := 'from ticket #' || v_job.number;
  end if;
  if v_to is null or v_to = v_opp.status then
    return jsonb_build_object('action', 'unchanged', 'opportunity_id', v_opp.id,
                              'title', v_opp.title, 'status', v_opp.status);
  end if;
  -- Nov 30, 2026: an opportunity from a public Roof Care request turns Won when its plan is
  -- paid, never because a repair was started from it. Said in the answer, so the page says why.
  if v_to = 'won' and public.opportunity_from_care_request(v_opp.id) then
    return jsonb_build_object('action', 'unchanged', 'reason', 'care', 'opportunity_id', v_opp.id,
                              'title', v_opp.title, 'status', v_opp.status,
                              'ticket', v_job.number);
  end if;
  -- The log trigger reads this for the one update below, and it is cleared straight after.
  perform set_config('app.opportunity_move_note', v_note, true);
  update public.crm_opportunities
     set status = v_to,
         updated_by_name = public.event_actor_name(auth.uid())
   where id = v_opp.id;
  perform set_config('app.opportunity_move_note', '', true);
  return jsonb_build_object('action', 'updated', 'opportunity_id', v_opp.id,
                            'title', v_opp.title, 'from', v_opp.status, 'to', v_to,
                            'ticket', v_job.number,
                            -- for the follow-up reminders (the server's syncFollowup)
                            'account_id', v_opp.account_id, 'assignee_id', v_opp.assignee_id,
                            'expected_close', v_opp.expected_close);
end;
$function$;
