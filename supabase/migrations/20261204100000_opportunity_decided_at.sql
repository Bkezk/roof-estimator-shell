-- The day an opportunity was decided (owner, Dec 4, 2026: "we need to keep track of stats of
-- average ticket, opps, and bids open to close times", then "go on ... 7"). An opportunity kept
-- no day of its own for Won or Lost: only its status, and the audit history. `decided_at` is set
-- by the database whenever the status becomes won, lost or no response (the three closed
-- statuses), and emptied when it is opened again,
-- so the Owner page's Timing tab can count made-to-decided for every opportunity from now on.
-- Read through a loose cast: the generated types are not edited.

alter table public.crm_opportunities add column if not exists decided_at timestamptz;

create or replace function public.crm_opportunities_decided_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status in ('won', 'lost', 'no_response') then
    if tg_op = 'INSERT' or old.status is distinct from new.status or old.decided_at is null then
      new.decided_at := coalesce(case when tg_op = 'UPDATE' and old.status = new.status then old.decided_at end, now());
    end if;
  else
    new.decided_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists crm_opportunities_decided_at on public.crm_opportunities;
create trigger crm_opportunities_decided_at
  before insert or update of status on public.crm_opportunities
  for each row execute function public.crm_opportunities_decided_at();

-- The ones decided before today: the last time the audit history saw the status become what it
-- is now, else the row's last change.
update public.crm_opportunities o
   set decided_at = coalesce(
         (select max(a.at) from public.audit_log a
           where a.entity = 'opportunity' and a.entity_id = o.id
             and a.changes -> 'status' ->> 'to' = o.status),
         o.updated_at)
 where o.status in ('won', 'lost', 'no_response') and o.decided_at is null;
