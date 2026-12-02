-- A public Roof Care request whose typed roof size is far under the map's: the admins and the
-- managers are told once (owner, Dec 2, 2026: "also check for other dead ends like this and
-- stop workflows in their tracks", then of the audit's number 13: "13. go").
--
-- Saying whose such a request is does not start its plan: only a manager or an admin may sign
-- a plan up at a size more than 20% under the map's. The request was answered by then, so it
-- had left the owner's Needs attention list, and no manager was told. Now the site tells the
-- admins and the managers, once for a request, with a link to its opportunity.
--
-- This column is the "told once" stamp: the site's server stamps it where it is still empty
-- before it sends, and puts it back when the send fails (tellRequestSizeNeedsManager in
-- src/lib/roof-care-notify.server.ts). public_requests.told_at is not free for it: it is the
-- stamp of the notice every new request sends.
--
-- One column is added, nothing else changes. Safe to run twice.

alter table public.public_requests
  add column if not exists size_told_at timestamptz;

comment on column public.public_requests.size_told_at is
  'When the admins and managers were told that this request''s typed roof size is far under the map''s and its plan waits for one of them (Dec 2, 2026). Told once.';

notify pgrst, 'reload schema';
