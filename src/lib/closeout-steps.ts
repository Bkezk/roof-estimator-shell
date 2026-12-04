/**
 * The close-out as seven steps that unlock in order (owner, Oct 9: "i like the gate because
 * questions have to be answered to proceed. so maybe the ticket steps should be logically what
 * they can answer before then what they can answer after in that order, unlocking each step
 * after the last is complete"). The order the owner approved:
 *
 *   1 Who is here · 2 Before (the repairs and their Before photos) · 3 The work (what was done,
 *   the After photos) · 4 Materials · 5 Time · 6 Notes · 7 Signature, then Complete.
 *
 * A step is DONE when the ticket's data satisfies its rule (the same rules Complete's list
 * checks, closeout-check.ts), CURRENT when it is the first step not done, and LOCKED when it is
 * not done and sits after the current one. A done step stays open and editable (a tech goes
 * back to retake a Before photo), and a step the data already satisfies — the office typed the
 * notes on the ticket, the signature is from an earlier visit — is done wherever it sits:
 * hiding filled boxes would hide what the tech must be able to fix. Pure, so the rules and the
 * order are tested without the screen.
 *
 * Owner, Oct 9 (from the desktop screenshots): a done step that is not the current one folds to
 * its header and a one-line summary (stepSummary) with Edit; the strip is one line of numbered
 * dots. The summaries need the crew count, the material count and the signer's name, so the
 * state carries them.
 *
 * Owner, Oct 9 (later, from the phone: "ill have everything i need in there and it wont go to
 * the next step … instead of auto swapping to the next step it should have a go to next step
 * button at the bottom"): a step never advances on its own. The screen keeps the step the tech
 * is ON (`onStep`); its card ends in a "Next step: <title>" button (nextStepLabel) that is
 * enabled once the step's rule holds and, until then, disabled beside one line saying exactly
 * what is still needed (stepMissing). Pressing it moves `onStep` forward. shownOpenStep picks
 * the card shown as current from `onStep` and the real first open step.
 *
 * Owner, Oct 12: an INSPECTION ticket (service_type "inspection") has its own six steps
 * (closeoutSteps): 1 Who is here · 2 Checklist (every item answered OK / Issue / N/A and saved on
 * the server) · 3 Findings (one note — the ticket's closing_notes — the "Recommend repairs" and
 * "Recommend a new roof" switches, an optional photo roll; done with a note, a switch on, or
 * "Nothing to add") · 4 Materials (never blocks an inspection: Nothing used is pre-set, a row
 * logged is fine too) · 5 Time (required, as on a repair) · 6 Signature (OPTIONAL: never a gap,
 * the pad says "Optional for an inspection", Complete does not wait for it). Photos are optional
 * everywhere in the inspection flow. Repair, warranty and other keep the seven repair steps
 * (the owner did not say otherwise for scope). Every helper that walks the list takes the
 * service type (default: the repair flow), or reads it off the StepState.
 */

import { inspectionSummary, recommendationText } from "@/lib/inspection";

export type StepId =
  | "crew"
  | "before"
  | "work"
  | "materials"
  | "time"
  | "notes"
  | "signature"
  | "checklist"
  | "findings";
export type StepStatus = "done" | "current" | "locked";

export interface CloseoutStep {
  id: StepId;
  /** 1-based, as the screen says it ("Step 3 of 7"). */
  n: number;
  title: string;
  /** What has to be true for this step to open (the strip's line under a locked step). */
  unlocks: string;
}

export const CLOSEOUT_STEPS: readonly CloseoutStep[] = [
  { id: "crew", n: 1, title: "Who is here", unlocks: "Open from the start" },
  { id: "before", n: 2, title: "Before", unlocks: "Answer who is on the job" },
  { id: "work", n: 3, title: "The work", unlocks: "A repair added, each with its Before photo" },
  {
    id: "materials",
    n: 4,
    title: "Materials",
    unlocks: "What you did and an After photo on every repair",
  },
  { id: "time", n: 5, title: "Time", unlocks: "Materials logged, or Nothing used" },
  { id: "notes", n: 6, title: "Notes", unlocks: "Time on the ticket" },
  { id: "signature", n: 7, title: "Signature", unlocks: "Closing notes written, or skipped" },
];

export const STEP_COUNT = CLOSEOUT_STEPS.length;

/**
 * The inspection flow (owner, Oct 12): the checklist and the findings in place of the repairs.
 * Four steps since Oct 28 (owner: "inspections wouldnt really need the materials step or the who
 * is here step … hide those completely and adjust the step numbers"): no Who is here, no
 * Materials. "Findings" reads "Additional findings" — the checklist usually holds every issue.
 */
export const INSPECTION_STEPS: readonly CloseoutStep[] = [
  { id: "checklist", n: 1, title: "Checklist", unlocks: "Open from the start" },
  { id: "findings", n: 2, title: "Additional findings", unlocks: "The checklist saved" },
  {
    id: "time",
    n: 3,
    title: "Time",
    unlocks: "Findings written, a recommendation, or Nothing to add",
  },
  { id: "signature", n: 4, title: "Signature", unlocks: "Time on the ticket" },
];

export const INSPECTION = "inspection";
export const isInspection = (serviceType: string | null | undefined) => serviceType === INSPECTION;

/** The ordered steps for a ticket of this type: four for an inspection, else the seven repair steps. */
export function closeoutSteps(serviceType?: string | null): readonly CloseoutStep[] {
  return isInspection(serviceType) ? INSPECTION_STEPS : CLOSEOUT_STEPS;
}
/** How many steps the flow has (the headline's "of 4" / "of 7"). */
export const stepCount = (serviceType?: string | null) => closeoutSteps(serviceType).length;

export interface StepRepair {
  id: string;
  resolution_text: string | null;
}
export interface StepPhoto {
  repair_id: string | null;
  role: string;
}

/** What the screen derives from the ticket, its reads and the phone's marks. */
export interface StepState {
  /** Already Done / Invoiced / Closed: every step is done (Complete checks nothing either). */
  finished: boolean;
  crewAnswered: boolean;
  /** "inspection" takes the four-step flow (closeoutSteps); anything else the seven repair steps. */
  serviceType: string;
  repairs: readonly StepRepair[];
  photos: readonly StepPhoto[];
  /** A material logged on the ticket, or the tech pressed "Nothing used on this ticket". */
  materialsTouched: boolean;
  /** Travel + labor hours on the ticket. */
  timeHours: number;
  /** An older ticket's On site stamp: Complete adds its labor itself, so time is not required. */
  onSiteAt: string | null;
  closingNotes: string;
  /**
   * The tech pressed "Skip — nothing to add" on step 6 (owner, Oct 9: "notes on step 6 should
   * be skippable as it is kind of redundant"); a phone mark like "Nothing used" (notesSkippedKey).
   */
  notesSkipped: boolean;
  signaturePath: string | null;
  /** The other technicians on the job (service_jobs.helper_count follows the named crew). */
  crewOthers: number;
  /** Distinct materials with a net count on the ticket (countMaterialItems). */
  materialItems: number;
  /** The "Signed by" box (the draft, like the notes). */
  signedBy: string;
  /**
   * The inspection flow (owner, Oct 12). `checklist`: the visible rows with their answers (the
   * screen's draft, hidden "Recommend repairs" row left out); `checklistSaved`: the server holds
   * a checklist record and the last save did not fail (Oct 28: a save still on its way does not
   * count as unsaved — it must never lock the later steps); `recommendRepairs`: the findings
   * step's answer. All optional so a repair ticket's state needs none of them.
   */
  checklist?: readonly StepChecklistItem[] | undefined;
  checklistSaved?: boolean | undefined;
  recommendRepairs?: boolean | undefined;
  recommendNewRoof?: boolean | undefined;
  /**
   * The pictures on the findings step's roll (Dec 4, 2026). A picture is a finding: before, a
   * picture with no note hid "Nothing to add" (findingsBlank counts pictures) while the step
   * still waited for a note, and the technician could not go on.
   */
  findingsPhotos?: number | undefined;
}
export interface StepChecklistItem {
  status: "ok" | "issue" | "na" | null;
}

/** A ledger row as listServiceJobMaterials returns it: one cell, qty negative = used. */
export interface MaterialLedgerRow {
  screen_id: string;
  row_label: string;
  price_col: string;
  qty: number | string;
}

/**
 * How many distinct materials the ticket used, net of take-backs (a "+" then a "−" is nothing):
 * the "N items logged" summary of step 4 and its header line.
 */
export function countMaterialItems(rows: readonly MaterialLedgerRow[]): number {
  const byCell = new Map<string, number>();
  for (const r of rows) {
    const key = `${r.screen_id}\u0000${r.row_label}\u0000${r.price_col}`;
    byCell.set(key, (byCell.get(key) ?? 0) - Number(r.qty));
  }
  let n = 0;
  for (const v of byCell.values()) if (v > 1e-6) n += 1;
  return n;
}

export function stepOf(id: StepId, serviceType?: string | null): CloseoutStep {
  const s = closeoutSteps(serviceType).find((x) => x.id === id);
  if (!s) throw new Error(`Unknown close-out step: ${id}`);
  return s;
}
export const stepIndex = (id: StepId, serviceType?: string | null) => stepOf(id, serviceType).n - 1;

const hasPhoto = (photos: readonly StepPhoto[], repairId: string, role: string) =>
  photos.some((p) => p.repair_id === repairId && p.role === role);

/** Repairs are required unless the ticket is an inspection (mirrors missingForComplete). */
const repairsSuffice = (s: StepState) => isInspection(s.serviceType) || s.repairs.length > 0;

/** Step 3 of an inspection: a note, a switch on, a picture, or "Nothing to add" pressed. */
const findingsGiven = (s: StepState) =>
  s.closingNotes.trim().length > 0 ||
  s.recommendRepairs === true ||
  s.recommendNewRoof === true ||
  (s.findingsPhotos ?? 0) > 0 ||
  s.notesSkipped;

/**
 * Step 3 has nothing on it yet (owner, Oct 28: the "Nothing to add" link shows only then): no
 * note, neither recommendation, and no picture on the findings roll.
 */
export const findingsBlank = (
  s: Pick<StepState, "closingNotes" | "recommendRepairs" | "recommendNewRoof">,
  photoCount: number,
) =>
  s.closingNotes.trim().length === 0 &&
  s.recommendRepairs !== true &&
  s.recommendNewRoof !== true &&
  photoCount === 0;

/** Whether the ticket's data satisfies the step's rule. */
export function stepDone(id: StepId, s: StepState): boolean {
  if (s.finished) return true;
  switch (id) {
    case "crew":
      return s.crewAnswered;
    // Owner, Oct 26: only a problem needs a status or a note — a row with none reads as OK, so
    // the step is done once the checklist is saved on the server.
    case "checklist":
      return s.checklistSaved !== false;
    case "findings":
      return findingsGiven(s);
    case "before":
      return repairsSuffice(s) && s.repairs.every((r) => hasPhoto(s.photos, r.id, "before"));
    case "work":
      return (
        repairsSuffice(s) &&
        s.repairs.every(
          (r) => !!(r.resolution_text ?? "").trim() && hasPhoto(s.photos, r.id, "after"),
        )
      );
    case "materials":
      // An inspection never waits on materials (owner, Oct 12): Nothing used is pre-set.
      return s.materialsTouched || isInspection(s.serviceType);
    case "time":
      return !!s.onSiteAt || s.timeHours > 0;
    case "notes":
      return s.closingNotes.trim().length > 0 || s.notesSkipped;
    case "signature":
      // Optional on an inspection (owner, Oct 12): the step is never a gap.
      return !!s.signaturePath || isInspection(s.serviceType);
  }
}

/** The first step not done, in the flow's order; null when all are (Complete is ready). */
export function firstOpenStep(s: StepState): StepId | null {
  for (const step of closeoutSteps(s.serviceType)) if (!stepDone(step.id, s)) return step.id;
  return null;
}

/**
 * done: the rule holds. current: the first step that does not. locked: not done, after the
 * current one. A done step is never locked, whatever sits before it (see the header). `open` is
 * the step shown as current — firstOpenStep by default, or the step the tech is on
 * (shownOpenStep), which reads current even once its rule holds, until they press Next step.
 */
export function stepStatus(
  id: StepId,
  s: StepState,
  open: StepId | null = firstOpenStep(s),
): StepStatus {
  if (id === open) return "current";
  if (stepDone(id, s)) return "done";
  return "locked";
}

/** Every step's status, in order (the strip). */
export function stepStatuses(
  s: StepState,
  open: StepId | null = firstOpenStep(s),
): { step: CloseoutStep; status: StepStatus }[] {
  return closeoutSteps(s.serviceType).map((step) => ({
    step,
    status: stepStatus(step.id, s, open),
  }));
}

/** The step after `id` in the flow's order; null after Signature (Complete follows). */
export function nextStep(id: StepId, serviceType?: string | null): StepId | null {
  return closeoutSteps(serviceType)[stepIndex(id, serviceType) + 1]?.id ?? null;
}

/** The button at the foot of the current step's card: "Next step: The work". null on Signature. */
export function nextStepLabel(id: StepId, serviceType?: string | null): string | null {
  const next = nextStep(id, serviceType);
  return next === null ? null : `Next step: ${stepOf(next, serviceType).title}`;
}

/**
 * The step the screen shows as open (owner, Oct 9: "instead of auto swapping to the next step
 * it should have a go to next step button at the bottom"). `onStep` is the step the tech is on —
 * set when the reads settle and moved only by the Next step button (or the bar's Finish step N);
 * it is never moved by the data, so a step whose rule holds stays current, expanded, the next
 * card still locked, until they press Next. Two exceptions: with no `onStep` yet the real open
 * step shows; and when the data moved back BEHIND `onStep` (a Before photo deleted while on the
 * notes) the real open step shows, so what must be fixed is the current card. Every step done
 * (`open` null) with an `onStep`: that step stays shown, the bar says Complete.
 */
export function shownOpenStep(
  open: StepId | null,
  onStep: StepId | null,
  serviceType?: string | null,
): StepId | null {
  if (onStep === null) return open;
  if (open !== null && stepIndex(open, serviceType) < stepIndex(onStep, serviceType)) return open;
  return onStep;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What a step still needs before Next step enables, in the words of the step — null once its
 * rule (stepDone) holds. Says the thing the tech must do on THIS step, not the rule: "Take the
 * Before photo on 2 repairs", "Log a material or mark Nothing used". The Time line names the two
 * buttons because the prefilled Travel estimate counts only once "Add travel" is pressed.
 */
export function stepMissing(id: StepId, s: StepState): string | null {
  if (stepDone(id, s)) return null;
  switch (id) {
    case "crew":
      return "Answer who is on the job";
    case "checklist":
      return "Save the checklist (flag only what has a problem)";
    case "findings":
      return "Write what you found, pick a recommendation, or press Nothing to add";
    case "before": {
      if (!repairsSuffice(s)) return "Add at least one repair";
      const n = s.repairs.filter((r) => !hasPhoto(s.photos, r.id, "before")).length;
      return `Take the Before photo on ${plural(n, "repair")}`;
    }
    case "work": {
      if (!repairsSuffice(s)) return "Add at least one repair (step 2)";
      const noText = s.repairs.filter((r) => !(r.resolution_text ?? "").trim());
      const noPhoto = s.repairs.filter((r) => !hasPhoto(s.photos, r.id, "after"));
      const both = noText.length === noPhoto.length && noText.every((r) => noPhoto.includes(r));
      if (both)
        return `Say what you did and take the After photo on ${plural(noText.length, "repair")}`;
      if (noText.length === 0) return `Take the After photo on ${plural(noPhoto.length, "repair")}`;
      if (noPhoto.length === 0) return `Say what you did on ${plural(noText.length, "repair")}`;
      return `Say what you did on ${plural(noText.length, "repair")} and take the After photo on ${plural(noPhoto.length, "repair")}`;
    }
    case "materials":
      return "Log a material or mark Nothing used";
    case "time":
      return "Add the time (Add travel, or Add time)";
    case "notes":
      return "Type a note or press Skip";
    case "signature":
      return "Get the customer's signature";
  }
}

/** The strip's header: "Step 3 of 7 · The work" ("of 4" on an inspection), or that all are done. */
export function stepHeadline(open: StepId | null, serviceType?: string | null): string {
  const count = stepCount(serviceType);
  if (open === null) return `All ${count} steps done — press Complete`;
  const s = stepOf(open, serviceType);
  return `Step ${s.n} of ${count} · ${s.title}`;
}

/** The muted line in a locked step's place: what to finish first (the step open now). */
export function lockedLine(open: StepId | null, serviceType?: string | null): string {
  if (open === null) return "Locked";
  const s = stepOf(open, serviceType);
  return `Locked — finish step ${s.n}: ${s.title} first`;
}

/** Hours as the Time section prints them: "3.5 h", "0.25 h", "8 h". */
const hoursText = (h: number) => `${Number(h.toFixed(2))} h`;

/** The closing notes cut to one line for the folded step. */
export const SUMMARY_NOTES_CHARS = 80;

/**
 * The one line a done step folds to (owner, Oct 9: "can we have each step minimize after
 * completion"): what the tech answered, in the words of the step, so they can tell at a glance
 * whether to press Edit. Says what is true of the data even on a finished ticket (where every
 * step reads done): "No repairs", "Nothing used", "No time", "No notes", "Not signed".
 */
export function stepSummary(id: StepId, s: StepState): string {
  switch (id) {
    case "crew":
      return s.crewOthers > 0
        ? `With ${s.crewOthers} ${s.crewOthers === 1 ? "other" : "others"}`
        : "Alone";
    case "checklist":
      return inspectionSummary(s.checklist ?? []);
    case "findings": {
      const t = s.closingNotes.trim().replace(/\s+/g, " ");
      if (t)
        return t.length > SUMMARY_NOTES_CHARS ? `${t.slice(0, SUMMARY_NOTES_CHARS).trimEnd()}…` : t;
      const rec = recommendationText({
        recommend_repairs: s.recommendRepairs === true,
        recommend_new_roof: s.recommendNewRoof === true,
      });
      if (rec) return `Recommends ${rec}`;
      return s.notesSkipped ? "Nothing to add" : "No additional findings";
    }
    case "before": {
      const n = s.repairs.length;
      if (n === 0) return s.serviceType === "inspection" ? "Inspection — no repairs" : "No repairs";
      return `${n} ${n === 1 ? "repair" : "repairs"}, Before ${n === 1 ? "photo" : "photos"} taken`;
    }
    case "work": {
      const n = s.repairs.length;
      if (n === 0) return s.serviceType === "inspection" ? "Inspection — no repairs" : "No repairs";
      const done = s.repairs.filter(
        (r) => !!(r.resolution_text ?? "").trim() && hasPhoto(s.photos, r.id, "after"),
      ).length;
      return `${done} of ${n} with what you did and an After photo`;
    }
    case "materials":
      return s.materialItems > 0
        ? `${s.materialItems} ${s.materialItems === 1 ? "item" : "items"} logged`
        : s.materialsTouched
          ? "Nothing used"
          : "No materials";
    case "time":
      if (s.timeHours > 0) return hoursText(s.timeHours);
      return s.onSiteAt ? "Labor from the On site stamp" : "No time";
    case "notes": {
      const t = s.closingNotes.trim().replace(/\s+/g, " ");
      if (!t) return s.notesSkipped ? "Skipped" : "No notes";
      return t.length > SUMMARY_NOTES_CHARS ? `${t.slice(0, SUMMARY_NOTES_CHARS).trimEnd()}…` : t;
    }
    case "signature": {
      if (!s.signaturePath) return "Not signed";
      const by = s.signedBy.trim();
      return by ? `Signed by ${by}` : "Signed";
    }
  }
}

/** The sticky bar's label while a step before Signature is still open. */
export function finishStepLabel(open: StepId, serviceType?: string | null): string {
  const s = stepOf(open, serviceType);
  return `Finish step ${s.n}: ${s.title}`;
}

/**
 * Where the "Nothing used on this ticket" mark lives: localStorage per ticket, like the text
 * draft (bid-o-matic:closeout:<id>), because the ticket has no column for it — it records
 * nothing on the server and only marks step 4 done on this phone (owner, Oct 9).
 */
export const nothingUsedKey = (jobId: string) => `bid-o-matic:closeout-nothing-used:${jobId}`;
/**
 * Where step 6's "Skip — nothing to add" mark lives (owner, Oct 9: the notes are "kind of
 * redundant" after What was wrong / What you did): the same per-ticket localStorage, cleared
 * on Complete like the rest; it records nothing on the server. The inspection flow's Findings
 * step uses the same mark for its "Nothing to add" (owner, Oct 12).
 */
export const notesSkippedKey = (jobId: string) => `bid-o-matic:closeout-notes-skipped:${jobId}`;
