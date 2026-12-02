/**
 * A ticket closes by itself when its last invoice is paid, and goes back to Invoiced when a
 * ticket closed that way has an open invoice again — SERVER ONLY; load inside handlers with
 * `await import("@/lib/ticket-auto-close.server")`. The rule and the words are
 * ticket-auto-close.ts (owner, Dec 2, 2026: "if we have the payment and the ticket is done it
 * should take care of itself no?").
 *
 * `settleTicketStage` is the one helper. Every path that changes an invoice's paid state, or
 * the set of invoices a ticket has, calls it once its own write is done (a test reads the
 * source for this):
 *   - markInvoicePaid: Mark paid, Edit payment, a part payment, a payment taken off;
 *   - voidInvoice: a draft deleted or an invoice voided while the ticket has others;
 *   - createInvoiceFor: another invoice made on the ticket.
 * No other code sets a ticket's invoice Paid: the card and bank payments (the Stripe webhook)
 * pay a Roof Care plan year's invoice, which has no ticket.
 *
 * The move itself is the same body a manager's own stage move runs (service.functions.ts
 * moveTicketStageBySite): the clocks stopped first, the follow-ups and the step notices after.
 * The stage is written by the database function ticket_stage_from_payment (20261202800000),
 * which checks the invoices itself and writes the Timeline row; nobody's role is loosened.
 *
 * It never throws: the invoice's own change is saved by the time it runs. A move that was due
 * and did not happen comes back as `problem`, for the screen to say loudly.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import type { AccessLike } from "@/lib/access";
import { databaseRpc } from "@/lib/database-rpc";
import {
  CLOSED_BY_ITSELF,
  closedByItself,
  settleProblem,
  someInvoiceOpen,
  stageAfterInvoices,
  type SettleCause,
  type TicketSettled,
} from "@/lib/ticket-auto-close";

type Client = SupabaseClient<Database>;

/** Whose action it was: who recorded the payment, deleted the draft or made the invoice. */
export interface SettledBy {
  id: string;
  profile: AccessLike & { full_name: string | null; email: string };
}

/** PostgREST's "this function is not installed yet": the migration has not been run. */
const notInstalled = (e: { code?: string; message: string }): boolean =>
  e.code === "PGRST202" || /could not find the function/i.test(e.message);

/**
 * When the ticket was last closed by itself: the Timeline rows the database wrote at such a
 * close. A read that fails answers none, so the ticket is taken as closed by hand and is left
 * alone.
 */
async function closeMarks(sb: Client, jobId: string): Promise<string[]> {
  const { data, error } = await sb
    .from("service_job_events")
    .select("at, note")
    .eq("service_job_id", jobId)
    .eq("kind", "note")
    .ilike("note", `${CLOSED_BY_ITSELF}%`);
  if (error) return [];
  return (data ?? []).map((e) => e.at);
}

/**
 * The stage, written through the database's own door. Before the migration is run the function
 * is missing: a close then goes through set_ticket_stage_from_invoice, which has always let a
 * ticket with a paid invoice be closed this way, and the ticket is simply not marked as closed
 * by itself. So the publish and the migration can come in either order.
 */
async function throughTheDoor(
  sb: Client,
  jobId: string,
  stage: "closed" | "invoiced",
  cause: SettleCause,
): Promise<void> {
  const { error } = await databaseRpc(sb)("ticket_stage_from_payment", {
    p_job: jobId,
    p_cause: cause,
  });
  if (!error) return;
  if (!notInstalled(error)) throw new Error(error.message);
  if (stage !== "closed") throw new Error("the database change for this is not applied yet");
  const { error: oldErr } = await databaseRpc(sb)("set_ticket_stage_from_invoice", {
    p_job: jobId,
    p_stage: "closed",
    p_invoice: null,
  });
  if (oldErr) throw new Error(oldErr.message);
}

/**
 * Look at the ticket and its invoices as they are now, and move the stage when the rule says
 * so. `cause` says what just happened, for the Timeline row.
 */
export async function settleTicketStage(
  sb: Client,
  jobId: string,
  by: SettledBy,
  cause: SettleCause,
): Promise<TicketSettled> {
  let want: "closed" | "invoiced" | null = null;
  try {
    const [job, invoices] = await Promise.all([
      sb
        .from("service_jobs")
        .select("id, stage, deleted_at, stage_changed_at")
        .eq("id", jobId)
        .maybeSingle(),
      sb.from("invoices").select("status").eq("service_job_id", jobId),
    ]);
    if (job.error) throw new Error(job.error.message);
    if (invoices.error) throw new Error(invoices.error.message);
    if (!job.data) return { moved: null, waits: false };
    const rows = invoices.data ?? [];
    const itself =
      job.data.stage === "closed" ? closedByItself(job.data, await closeMarks(sb, jobId)) : false;
    want = stageAfterInvoices({ ...job.data, closed_by_itself: itself }, rows);
    if (!want)
      return { moved: null, waits: job.data.stage === "invoiced" && someInvoiceOpen(rows) };
    const stage = want;
    const { moveTicketStageBySite } = await import("@/lib/service.functions");
    await moveTicketStageBySite(
      { supabase: sb, userId: by.id },
      { id: jobId, stage },
      { by: by.profile, write: () => throughTheDoor(sb, jobId, stage, cause) },
    );
    return { moved: stage, waits: stage === "invoiced" };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    console.error(`Ticket ${jobId}: its stage did not follow its invoices: ${reason}`);
    return {
      moved: null,
      waits: false,
      problem: want
        ? settleProblem(want, reason)
        : `The invoice is saved, but the ticket's stage could not be checked: ${reason}`,
    };
  }
}
