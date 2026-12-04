/**
 * The Owner page's Timing tab, read (owner, Dec 4, 2026: "go on 2, 4, 5, 6, 7"; the rules are
 * src/lib/owner-timing.ts). Admins only, as the rest of the Owner page: the role is read from the
 * caller's own profile row and anyone else is refused. Reads every ticket, opportunity and bid
 * that is not deleted, the tickets' stage history and the people's names; nothing is written.
 * `decided_at` on opportunities is newer than the generated types and is read through a loose
 * cast.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import { PAGE, afterId, readAll } from "@/lib/read-all";
import { visibleToOwner } from "@/lib/owner-view";
import {
  bidOverdue,
  ownerTiming,
  type BidOverdue,
  parsePeriod,
  type BidIn,
  type KindTiming,
  type OpportunityIn,
  type StageEventIn,
  type TicketIn,
  type TimingKind,
  type TimingPeriod,
} from "@/lib/owner-timing";

export interface OwnerTimingResult {
  period: TimingPeriod;
  kinds: Record<TimingKind, KindTiming>;
  /** Dec 4, 2026: the share of bids that went overdue (owner-timing.ts bidOverdue). */
  bidsOverdue: BidOverdue;
}

const fail = (what: string, e: { message: string } | null) => {
  if (e) throw new Error(`Could not read the ${what}: ${e.message}`);
};

export const getOwnerTiming = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ period: z.unknown().optional() }).parse(d ?? {}))
  .handler(async ({ data, context }): Promise<OwnerTimingResult> => {
    const sb = context.supabase;
    const { data: me, error: meErr } = await sb
      .from("profiles")
      .select("id, role")
      .eq("id", context.userId)
      .maybeSingle();
    if (meErr) throw new Error(meErr.message);
    if (!me || !visibleToOwner(me)) throw new Error("Forbidden: admin only");
    const period = parsePeriod(data.period);

    const [tickets, events, opps, bids, people] = await Promise.all([
      readAll((after) =>
        afterId(
          sb
            .from("service_jobs")
            .select(
              "id, number, customer_name, service_type, stage, created_at, technician_id, assigned_at, completed_at, stage_changed_at",
            )
            .is("deleted_at", null)
            .order("id")
            .limit(PAGE),
          after,
        ),
      ),
      readAll((after) =>
        afterId(
          sb
            .from("service_job_events")
            .select("id, service_job_id, stage, at")
            .eq("kind", "stage")
            .order("id")
            .limit(PAGE),
          after,
        ),
      ),
      readAll((after) =>
        afterId(
          sb
            .from("crm_opportunities")
            // decided_at: newer than the generated types (20261204100000_opportunity_decided_at).
            .select("id, title, status, created_at, contacted_at, assignee_id, decided_at" as "*")
            .is("deleted_at", null)
            .order("id")
            .limit(PAGE),
          after,
        ),
      ),
      readAll((after) =>
        afterId(
          sb
            .from("bids")
            .select(
              "id, name, status, kind, created_at, submitted_at, status_changed_at, created_by, due_date",
            )
            .is("deleted_at", null)
            .order("id")
            .limit(PAGE),
          after,
        ),
      ),
      sb.from("profiles").select("id, full_name, email"),
    ]);
    fail("tickets", tickets.error);
    fail("tickets' stage history", events.error);
    fail("opportunities", opps.error);
    fail("bids", bids.error);
    fail("people", people.error);

    const names = new Map<string, string>();
    for (const p of people.data ?? [])
      names.set(p.id, (p.full_name ?? "").trim() || p.email || "Someone");

    const kinds = ownerTiming(
      {
        tickets: (tickets.data ?? []) as TicketIn[],
        events: (events.data ?? []) as unknown as StageEventIn[],
        opportunities: (opps.data ?? []) as unknown as OpportunityIn[],
        bids: (bids.data ?? []) as BidIn[],
        names,
      },
      period,
      new Date(),
    );
    // Dec 4, 2026 (owner: "make the bid info on the timing page reflect the percent of bids
    // going overdue rather than the open to close dates").
    const bidsOverdue = bidOverdue((bids.data ?? []) as BidIn[], period, new Date(), names);
    return { period, kinds, bidsOverdue };
  });
