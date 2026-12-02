-- Merging two customers: a public request goes with them (owner, Dec 2, 2026: "also test the
-- merge function works well").
--
-- The test, on the live database in a trial that rolled itself back: properties, contacts,
-- tickets, bids, opportunities, tasks and follow-ups all moved to the kept customer, the kept
-- customer's primary contact stayed primary, what the kept customer lacked was filled in, the
-- merged customer was deleted with its note and where it went, a person who is not an admin was
-- refused, and so were a customer merged into itself and a second merge. One thing did not
-- move: a request from the public pages (public_requests.account_id) kept naming the customer
-- that was merged away.
--
-- merge_accounts is patched in place: its definition is read as it stands on the database and
-- one line is added after the Roof Care plans' line, so nothing else in it can be changed by
-- this file. Safe to run twice: the line is added only when it is not there.

do $$
declare
  v_def text;
  v_anchor text := 'update public.roof_care_plans set account_id = p_keep where account_id = p_drop;';
  v_line text := E'\n  -- A request from the public pages goes with its customer (Dec 2, 2026).\n'
              || '  update public.public_requests set account_id = p_keep where account_id = p_drop;';
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'merge_accounts';
  if v_def is null then
    raise exception 'merge_accounts was not found';
  end if;
  if position('update public.public_requests set account_id = p_keep' in v_def) > 0 then
    return;
  end if;
  if position(v_anchor in v_def) = 0 then
    raise exception 'merge_accounts does not hold the line this change is added after';
  end if;
  execute replace(v_def, v_anchor, v_anchor || v_line);
end $$;
