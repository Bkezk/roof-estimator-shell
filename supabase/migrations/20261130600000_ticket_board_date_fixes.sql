/* A ticket's date on and off the Tech Board: what the audit of Nov 30, 2026 found (faults 10
   and 11; the owner said "go on" to all of them). The owner's rule, that day: "when a ticket
   is dragged to a day it should become due on that day. then if its unassigned it reclaims it
   previously assigned due date".

   1. A ticket that had NO date kept the board's day when it was taken off. A Roof Care
      inspection is made with no date when its window is longer than one day, so this is
      nearly every plan inspection. "It had no date" and "nothing is kept" were stored the
      same way (date_before_board empty), so taken off the board the ticket kept the day it
      had been on, then looked like a ticket that was due that day.

        service_jobs.no_date_before_board   NEW column, yes or empty, empty for every ticket
                                            today. Written by the site beside
                                            date_before_board when a ticket nobody has is given
                                            to a technician: yes when it had no date then.
                                            Read and emptied when the technician is taken off:
                                            the ticket goes back to no date. Emptied wherever
                                            date_before_board is emptied. The rule is
                                            src/lib/ticket-board-date.ts.

   2. What was kept outlived the visit it belonged to. A ticket due Dec 1, on the board on
      Dec 3 (Dec 1 kept), marked Done; reopened in January, moved, taken off: its date went
      back to Dec 1. And a person deleted from Admin › Users left every ticket of theirs with
      the technician emptied by the foreign key and the kept date still filled, so the next
      time it was put on the board, a board day was kept as "the date it had".

        service_jobs_board_date_ends   NEW trigger, before a ticket's stage or technician is
                                       written. It empties both kept values, and does nothing
                                       else, when
                                         - the ticket is not Open or Scheduled after the
                                           write, or was not before it (it left the board's
                                           stages, or is coming back to them), or
                                         - nobody has the ticket after the write.
                                       The site never keeps a date in either case: it keeps
                                       one only while it gives an Open or Scheduled ticket to
                                       a technician, and it empties what was kept itself when
                                       it takes the technician off. So the trigger changes
                                       nothing the site writes; it catches the writers that
                                       do not ask the rule (a technician marking Done, an
                                       invoice moving the stage, the foreign key).

   The site also takes a person off their Open and Scheduled tickets before deleting them
   (src/lib/service.functions.ts takeTechnicianOff), which gives each its date back; that is
   the site's part and needs nothing here.

   No policy or grant is changed. The column takes the table's own row rules. The site
   published today does not name the new column, so it runs on as it is: it never sets it, and
   the trigger only empties.

   Applied on the live database by hand (AGENTS.md). Safe to run twice. */

alter table public.service_jobs add column if not exists no_date_before_board boolean;

comment on column public.service_jobs.no_date_before_board is
  'Yes when the ticket had no date when it was first given to a technician (Nov 30, 2026): taken off, it goes back to no date. Written and emptied with date_before_board by the site (src/lib/ticket-board-date.ts).';

create or replace function public.service_jobs_board_date_ends()
returns trigger language plpgsql set search_path = public as $$
begin
  if (new.date_before_board is not null or new.no_date_before_board is not null)
     and (new.stage not in ('open', 'scheduled')
          or old.stage not in ('open', 'scheduled')
          or new.technician_id is null) then
    new.date_before_board := null;
    new.no_date_before_board := null;
  end if;
  return new;
end; $$;

comment on function public.service_jobs_board_date_ends() is
  'Empties what a ticket kept from before it was put on the Tech Board (date_before_board, no_date_before_board) when it leaves Open and Scheduled, comes back to them, or has nobody (Nov 30, 2026).';

drop trigger if exists service_jobs_board_date_ends on public.service_jobs;
create trigger service_jobs_board_date_ends
  before update of stage, technician_id on public.service_jobs
  for each row execute function public.service_jobs_board_date_ends();

-- The site reads and writes the column through the API: its list of columns is read again.
notify pgrst, 'reload schema';
