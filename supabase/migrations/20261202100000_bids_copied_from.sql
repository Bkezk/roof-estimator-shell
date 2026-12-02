/* Which bid a copy was made from (owner, Dec 2, 2026: "go on 5 but show the bids that will be
   marked unused.").

   When a bid is marked Won the site offers to mark the project's other bids Unused. Nothing in
   the database said two bids are one project: a copy was only named "<name> (copy)". From now
   on a copy remembers its source.

     bids.copied_from   NEW column, uuid, empty on every bid that is there today. Written by
                        the site's own copy (duplicateBid), for a roofing bid and a trade bid
                        alike. Read only to find the other bids of a project
                        (src/lib/bid-siblings.ts). Copies made before today stay empty and are
                        found by their name.

   No foreign key on purpose: a source that is later removed for good must not stop anything,
   and two copies of a removed bid still share its id. The restore door writes rows table by
   table and needs no order for it.

   The site published today does not name the column: it runs on as it is. The new site makes a
   copy without the column while this file has not been run, so either can go first.

   Applied on the live database by hand (AGENTS.md). Safe to run twice. */

alter table public.bids
  add column if not exists copied_from uuid;

comment on column public.bids.copied_from is
  'The bid this one was copied from (the site''s Copy). Empty for a bid that is not a copy, and for every copy made before Dec 2, 2026.';

notify pgrst, 'reload schema';
