-- Roof Care: "Undo skip" (owner, Dec 2, 2026: "also check for other dead ends like this and
-- stop workflows in their tracks", then of the audit's number 15: "15. go").
--
-- "Skip this inspection" (20261120660000) could not be undone where it was done. The only way
-- back was to restore the inspection's ticket from Deleted. When the inspection had no ticket
-- yet there was none to restore, and the morning run never makes a skipped inspection's
-- ticket: the skip was for good.
--
-- A new function, roof_care_unskip(visit). It undoes each thing roof_care_skip_visit did:
--   * the inspection is no longer marked skipped (skipped_on, skip_reason, skipped_by_name),
--     exactly what restoring its ticket from Deleted clears;
--   * the ticket the skip took off the board comes back, with a line in its Activity;
--   * with no such ticket, the site makes the ticket as its morning run would
--     (roof_care_make_tickets for the plan: at once when the inspection is two weeks away or
--     nearer, otherwise on the morning it is), with a line in the new ticket's Activity.
-- Who undid it and when is kept on the inspection (two new columns), so it is on record even
-- while the inspection has no ticket.
--
-- A manager or an admin, by the check the skip uses. The plan must be in force. An inspection
-- that is lost, done or not skipped is refused.
--
-- Nothing that exists is replaced: two columns are added and one function is new. Safe to run
-- twice.

alter table public.roof_care_visits
  add column if not exists skip_undone_on date,
  add column if not exists skip_undone_by_name text;

comment on column public.roof_care_visits.skip_undone_on is
  'The day a skip of this inspection was last undone (roof_care_unskip, Dec 2, 2026).';
comment on column public.roof_care_visits.skip_undone_by_name is
  'Who last undid a skip of this inspection.';

create or replace function public.roof_care_unskip(p_visit uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_today date := (now() at time zone 'America/New_York')::date;
  v record;
  j record;
  v_name text;
  v_restored boolean := false;
  v_made boolean := false;
begin
  if auth.uid() is null or not (public.is_admin() or public.is_manager()) then
    raise exception 'Only a manager or an admin undoes the skip of a Roof Care plan inspection'
      using errcode = '42501';
  end if;
  select vi.id, vi.plan_id, vi.lost_on, vi.skipped_on, p.status into v
    from public.roof_care_visits vi
    join public.roof_care_plans p on p.id = vi.plan_id
   where vi.id = p_visit
     for update of vi;
  if not found or v.status <> 'active' then
    raise exception 'That inspection was not found, or its plan is not in force';
  end if;
  if v.lost_on is not null then
    raise exception 'This inspection is already lost';
  end if;
  -- A ticket that is on the board for it already (it was put back from Deleted).
  select sj.id, sj.number, sj.stage into j
    from public.service_jobs sj
   where sj.roof_care_visit_id = p_visit and sj.deleted_at is null
   order by sj.created_at
   limit 1;
  if j.id is not null and j.stage in ('done', 'authorized', 'invoiced', 'closed') then
    raise exception 'This inspection is already done (ticket #%)', j.number;
  end if;
  if v.skipped_on is null then
    raise exception 'This inspection is not skipped';
  end if;
  select coalesce(nullif(trim(pr.full_name), ''), pr.email, '') into v_name
    from public.profiles pr where pr.id = auth.uid();
  update public.roof_care_visits
     set skipped_on = null, skip_reason = null, skipped_by_name = null,
         skip_undone_on = v_today, skip_undone_by_name = coalesce(v_name, '')
   where id = p_visit;
  if j.id is null then
    -- The ticket the skip took off the board: deleted the day of the skip.
    select sj.id, sj.number into j
      from public.service_jobs sj
     where sj.roof_care_visit_id = p_visit and sj.deleted_at is not null
       and (sj.deleted_at at time zone 'America/New_York')::date = v.skipped_on
     order by sj.deleted_at desc
     limit 1
       for update;
    if j.id is not null then
      update public.service_jobs
         set deleted_at = null, updated_by_name = coalesce(v_name, '')
       where id = j.id;
      insert into public.service_job_events (service_job_id, kind, note, by_name)
      values (j.id, 'note',
              'Back on the board: the skip of this Roof Care plan inspection was undone.',
              coalesce(v_name, ''));
      v_restored := true;
    else
      -- No ticket to bring back: made as the morning run makes it, when it is time.
      perform public.roof_care_make_tickets(v.plan_id);
      select sj.id, sj.number into j
        from public.service_jobs sj
       where sj.roof_care_visit_id = p_visit and sj.deleted_at is null
       order by sj.created_at
       limit 1;
      if j.id is not null then
        insert into public.service_job_events (service_job_id, kind, note, by_name)
        values (j.id, 'note',
                'Made again: the skip of this Roof Care plan inspection was undone.',
                coalesce(v_name, ''));
        v_made := true;
      end if;
    end if;
  end if;
  return jsonb_build_object(
    'visit_id', p_visit, 'job_id', j.id, 'number', j.number,
    'restored', v_restored, 'made', v_made);
end;
$function$;

revoke all on function public.roof_care_unskip(uuid) from public, anon;
grant execute on function public.roof_care_unskip(uuid) to authenticated;

notify pgrst, 'reload schema';
