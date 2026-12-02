/**
 * Stopping the clock of a person a write takes off a ticket — SERVER ONLY; load inside handlers
 * with `await import("@/lib/ticket-taken-off.server")`. The rule and its words are
 * ticket-taken-off.ts (owner, Dec 2, 2026: "12. go"); the stop itself is the office's own
 * routine (clock-close.server.ts stopClocksBecause), never a second way.
 *
 * Called BEFORE the write, by every write that changes who is on a ticket:
 *   - the Tech Board's and Work Overview's assign (service.functions.ts assignServiceJob);
 *   - the ticket form's save, its technician and its named crew (saveServiceJob);
 *   - "Who is on this job with you?" (service-field.functions.ts setJobCrew);
 *   - removing a person from the portal (takeTechnicianOff, through stopClockOfPersonRemoved).
 * A new write that changes a ticket's technician or crew must ask here too.
 *
 * Cheap: one small read of the clocks on the ticket, almost always empty; the crew is read only
 * when a clock runs there.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { stopClocksBecause } from "@/lib/clock-close.server";
import { releadCrew } from "@/lib/service-crew";
import {
  CLOCK_STOPPED_PERSON_REMOVED,
  CLOCK_STOPPED_TAKEN_OFF,
  clockedInRefusal,
  peopleTakenOff,
} from "@/lib/ticket-taken-off";

type Client = SupabaseClient<Database>;

/** Who is making the write, and whether the database lets them stop another person's clock. */
export interface TakingOff {
  id: string;
  name: string | null;
  /** ticket-taken-off.ts stopsOthersClocks. */
  stopsOthers: boolean;
}

/**
 * Stop the clocks of the people this write takes off the ticket. `job` is the ticket as it is
 * now; `after` is who it will have: its technician, and the other technicians of its crew when
 * the write names them (`others`; left out, the crew follows the technician as releadCrew says:
 * the old lead leaves, the rest stay).
 *
 * Somebody who may not stop another person's clock (a lead technician answering the crew
 * question) is refused in plain words before anything is written, rather than let the time go.
 * Throws when a clock could not be closed, so the caller's write does not happen.
 */
export async function stopClocksOfPeopleTakenOff(
  sb: Client,
  job: { id: string; number: number; technician_id: string | null },
  after: { technician_id: string | null; others?: readonly string[] | undefined },
  by: TakingOff,
  now: Date = new Date(),
): Promise<{ stopped: number }> {
  const { data: clocks, error } = await sb
    .from("service_tech_clock")
    .select("technician_id")
    .eq("service_job_id", job.id);
  if (error)
    throw new Error(`Could not read the clocks on ticket #${job.number}: ${error.message}`);
  const clocked = (clocks ?? []).map((c) => c.technician_id);
  if (clocked.length === 0) return { stopped: 0 };
  const { readCrew } = await import("@/lib/service-crew.server");
  const crew = await readCrew(sb, job.id, { rates: false });
  const crewAfter =
    after.others ?? releadCrew(crew, after.technician_id).map((r) => r.technician_id);
  const gone = peopleTakenOff(
    { technician_id: job.technician_id, crew: crew.map((r) => r.technician_id) },
    { technician_id: after.technician_id, crew: crewAfter },
  ).filter((id) => clocked.includes(id));
  if (gone.length === 0) return { stopped: 0 };
  const others = gone.filter((id) => id !== by.id);
  if (others.length && !by.stopsOthers) {
    const { data: techs } = await sb.rpc("technician_options");
    const nameOf = (id: string) => {
      const t = (techs ?? []).find((x) => x.id === id);
      return t ? (t.full_name ?? "").trim() || t.email : "A technician";
    };
    throw new Error(clockedInRefusal(others.map(nameOf)));
  }
  return stopClocksBecause(sb, job, { note: CLOCK_STOPPED_TAKEN_OFF, only: gone }, by, now);
}

/**
 * A person is being removed from the portal (Admin › Users): their one running clock, on
 * whatever ticket it is, is stopped first, so the time is kept as an entry.
 */
export async function stopClockOfPersonRemoved(
  sb: Client,
  technicianId: string,
  by: { id: string; name: string | null },
  now: Date = new Date(),
): Promise<{ stopped: number }> {
  const { data: clock, error } = await sb
    .from("service_tech_clock")
    .select("service_job_id")
    .eq("technician_id", technicianId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the person's clock: ${error.message}`);
  if (!clock) return { stopped: 0 };
  const { data: job, error: jErr } = await sb
    .from("service_jobs")
    .select("id, number")
    .eq("id", clock.service_job_id)
    .maybeSingle();
  if (jErr) throw new Error(jErr.message);
  if (!job) return { stopped: 0 };
  return stopClocksBecause(
    sb,
    job,
    { note: CLOCK_STOPPED_PERSON_REMOVED, only: [technicianId] },
    by,
    now,
  );
}
