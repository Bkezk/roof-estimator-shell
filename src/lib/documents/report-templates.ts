/**
 * The two templates the ticket's one-tap report buttons use (owner, Dec 2, 2026, of the audit's
 * dead ends: "14 go").
 *
 * "Inspection report" and "Care plan report" on a ticket find their template by its name among
 * the ticket templates. Deleting one on Setup › Documents broke the button on every ticket (a
 * shipped template the office removed is never seeded again), and renaming one made the site
 * seed the shipped one again, so the button silently used that instead of the office's own
 * edited copy. Both are refused now, on the screen and on the server, with one sentence that
 * says why and what can be done instead. Its pages, description and options change freely.
 *
 * Renaming is refused rather than followed: following a rename would need a mark on the row
 * that says "this is the button's template", which the table does not have.
 *
 * Pure: no screen and no database.
 */
import { CARE_PLAN_REPORT_TEMPLATE, INSPECTION_REPORT_TEMPLATE } from "./defaults";

const REPORT_NAMES: readonly string[] = [INSPECTION_REPORT_TEMPLATE, CARE_PLAN_REPORT_TEMPLATE];

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/**
 * The button this template belongs to ("Inspection report" / "Care plan report"), or null. The
 * buttons look among ticket templates, by name, case and outer spaces aside: so does this.
 */
export function reportButtonOf(t: {
  kind?: string | null | undefined;
  name?: string | null | undefined;
}): string | null {
  if (t.kind !== "ticket") return null;
  return REPORT_NAMES.find((n) => norm(n) === norm(t.name)) ?? null;
}

/** Why this template is not deleted, or null when it may be. */
export function templateDeleteRefusal(t: {
  kind?: string | null | undefined;
  name?: string | null | undefined;
}): string | null {
  const button = reportButtonOf(t);
  return button
    ? `The ${button} button on every ticket uses this template, so it cannot be deleted. Change its pages instead.`
    : null;
}

/**
 * Why this template is not renamed, or null when the name is the same or it may be. `next` is
 * the name being saved; a change of case or outer spaces is not a rename the button notices.
 */
export function templateRenameRefusal(
  saved: { kind?: string | null | undefined; name?: string | null | undefined },
  next: string | null | undefined,
): string | null {
  const button = reportButtonOf(saved);
  if (!button || norm(next) === norm(saved.name)) return null;
  return `The ${button} button on every ticket finds this template by its name, so it cannot be renamed. Change its pages instead.`;
}

/** The one line the template's editor shows under its description, or null. */
export function reportTemplateNote(t: {
  kind?: string | null | undefined;
  name?: string | null | undefined;
}): string | null {
  const button = reportButtonOf(t);
  return button
    ? `The ${button} button on every ticket uses this template. Its name cannot be changed and it cannot be deleted.`
    : null;
}

/**
 * What a report button says on a database where its template is already gone: what happened and
 * what to do, in words an office person can follow.
 */
export const noReportTemplate = (name: string): string =>
  `There is no "${name}" template: it was deleted. On Setup › Documents, pick Ticket document, press New template and name it "${name}". This button uses it from then on.`;
