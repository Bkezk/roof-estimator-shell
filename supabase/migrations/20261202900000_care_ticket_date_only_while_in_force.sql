-- A plan inspection's ticket can be given a day once its plan is over (owner, Dec 2, 2026:
-- "also check for other dead ends like this and stop workflows in their tracks", then of the
-- audit's number 11: "11. go").
--
-- The morning run ends a plan as Expired and keeps the ticket of an inspection still owed.
-- Giving that ticket a day after the inspection's last day was refused: "This Roof Care plan
-- inspection is due by … press Care Plan on the ticket and push it back." But push back
-- answers "This plan has ended", and its button is not drawn for a plan that is over. The
-- ticket could not be scheduled and could not be pushed.
--
-- The same sentence met an inspection carried from last plan year, which can never be pushed
-- back. Its last day is real (the morning after it the inspection is lost and its ticket comes
-- off the board), so a later day is still refused, in words that say so and say what to do.
--
-- Now the date rule in service_jobs_care_plan_rule looks at the inspection's last day only
-- while its plan is in force and the inspection is not lost:
--   * the plan is ended or expired, or the inspection is lost: any day is taken;
--   * an inspection carried from last plan year, on a day after its last: refused with
--     "This inspection is owed from last plan year and is lost after …. Pick a day on or
--     before it.";
--   * every other inspection of a plan in force: as before, "… push it back".
--
-- Patched in place, as 20261202600000 does: the function's definition is read as it stands on
-- the database and one piece is replaced, so nothing else in it can be changed by this file.
-- Safe to run twice.

do $$
declare
  v_def text;
  -- As 20261119100000_roof_care_audit_fixes.sql left it (the newest file that defines it).
  v_old text := 'select due_by into v_by from public.roof_care_visits where id = new.roof_care_visit_id;';
  v_new text := E'-- Dec 2, 2026: the last day counts only while the plan is in force and the inspection\n'
             || E'    -- is not lost. A plan that is over cannot be pushed back, so its ticket takes any day.\n'
             || E'    select v.due_by into v_by\n'
             || E'      from public.roof_care_visits v\n'
             || E'      join public.roof_care_plans p on p.id = v.plan_id\n'
             || E'     where v.id = new.roof_care_visit_id\n'
             || E'       and p.status = ''active'' and v.lost_on is null;\n'
             || E'    -- One carried from last plan year is never pushed back: said as what it is.\n'
             || E'    if v_by is not null and new.scheduled_date > v_by and exists (\n'
             || E'         select 1 from public.roof_care_visits c\n'
             || E'          where c.id = new.roof_care_visit_id and c.kind = ''carried'') then\n'
             || E'      raise exception ''This inspection is owed from last plan year and is lost after %. Pick a day on or before it.'',\n'
             || E'        to_char(v_by, ''Mon FMDD, YYYY'');\n'
             || E'    end if;';
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'service_jobs_care_plan_rule';
  if v_def is null then
    raise exception 'service_jobs_care_plan_rule was not found';
  end if;
  if position('and p.status = ''active'' and v.lost_on is null;' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'service_jobs_care_plan_rule does not hold the piece this change replaces';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;
