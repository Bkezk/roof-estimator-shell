/* One word, at the owner's word of Nov 30, 2026 (his marked-up Roof Care Plans sheet): the
   drains and scuppers are "cleared" at a plan inspection, not "cleaned". The sheet, the public
   page, the emails, the invoice and the technician's question say it from the site's code
   (src/lib/roof-care-benefits.ts, src/lib/roof-care-cleaning.ts). This is the database's own
   refusal when a plan inspection is finished with that question not answered: it now asks in the
   same word. The gutters' question is unchanged. Nothing else in the function is changed.

     service_jobs_cleaning_rule   REPLACED, one word.

   The columns keep their names (roof_care_visits.drains_cleaned, gutters_cleaned).

   Applied on the live database by hand (AGENTS.md). Safe to run twice. */

create or replace function public.service_jobs_cleaning_rule()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v record;
  v_open text := '';
begin
  if new.roof_care_visit_id is null
     or new.stage not in ('done', 'authorized', 'invoiced', 'closed')
     or coalesce(old.stage, '') in ('done', 'authorized', 'invoiced', 'closed')
  then
    return new;
  end if;
  select vi.kind, vi.drains_cleaned, vi.gutters_cleaned, p.plan into v
    from public.roof_care_visits vi
    join public.roof_care_plans p on p.id = vi.plan_id
   where vi.id = new.roof_care_visit_id;
  if not found then
    raise exception 'This ticket is a Roof Care plan inspection, but its plan could not be read, so what the plan includes here could not be checked. Nothing was changed. Ask an admin.';
  end if;
  if v.kind = 'storm' then
    return new;
  end if;
  if v.plan in ('care', 'guard') and v.drains_cleaned is null then
    v_open := v_open || ' Were the drains and scuppers cleared?';
  end if;
  if v.plan = 'guard' and v.gutters_cleaned is null then
    v_open := v_open || ' Were the gutters cleaned?';
  end if;
  if v_open <> '' then
    raise exception 'Not answered yet:% This is a Roof Care plan inspection. Press Open ticket, answer Yes or No in the Checklist step, then finish the ticket.', v_open;
  end if;
  return new;
end;
$function$;

comment on column public.roof_care_visits.drains_cleaned is
  'Were the drains and scuppers cleared at this inspection: null until it is answered.';
