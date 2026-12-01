/**
 * The same day inspection of a Roof Care plan: the server's side of the rule in
 * roof-care-same-day.ts (owner, Dec 1, 2026: "the same day inspection on the care plan should
 * only be offered with the technician that is offering it has no other jobs assigned to them
 * that day or the other jobs are completed and its not past noon. if it is the same day
 * inspection should not be offered.").
 *
 *  - roofCareSameDayJobs: for the sign-up window. How many other jobs the signed-in person has
 *    today that are not finished. A count and nothing else, and only about the person asking.
 *  - sameDayRefusalFor: for the sign-up itself (signUpPlan). A fresh read of the person's jobs
 *    and the server's own clock; the sentence to refuse with, or null.
 *
 * Nothing is written here and no database function is changed.
 */
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import type { Database } from "@/integrations/supabase/types";
import { readProfile } from "@/lib/profile-cache.server";
import {
  otherJobsOpen,
  sameDayOffer,
  sameDayOfficeDay,
  sameDayRefusal,
  type SameDayJob,
} from "@/lib/roof-care-same-day";

type Sb = SupabaseClient<Database>;
type Ctx = { supabase: Sb; userId: string };

/**
 * Every ticket on one day, each with whether this person is on its crew. Two small reads: the
 * day's tickets (the whole company's day is a handful), then the person's own crew rows among
 * them.
 *
 * The tickets are read with the server's own key when there is one: a technician's own sign-in
 * reads only the tickets they lead, so a ticket they are on as crew would not be seen. The crew
 * rows are read with their own sign-in from the price-free view (service_job_crew), which
 * answers the signed-in person and not the server's key. Only a count ever leaves the server.
 */
export async function sameDayJobsOn(sb: Sb, userId: string, day: string): Promise<SameDayJob[]> {
  const { serverClient } = await import("@/lib/notify.server");
  const admin = await serverClient(sb);
  const { data: jobs, error } = await admin
    .from("service_jobs")
    .select("id, site_id, technician_id, stage, scheduled_date, deleted_at")
    .is("deleted_at", null)
    .eq("scheduled_date", day)
    .limit(1000);
  if (error) throw new Error(error.message);
  const ids = (jobs ?? []).map((j) => j.id);
  const onCrew = new Set<string>();
  if (ids.length) {
    const { data: crew, error: cErr } = await sb
      .from("service_job_crew")
      .select("service_job_id, technician_id")
      .eq("technician_id", userId)
      .in("service_job_id", ids);
    if (cErr) throw new Error(cErr.message);
    for (const c of crew ?? []) if (c.service_job_id) onCrew.add(c.service_job_id);
  }
  return (jobs ?? []).map((j) => ({
    id: j.id,
    site_id: j.site_id,
    technician_id: j.technician_id,
    crew: onCrew.has(j.id) ? [userId] : [],
    scheduled_date: j.scheduled_date,
    stage: j.stage,
    deleted_at: j.deleted_at,
  }));
}

/** The person's other jobs today that are not finished, on the office's day of `at`. */
async function otherJobsNow(
  ctx: Ctx,
  q: { site_id: string; job_id?: string | null | undefined },
  at: Date,
): Promise<number> {
  const day = sameDayOfficeDay(at);
  const jobs = await sameDayJobsOn(ctx.supabase, ctx.userId, day);
  return otherJobsOpen(jobs, {
    me: ctx.userId,
    day,
    site_id: q.site_id,
    standing_on: q.job_id ?? null,
  });
}

/**
 * For the sign-up window: the signed-in person's other jobs today that are not finished.
 * `job_id`: the ticket the window was opened on, which is not another job when it is at this
 * property. A person who is not a technician is not offered the choice at all, so nothing is
 * read for them.
 */
export const roofCareSameDayJobs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ site_id: z.string().uuid(), job_id: z.string().uuid().optional() }).parse(d),
  )
  .handler(async ({ data, context }): Promise<{ other_jobs: number }> => {
    const p = await readProfile(context.supabase, context.userId);
    if (!p) throw new Error("Sign in first");
    if (!p.technician) return { other_jobs: 0 };
    return { other_jobs: await otherJobsNow(context, data, new Date()) };
  });

/**
 * The sign-up with the same day inspection picked: the sentence it is refused with, or null
 * when the rule holds. Asked by signUpPlan, so by every door a plan is signed through. The
 * jobs are read now and the clock is the server's: what the window showed is not taken.
 */
export async function sameDayRefusalFor(
  ctx: Ctx,
  who: { technician: boolean | null } | null,
  q: { site_id: string; job_id?: string | null | undefined },
  at: Date = new Date(),
): Promise<string | null> {
  const technician = !!who?.technician;
  let other: number | null = null;
  // Read only when the answer hangs on it: not for the office, and not after noon.
  if (technician && sameDayOffer({ technician, other_jobs: 0, at }).offered) {
    try {
      other = await otherJobsNow(ctx, q, at);
    } catch (e) {
      console.error("Roof Care same day inspection: the jobs were not read —", e);
      other = null;
    }
  }
  return sameDayRefusal(sameDayOffer({ technician, other_jobs: other, at }));
}
