-- When a ticket was last worked on (Dec 4, 2026, owner: "go on 1": "In progress without a new
-- tab"). A ticket past its date that somebody worked on in the last three working days is "in
-- progress": its past-due reminders wait and Work Overview shows it at the bottom of Overdue in
-- amber (src/lib/ticket-in-progress.ts). Field work only: a time line (when the work was done), a
-- clock running on it, a picture (not the office's aerial), the clock's own field events and the
-- signature. Office notes, date moves, edits, stage changes and contact-log lines are not work.
--
-- One row per ticket asked about that has any work: its latest. Security definer, with
-- crm_untouched's visibility guard per ticket, so a technician learns only of their own tickets.
create or replace function public.ticket_last_work(p_ids uuid[])
returns table (service_job_id uuid, at timestamptz, kind text, hours numeric)
language sql stable security definer set search_path = public as $$
  with who as (
    select auth.role() = 'service_role' as svc,
           public.has_access('customers') as cust,
           public.has_access('service') as serv,
           public.is_technician() as tech,
           public.is_admin() as adm
  ),
  jobs as (
    select j.id
      from public.service_jobs j cross join who
     where j.id = any (p_ids)
       and j.deleted_at is null
       and (who.svc or who.cust
            or (who.serv and (not who.tech or who.adm or j.technician_id = auth.uid())))
  ),
  work as (
    select e.service_job_id, e.kind as what,
           coalesce(e.ended_at, e.started_at,
                    (e.on_date + time '12:00') at time zone 'America/New_York') as at,
           e.hours
      from public.service_time_entries e join jobs on jobs.id = e.service_job_id
    union all
    select c.service_job_id, 'clock', now(), null
      from public.service_tech_clock c join jobs on jobs.id = c.service_job_id
    union all
    select p.service_job_id, 'photo', p.created_at, null
      from public.service_job_photos p join jobs on jobs.id = p.service_job_id
     where p.role <> 'aerial' and p.role <> 'signature'
    union all
    select v.service_job_id, v.kind, v.at, null
      from public.service_job_events v join jobs on jobs.id = v.service_job_id
     where v.kind in ('field', 'signature')
  )
  select distinct on (w.service_job_id) w.service_job_id, w.at, w.what, w.hours
    from work w
   order by w.service_job_id, w.at desc;
$$;
revoke all on function public.ticket_last_work(uuid[]) from public, anon;
grant execute on function public.ticket_last_work(uuid[]) to authenticated, service_role;
