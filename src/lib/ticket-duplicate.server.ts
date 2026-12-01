/**
 * The same ticket made twice: the lookup and the record of the answer. SERVER ONLY (owner, Dec
 * 1, 2026: "if someone makes the same ticket for the same property within 24 hours we need a
 * popup that says are you sure so we dont duplicate tickets unintentionally."). The rule and
 * the words are lib/ticket-duplicate.ts.
 *
 * Every server function where a person's action inserts a `service_jobs` row calls
 * `duplicateTicketAsk` before its insert and `noteMadeAnyway` after it
 * (ticket-duplicate-dec01.test.ts reads the source and fails for a path that does not):
 *
 *   const same = await duplicateTicketAsk(sb, { service_type, account_id, site_id }, confirmed);
 *   if (same.stop) return same.stop;     // nothing is written: the screen asks the person
 *   … the insert …
 *   await noteMadeAnyway(sb, made.id, same.found, by);
 *
 * The client is the caller's own, the one its insert uses. Whoever may make a ticket (a
 * manager, an admin, the office with Service) reads every ticket and every ticket's activity
 * under the database's rules, so the lookup misses nothing. What goes back is a ticket's number,
 * its time and who made it, and nothing else of it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import {
  DUPLICATE_SHOWN,
  DUPLICATE_WINDOW_MS,
  duplicateAskOf,
  duplicateScope,
  madeAnywayNote,
  sameTicketsOf,
  type NewTicketLike,
  type TicketDuplicateAnswer,
  type TicketDuplicateAsk,
  type TicketOnFile,
} from "@/lib/ticket-duplicate";

type Client = SupabaseClient<Database>;

export type DuplicateCheck = {
  /** Set: make nothing and answer with this. The person has not been asked yet. */
  stop: TicketDuplicateAnswer | null;
  /** What was found, for the new ticket's activity once the person said "Make it anyway". */
  found: TicketDuplicateAsk | null;
};

const NOTHING_FOUND: DuplicateCheck = { stop: null, found: null };

/**
 * Is the ticket about to be made the same as one made in the last 24 hours? Without
 * `confirmed` the answer stops the caller; with it the caller goes on and keeps `found` for the
 * activity line. A lookup that fails is an error: a ticket is not made on a question that could
 * not be asked.
 */
export async function duplicateTicketAsk(
  sb: Client,
  next: NewTicketLike,
  confirmed: boolean | null | undefined,
  now: Date = new Date(),
): Promise<DuplicateCheck> {
  const scope = duplicateScope(next);
  if (!scope) return NOTHING_FOUND;
  const since = new Date(now.getTime() - DUPLICATE_WINDOW_MS).toISOString();
  let q = sb
    .from("service_jobs")
    .select(
      "id, number, service_type, account_id, site_id, created_at, deleted_at, roof_care_visit_id",
    )
    .eq("service_type", next.service_type)
    .is("deleted_at", null)
    .gte("created_at", since);
  q =
    scope.by === "property"
      ? q.eq("site_id", scope.site_id)
      : q.eq("account_id", scope.account_id).is("site_id", null);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(50);
  if (error)
    throw new Error(
      `Could not check for a ticket already made for this property: ${error.message}`,
    );
  // The rule itself decides (ticket-duplicate.ts): the query only narrows what it reads.
  const found = sameTicketsOf(next, (data ?? []) as TicketOnFile[], now);
  if (!found.length) return NOTHING_FOUND;
  const makers = await makersOf(
    sb,
    found.slice(0, DUPLICATE_SHOWN).map((r) => r.id),
  );
  const ask = duplicateAskOf(
    next,
    found.map((r) => ({ ...r, by_name: makers.get(r.id) ?? null })),
  );
  if (!ask) return NOTHING_FOUND;
  return confirmed ? { stop: null, found: ask } : { stop: { duplicate_ask: ask }, found: ask };
}

/**
 * Who made each ticket: the name on the first line of its activity, which the database writes
 * when the ticket is made (trigger service_jobs_stage_log). A read that fails leaves the names
 * out: the question is still asked, with the numbers and the times.
 */
async function makersOf(sb: Client, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const { data, error } = await sb
    .from("service_job_events")
    .select("service_job_id, by_name, at")
    .in("service_job_id", [...ids])
    .eq("kind", "stage")
    .order("at", { ascending: true });
  if (error) {
    console.error("Could not read who made the tickets already there", error.message);
    return out;
  }
  for (const e of data ?? []) {
    // Oldest first: the first row of a ticket is its making.
    if (out.has(e.service_job_id)) continue;
    out.set(e.service_job_id, (e.by_name ?? "").trim());
  }
  return out;
}

/**
 * The person said "Make it anyway": one line in the new ticket's activity, so the choice is on
 * record. Nothing to write when nothing was found. No notice is sent. Best effort, as the
 * ticket's other activity lines are: the ticket itself is already made.
 */
export async function noteMadeAnyway(
  sb: Client,
  jobId: string,
  found: TicketDuplicateAsk | null,
  actor: { id: string; name: string | null },
): Promise<void> {
  if (!found) return;
  const { error } = await sb.from("service_job_events").insert({
    service_job_id: jobId,
    kind: "note",
    note: madeAnywayNote(found),
    by_user: actor.id,
    by_name: actor.name,
    meta: { duplicate_of: found.tickets.map((t) => t.id) },
  });
  if (error) console.error("Could not note that the ticket was made anyway", error.message);
}
