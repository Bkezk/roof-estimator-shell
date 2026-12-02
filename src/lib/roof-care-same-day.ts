/**
 * When the same day inspection of a Roof Care plan is offered (owner, Dec 1, 2026: "the same
 * day inspection on the care plan should only be offered with the technician that is offering it
 * has no other jobs assigned to them that day or the other jobs are completed and its not past
 * noon. if it is the same day inspection should not be offered.").
 *
 * The same day inspection is the sign-up's first choice (`now`; "The same day, if your payment
 * is received today before noon" since Dec 2, 2026, "As soon as your payment is received"
 * before): when the plan is paid the day it was signed and not past noon, the first
 * inspection's ticket is made due that day and given to the person who signed it up if they
 * are a technician. Any other payment puts the first inspection in the inspection window
 * (roof_care_start, 20261202600000). So it is that person's own day that is asked about. It is
 * offered only when all three hold:
 *
 *   1. the person signing the plan up is a technician;
 *   2. they have no other job today that is not finished. A job is a ticket on today's date
 *      that is theirs: they are its technician, or they are named on its crew. The ticket they
 *      stand on while signing is not another job;
 *   3. the office's clock is not past noon: offered up to and including 12:00 PM.
 *
 * One rule, asked by the sign-up window (which does not draw the choice without it) and by the
 * server (which refuses the choice without it). The day and the clock are the office's, never
 * the phone's and never UTC. Nothing here reads anything: the rows and the instant are handed in.
 */
import { FIRST_VISIT_CHOICES, type FirstVisit } from "@/lib/roof-care-plan";
import { TASK_TZ, localHm, localYmd } from "@/lib/tasks";

/** A ticket in one of these stages is finished: it does not hold a same day inspection back. */
export const SAME_DAY_FINISHED_STAGES = ["done", "authorized", "invoiced", "closed"] as const;

/** The last minute of the office's day a same day inspection is offered at: 12:00 PM. */
export const SAME_DAY_LAST_MINUTE = "12:00";

/** What the rule needs of a ticket. */
export interface SameDayJob {
  id: string;
  site_id: string | null;
  /** The technician the ticket is with. */
  technician_id: string | null;
  /** Everybody named on the ticket's crew ("Who is on this job with you?"). */
  crew: readonly string[];
  scheduled_date: string | null;
  stage: string;
  deleted_at?: string | null;
}

/** The office's calendar day (YYYY-MM-DD) of an instant. */
export const sameDayOfficeDay = (at: Date): string => localYmd(at, TASK_TZ);

/** Is the office's clock past noon? 12:00 PM is not; 12:01 PM is. */
export const pastOfficeNoon = (at: Date): boolean => localHm(at, TASK_TZ) > SAME_DAY_LAST_MINUTE;

/**
 * The instant the window keeps for the rule: the one it had, until the office's noon or the
 * office's midnight is crossed. So a clock read every few seconds redraws nothing in between.
 */
export function sameDayClock(was: Date, now: Date): Date {
  return pastOfficeNoon(was) === pastOfficeNoon(now) &&
    sameDayOfficeDay(was) === sameDayOfficeDay(now)
    ? was
    : now;
}

/**
 * How many other jobs a person has on `day` that are not finished. `standing_on`: the ticket
 * the sign-up was opened on. It is left out only when it is a ticket at the property being
 * signed up (`site_id`), so a ticket somewhere else cannot be named to hide a job.
 */
export function otherJobsOpen(
  jobs: readonly SameDayJob[],
  q: { me: string; day: string; site_id: string; standing_on?: string | null },
): number {
  const finished = SAME_DAY_FINISHED_STAGES as readonly string[];
  return jobs.filter((j) => {
    if (j.deleted_at) return false;
    if (j.scheduled_date !== q.day) return false;
    if (j.technician_id !== q.me && !j.crew.includes(q.me)) return false;
    if (finished.includes(j.stage)) return false;
    if (q.standing_on && j.id === q.standing_on && j.site_id === q.site_id) return false;
    return true;
  }).length;
}

/** Why a same day inspection is not offered. */
export type SameDayWhy = "not_technician" | "past_noon" | "other_jobs" | "not_read";

export interface SameDayAnswer {
  offered: boolean;
  /** Null when it is offered. */
  why: SameDayWhy | null;
}

/**
 * Is a same day inspection offered? `other_jobs`: the count from `otherJobsOpen`, null while it
 * is not known (not read yet, or the read failed): not known is not offered.
 */
export function sameDayOffer(q: {
  technician: boolean;
  other_jobs: number | null;
  at: Date;
}): SameDayAnswer {
  if (!q.technician) return { offered: false, why: "not_technician" };
  // Noon before the jobs: after noon it does not come back today, whatever is finished.
  if (pastOfficeNoon(q.at)) return { offered: false, why: "past_noon" };
  if (q.other_jobs == null || !Number.isFinite(q.other_jobs))
    return { offered: false, why: "not_read" };
  if (q.other_jobs > 0) return { offered: false, why: "other_jobs" };
  return { offered: true, why: null };
}

/** The first inspection choices the window draws: all three, or the two without `now`. */
export function firstVisitChoices(offered: boolean): FirstVisit[] {
  return FIRST_VISIT_CHOICES.filter((c) => offered || c !== "now");
}

/** A pick of `now` does not stand once it is no longer offered: the pick is cleared. */
export function firstPickKept(first: FirstVisit | null, offered: boolean): FirstVisit | null {
  return first === "now" && !offered ? null : first;
}

// ── The words ───────────────────────────────────────────────────────────────────────────────

/**
 * The choice on the sign-up, as the technician reads it to the customer, and the muted line
 * under it (owner, Dec 2, 2026: "go on 1"; the words he approved: "the same day when we receive
 * your payment that day before noon, otherwise in the inspection window"). Until that day the
 * choice read "As soon as your payment is received", which promised the same day for a check
 * recorded a week later.
 */
export const SAME_DAY_CHOICE = "The same day, if your payment is received today before noon";
export const SAME_DAY_OTHERWISE = "Otherwise your first inspection is in the inspection window.";

export const SAME_DAY_AFTER_NOON_LINE = "A same day inspection is not offered after noon.";
export const SAME_DAY_OTHER_JOBS_LINE =
  "A same day inspection is not offered while you have other jobs today that are not finished.";
/** The read of the person's jobs failed: said, never swallowed. */
export const SAME_DAY_NOT_READ_LINE =
  "Your jobs for today could not be read, so a same day inspection is not offered. Close this window and open it again.";

/**
 * The one muted line under the first inspection choices, so the technician can answer the
 * customer. Nothing for a person who is not a technician: the choice is simply not there.
 * `read_failed`: the window's read of the jobs failed (while it is only loading, nothing is said).
 */
export function sameDayLine(a: SameDayAnswer, read_failed = false): string | null {
  if (a.offered) return null;
  if (a.why === "past_noon") return SAME_DAY_AFTER_NOON_LINE;
  if (a.why === "other_jobs") return SAME_DAY_OTHER_JOBS_LINE;
  if (a.why === "not_read" && read_failed) return SAME_DAY_NOT_READ_LINE;
  return null;
}

const PICK_ANOTHER = "Pick another time for the first inspection.";
/** What the server says when it refuses the choice. Each says what to do next. */
export const SAME_DAY_REFUSALS: Record<SameDayWhy, string> = {
  past_noon: `It is past noon, so a same day inspection can no longer be offered. ${PICK_ANOTHER}`,
  other_jobs: `You have other jobs today that are not finished, so a same day inspection cannot be offered. ${PICK_ANOTHER}`,
  not_technician: `A same day inspection is offered only by the technician who will do it. ${PICK_ANOTHER}`,
  not_read: `Your jobs for today could not be read, so a same day inspection cannot be offered. ${PICK_ANOTHER}`,
};

/** The server's refusal of a sign-up with the same day inspection picked; null when it stands. */
export function sameDayRefusal(a: SameDayAnswer): string | null {
  return a.offered || !a.why ? null : SAME_DAY_REFUSALS[a.why];
}

/** Is this message one of the refusals? The window then reads the rule again. */
export function isSameDayRefusal(message: string): boolean {
  return Object.values(SAME_DAY_REFUSALS).some((s) => message.includes(s));
}
