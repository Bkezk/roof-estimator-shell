/**
 * The one-tap "Inspection report" (phase 2; owner, Oct 26): what the button generates with, and
 * how it finds its template. Pure; the button is components/documents/inspection-report-button.tsx.
 */
import { INSPECTION_REPORT_TEMPLATE } from "./defaults";
import { DEFAULT_OPTIONS, type DocOptions } from "./model";
import { noReportTemplate } from "./report-templates";

/**
 * What an inspection report is generated with: pictures and their marks, no prices, the findings
 * split into one Checklist item per flagged item with a gap between them (not one per page — the
 * owner's toggle, Oct 28, off until ticked on the document).
 */
export const INSPECTION_REPORT_OPTIONS: DocOptions = {
  ...DEFAULT_OPTIONS,
  prices: "none",
  photos: true,
  marks: true,
  itemPerPage: false,
};

/** The template the button uses, by name (case does not matter), or null when the install lacks it. */
export function findInspectionTemplate<T extends { name: string; kind: string }>(
  templates: readonly T[],
): T | null {
  const want = INSPECTION_REPORT_TEMPLATE.toLowerCase();
  return templates.find((t) => t.kind === "ticket" && t.name.trim().toLowerCase() === want) ?? null;
}

/**
 * The message when a database has no such template (the office deleted it before Dec 2, 2026;
 * since then the delete is refused: report-templates.ts). It says what to do.
 */
export const NO_INSPECTION_TEMPLATE = noReportTemplate(INSPECTION_REPORT_TEMPLATE);
