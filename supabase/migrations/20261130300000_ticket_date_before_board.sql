/* A ticket taken off the Tech Board gets its earlier date back (owner, Nov 30, 2026: "when a
   ticket is dragged to a day it should become due on that day. then if its unassigned it
   reclaims it previously assigned due date").

   Putting a ticket on a technician's day has always set its date to that day. Taken off again,
   it kept the day it had been on: the date it was due before was written over and gone. This
   column keeps it.

     service_jobs.date_before_board   NEW column, a date, empty for every ticket today.
                                      Written by the site when a ticket nobody has is given to
                                      a technician (the date it had then). Read and emptied
                                      when the technician is taken off: the ticket's date goes
                                      back to it. A date typed on the ticket's own form while a
                                      technician has it, or a Roof Care inspection pushed back,
                                      empties it too. The rule is src/lib/ticket-board-date.ts;
                                      the site's server functions write it, no trigger does.

   No function, trigger, policy or grant is changed. The column takes the table's own row rules.
   The ticket's History names it "date before board" when it changes, beside the technician and
   the date. The site published today does not name the column, so it runs on as it is.

   Applied on the live database by hand (AGENTS.md). Safe to run twice. */

alter table public.service_jobs add column if not exists date_before_board date;

comment on column public.service_jobs.date_before_board is
  'The date the ticket had when it was first given to a technician (Nov 30, 2026). Given back and emptied when the technician is taken off. Written by the site (src/lib/ticket-board-date.ts).';

-- The site reads and writes the column through the API: its list of columns is read again.
notify pgrst, 'reload schema';
