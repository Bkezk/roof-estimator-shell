-- The same day inspection at payment (owner, Dec 2, 2026: "go with you same day ticket
-- suggested fix").
--
-- Since Dec 1 the sign-up offers "As soon as your payment is received" only to a technician
-- with a free day, before noon. The inspection itself is dated when the payment is recorded,
-- and that can be another day or late in the afternoon (a check the office records later, a
-- card link the customer pays in the evening). Until now such a plan still got a first
-- inspection dated that very day: on a later day with nobody on it, or on the signing day
-- given to the technician at any hour.
--
-- Now the same day inspection stands only when the payment is recorded on the day the plan was
-- signed and the office's clock is not past noon (through 12:00 PM, the sign-up's own edge).
-- Otherwise the first inspection is due within two weeks of the payment: its ticket is made at
-- once with no day and nobody on it, and waits to be scheduled.
--
-- Two functions, each patched in place: its definition is read as it stands on the database
-- and one piece is replaced, so nothing else in it can be changed by this file.
--   roof_care_start         the first inspection's days, for first_visit = 'now'.
--   roof_care_make_tickets  the ticket goes to the person who signed the plan up only for an
--                           inspection of one day (the same day one).
-- Safe to run twice: each piece is replaced only when the old piece is still there.

do $$
declare
  v_def text;
  v_old text := E'  if v_p.first_visit = ''now'' then\n    v_from := v_today; v_by := v_today;\n';
  v_new text := E'  if v_p.first_visit = ''now'' then\n'
             || E'    -- Dec 2, 2026: the same day only when paid the day it was signed and not past noon.\n'
             || E'    -- Otherwise within two weeks of the payment, and its ticket waits to be scheduled.\n'
             || E'    v_from := v_today;\n'
             || E'    if v_today = v_p.signed_on\n'
             || E'       and (now() at time zone ''America/New_York'')::time < time ''12:01'' then\n'
             || E'      v_by := v_today;\n'
             || E'    else\n'
             || E'      v_by := v_today + 13;\n'
             || E'    end if;\n';
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'roof_care_start';
  if v_def is null then
    raise exception 'roof_care_start was not found';
  end if;
  if position('v_by := v_today + 13;' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'roof_care_start does not hold the piece this change replaces';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;

do $$
declare
  v_def text;
  v_old text := 'if r.kind = ''visit1'' and r.first_visit = ''now'' and r.due_from = r.signed_on then';
  v_new text := 'if r.kind = ''visit1'' and r.first_visit = ''now'' and r.due_from = r.signed_on'
             || E'\n       and r.due_from = r.due_by then';
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'roof_care_make_tickets';
  if v_def is null then
    raise exception 'roof_care_make_tickets was not found';
  end if;
  if position('and r.due_from = r.due_by then' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'roof_care_make_tickets does not hold the piece this change replaces';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;
