-- Menu dots (owner, Dec 1, 2026: "individual users should have the option to customize the nav
-- bar by putting a small colored dot by whichever nav menu option they want, this should be
-- under my account and appearance, this allows for quicker navigation.").
--
-- Each person's own dots follow them from device to device, like their theme
-- (20261002170000_theme.sql) and their Work Overview layout (20261007110000_work_layout.sql).
--
-- 1. profiles.nav_dots (jsonb, not null, default '{}'): a map from a menu option's key to a
--    colour name, for example {"/bids": "blue", "/service/board": "red"}. The key is the
--    option's own address in the menu (src/lib/nav-dots.ts MENU_OPTIONS); the row that opens in
--    place has no address and is "estimate-pricing". Empty for everyone until they pick a dot.
-- 2. set_my_nav_dots(p_dots): the signed-in person writes their OWN dots and nothing else.
--    profiles has no self-update policy (profiles_admin_update is the only UPDATE policy,
--    admins only), and one cannot be added safely: row security is per row, not per column, so
--    a "self" policy would let anybody rewrite their own role and access (see the theme
--    migration). The function is SECURITY DEFINER, keyed strictly on auth.uid(), and touches
--    the one column. The whole map goes in and comes back as kept.
--    What it takes: an object of at most 100 entries; every key is 1 to 64 characters of
--    a to z, 0 to 9, "/", "-" and "_"; every value is one of the eight colour names. Which keys
--    are menu options today is the site's to say (it cleans the map before it sends it): the
--    database only keeps anything else out, so a menu option added later needs nothing here.
-- Reading needs nothing new: profiles_select_self_or_admin already lets a person read their row.
--
-- The site works before and after this is applied, in either order: the published code never
-- names the column, and the code that reads it treats "not there" as "no dots" and says a save
-- cannot be done yet.
--
-- Idempotent: add column if not exists, create or replace, grants re-stated. Additive to the
-- data: one column with a default, no row changes. No policy and no trigger is touched.

alter table public.profiles add column if not exists nav_dots jsonb not null default '{}'::jsonb;

comment on column public.profiles.nav_dots is
  'Owner, Dec 1 2026: the person''s own menu dots ({"<menu option key>": "<colour>"}; src/lib/nav-dots.ts); set only through set_my_nav_dots()';

create or replace function public.set_my_nav_dots(p_dots jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_saved jsonb;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_dots is null or jsonb_typeof(p_dots) <> 'object' then
    raise exception 'the dots are required' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_dots)) > 100 then
    raise exception 'too many dots' using errcode = '22023';
  end if;
  if exists (
    select 1
      from jsonb_each(p_dots) as d(k, v)
     where d.k !~ '^[a-z0-9/_-]{1,64}$'
        or jsonb_typeof(d.v) <> 'string'
        or (d.v #>> '{}') not in
           ('red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink')
  ) then
    raise exception 'not a menu dot' using errcode = '22023';
  end if;
  update public.profiles as p
     set nav_dots = p_dots
   where p.id = auth.uid()
  returning p.nav_dots into v_saved;
  if not found then
    raise exception 'Your profile was not found' using errcode = 'P0002';
  end if;
  return v_saved;
end $$;

revoke all on function public.set_my_nav_dots(jsonb) from public, anon;
grant execute on function public.set_my_nav_dots(jsonb) to authenticated;
