-- A ticket closes by itself when its last invoice is paid (owner, Dec 2, 2026: "i think option 3
-- makes the most sense, if we have the payment and the ticket is done it should take care of
-- itself no?"). The rule and its words are src/lib/ticket-auto-close.ts; the server calls this
-- after every change of an invoice's paid state (src/lib/ticket-auto-close.server.ts).
--
-- One new function, nothing else: no column, no trigger, no change to a function that is live.
-- The site published before this does not call it, and the code that does call it works while
-- it is missing (it closes through set_ticket_stage_from_invoice, as that function has always
-- allowed for a paid invoice, and never reopens). So the migration and the publish can come in
-- either order. Safe to run twice.
--
-- ticket_stage_from_payment(p_job, p_cause) looks at the ticket and its invoices and moves the
-- stage when the rule says so. It answers what it did: 'closed', 'invoiced', or null.
--
--   Invoiced, with at least one invoice that is not void and every one of them Paid
--     -> Closed, and one Timeline row "Closed by itself: ..." marked closed_by_itself.
--   Closed by itself (that row is not older than the ticket's last change of stage), and some
--   invoice that is not void is not Paid (a payment was taken off, another invoice was made)
--     -> Invoiced, and one Timeline row "Back to Invoiced: ...".
--   Anything else (another stage, a ticket a manager closed by hand, a deleted ticket)
--     -> nothing.
--
-- Who may call it: whoever works with invoices (an admin, a manager, a sales / project manager),
-- the same people set_ticket_stage_from_invoice lets through, and the server itself. The move is
-- the site's, made because the invoices say so: the function decides, not the caller, so the
-- rule that only a manager closes a ticket BY HAND (trigger service_jobs_stage_rule) is not
-- loosened for anything else. The stage row on the Timeline and the ticket's History are written
-- by the triggers that write them for every stage change, under the caller's name.
--
-- p_cause only picks the words of the Timeline row: 'payment', 'invoice_gone', 'payment_off',
-- 'invoice_made'. Anything else reads as 'payment' / 'payment_off'.

create or replace function public.ticket_stage_from_payment(
  p_job uuid,
  p_cause text default 'payment'
)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_stage text;
  v_deleted timestamptz;
  v_changed timestamptz;
  v_live integer;
  v_open integer;
  v_name text;
  v_who text;
begin
  if auth.uid() is not null
     and not (public.is_admin() or public.is_manager() or public.is_sales_pm()) then
    raise exception 'Invoices are a manager''s or sales''' using errcode = '42501';
  end if;

  select j.stage, j.deleted_at, j.stage_changed_at
    into v_stage, v_deleted, v_changed
    from public.service_jobs j
   where j.id = p_job
     for update;
  if not found or v_deleted is not null then
    return null;
  end if;

  select count(*), count(*) filter (where i.status <> 'paid')
    into v_live, v_open
    from public.invoices i
   where i.service_job_id = p_job
     and i.status <> 'void';

  select coalesce(nullif(trim(p.full_name), ''), p.email) into v_name
    from public.profiles p where p.id = auth.uid();
  v_who := coalesce(v_name, 'the office');

  -- Invoiced, and every invoice that is not void is paid in full: Closed.
  if v_stage = 'invoiced' and v_live > 0 and v_open = 0 then
    perform set_config('jbk.stage_from_invoice', 'on', true);
    update public.service_jobs
       set stage = 'closed',
           updated_by_name = coalesce(v_name, updated_by_name)
     where id = p_job;
    perform set_config('jbk.stage_from_invoice', '', true);
    insert into public.service_job_events (service_job_id, kind, note, by_user, by_name, at, meta)
    values (
      p_job, 'note',
      case when p_cause = 'invoice_gone'
        then 'Closed by itself: every invoice is paid in full (the unpaid invoice was removed by ' || v_who || ').'
        else 'Closed by itself: every invoice is paid in full (payment recorded by ' || v_who || ').'
      end,
      auth.uid(), v_name, now(),
      jsonb_build_object('closed_by_itself', true)
    );
    return 'closed';
  end if;

  -- Closed by itself, and an invoice is open again: back to Invoiced. A ticket a manager closed
  -- by hand has no such row, or an older one, and is left Closed.
  if v_stage = 'closed' and v_open > 0
     and exists (
       select 1 from public.service_job_events e
        where e.service_job_id = p_job
          and e.kind = 'note'
          and (e.meta ->> 'closed_by_itself') = 'true'
          and (v_changed is null or e.at >= v_changed)
     )
  then
    perform set_config('jbk.stage_from_invoice', 'on', true);
    update public.service_jobs
       set stage = 'invoiced',
           updated_by_name = coalesce(v_name, updated_by_name)
     where id = p_job;
    perform set_config('jbk.stage_from_invoice', '', true);
    insert into public.service_job_events (service_job_id, kind, note, by_user, by_name, at, meta)
    values (
      p_job, 'note',
      case when p_cause = 'invoice_made'
        then 'Back to Invoiced: another invoice was made.'
        else 'Back to Invoiced: a payment was taken off.'
      end,
      auth.uid(), v_name, now(),
      jsonb_build_object('reopened_by_itself', true)
    );
    return 'invoiced';
  end if;

  return null;
end;
$$;

revoke all on function public.ticket_stage_from_payment(uuid, text) from public, anon;
grant execute on function public.ticket_stage_from_payment(uuid, text) to authenticated;

comment on function public.ticket_stage_from_payment(uuid, text) is
  'A ticket closes by itself when every invoice on it that is not void is paid in full, and goes back to Invoiced when a ticket closed that way has an open invoice again (owner, Dec 2, 2026). Answers closed, invoiced or null.';
