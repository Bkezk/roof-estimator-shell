/**
 * Measuring on a ticket's Aerial (owner, Dec 2, 2026). Technicians do not have the takeoff (it
 * opens the bids), so the ticket's Aerial gets the takeoff's measuring choices: a Line along an
 * edge with the takeoff's own line roles (a parapet wall takes its height), and a Count for a
 * curb, drain, pipe, vent, scupper or other spot with its sizes. The office opens it as a takeoff
 * with every one already filled in (./aerial-to-takeoff.ts). "It should be on every ticket, it
 * doesn't need to notify anyone it just needs to be visually seen."
 *
 * The roles are the takeoff's own (src/lib/takeoff/model.ts), so nothing is translated on the
 * way. A deficiency is the takeoff's tagged problem: on the ticket that is a Tag, so it is not a
 * Count here. Every number box starts blank; blank means not measured.
 *
 * Pure: the words, the role lists and the form's rules. No screen.
 */
import {
  COUNT_ROLE_LABELS,
  LINEAR_ROLES,
  LINEAR_ROLE_LABELS,
  PIPE_SIZE_PICKS,
  type CountRole,
  type LinearRole,
} from "@/lib/takeoff/model";

/** The Line roles: the takeoff's line roles, in its order. */
export const MEASURE_LINE_ROLES = LINEAR_ROLES;
export type MeasureLineRole = LinearRole;

/** The Count roles: the takeoff's penetrations, less the deficiency (a Tag on the ticket). */
export const MEASURE_COUNT_ROLES = ["drain", "pipe", "vent", "curb", "scupper", "other"] as const;
export type MeasureCountRole = (typeof MEASURE_COUNT_ROLES)[number] & CountRole;

/** A technician's own name for a Line or a Count. */
export const MEASURE_LABEL_MAX = 40;
/** The largest size in inches a box takes (50 ft). */
export const MEASURE_INCHES_MAX = 600;

/** The quick picks under a pipe's size (the takeoff's own). */
export const PIPE_PICKS = PIPE_SIZE_PICKS;

/** A role's short word on the picture: "Parapet", "Gutter". */
export const LINE_SHORT: Record<MeasureLineRole, string> = {
  parapet: "Parapet",
  gutter: "Gutter",
  expansion_joint: "Expansion joint",
  walkway: "Walkway pad",
  other: "Line",
};
/** A Line role's button: the takeoff's words. */
export const LINE_ROLE_WORDS: Record<MeasureLineRole, string> = LINEAR_ROLE_LABELS;
/** A Count role's button: the takeoff's words. */
export const COUNT_ROLE_WORDS: Record<MeasureCountRole, string> = {
  drain: COUNT_ROLE_LABELS.drain,
  pipe: COUNT_ROLE_LABELS.pipe,
  vent: COUNT_ROLE_LABELS.vent,
  curb: COUNT_ROLE_LABELS.curb,
  scupper: COUNT_ROLE_LABELS.scupper,
  other: COUNT_ROLE_LABELS.other,
};
/** The letter in a Count's dot. */
export const COUNT_LETTERS: Record<MeasureCountRole, string> = {
  drain: "D",
  pipe: "P",
  vent: "V",
  curb: "C",
  scupper: "S",
  other: "O",
};
export const countLetter = (role: MeasureCountRole): string => COUNT_LETTERS[role];

/** "120 ft" (whole feet, as the area's sq ft are whole). */
export const feetLabel = (ft: number): string => `${Math.round(ft).toLocaleString("en-US")} ft`;

/** A size as typed back: 26, 26.5. */
const inch = (n: number): string => String(Math.round(n * 100) / 100);

interface RunLike {
  role: MeasureLineRole;
  heightIn?: number | undefined;
  label?: string | undefined;
}
interface CountLike {
  role: MeasureCountRole;
  sizeIn?: number | undefined;
  widthIn?: number | undefined;
  lengthIn?: number | undefined;
  heightIn?: number | undefined;
  label?: string | undefined;
}

/** A Line's name in the lists and the takeoff: its own label, or "Parapet wall 2". */
export const runName = (m: RunLike, n: number): string =>
  m.label?.trim() || `${LINE_ROLE_WORDS[m.role]}${n > 0 ? ` ${n}` : ""}`;

/** A Line's name on the picture: its own label, or "Parapet". */
export const runShort = (m: RunLike): string => m.label?.trim() || LINE_SHORT[m.role];

/** A Line's detail: "120 ft, 36 in high"; a wall with no height says so. */
export function runDetail(m: RunLike, ft: number): string {
  const len = feetLabel(ft);
  if (m.role !== "parapet") return len;
  return m.heightIn ? `${len}, ${inch(m.heightIn)} in high` : `${len}, height not measured`;
}

/** A Count's name: its own label, or "Curb 3". */
export const countName = (m: CountLike, n: number): string =>
  m.label?.trim() || `${COUNT_ROLE_WORDS[m.role]}${n > 0 ? ` ${n}` : ""}`;

/** A Count's sizes in words: "26 × 26 in, 12 in high", "4 in", or "" when none apply. */
export function countDetail(m: CountLike): string {
  if (m.role === "curb") {
    const parts: string[] = [];
    if (m.widthIn && m.lengthIn) parts.push(`${inch(m.widthIn)} × ${inch(m.lengthIn)} in`);
    else if (m.widthIn || m.lengthIn) parts.push(`${inch((m.widthIn ?? m.lengthIn)!)} in one side`);
    if (m.heightIn) parts.push(`${inch(m.heightIn)} in high`);
    return parts.length ? parts.join(", ") : "size not measured";
  }
  if (m.role === "pipe" || m.role === "drain") return m.sizeIn ? `${inch(m.sizeIn)} in` : "";
  return "";
}

/** Which number boxes a role asks for. */
export type MeasureField = "heightIn" | "sizeIn" | "widthIn" | "lengthIn";
export function fieldsFor(kind: "run", role: MeasureLineRole): MeasureField[];
export function fieldsFor(kind: "count", role: MeasureCountRole): MeasureField[];
export function fieldsFor(
  kind: "run" | "count",
  role: MeasureLineRole | MeasureCountRole,
): MeasureField[] {
  if (kind === "run") return role === "parapet" ? ["heightIn"] : [];
  if (role === "curb") return ["widthIn", "lengthIn", "heightIn"];
  if (role === "pipe" || role === "drain") return ["sizeIn"];
  return [];
}

/** A number box's name on the form. */
export const FIELD_WORDS: Record<MeasureField, string> = {
  heightIn: "Height (in)",
  sizeIn: "Size (in)",
  widthIn: "Width (in)",
  lengthIn: "Length (in)",
};
/** A curb's height box says what it is in the bid. */
export const CURB_HEIGHT_WORDS = "Height above the roof (in)";

/**
 * A number box read: blank is "not measured" (undefined); a number above 0 and at most
 * MEASURE_INCHES_MAX is the size; anything else is a problem to say.
 */
export function readInches(text: string): number | undefined | { problem: string } {
  const t = text.trim();
  if (!t) return undefined;
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return { problem: "Type a size above 0, or leave it blank." };
  if (n > MEASURE_INCHES_MAX) return { problem: `Sizes go up to ${MEASURE_INCHES_MAX} in.` };
  return Math.round(n * 100) / 100;
}

/** What the form holds: the role, the boxes as typed, the label. */
export interface MeasureFormState {
  role: string;
  boxes: Partial<Record<MeasureField, string>>;
  label: string;
}

/**
 * The form read into a mark's fields (only the boxes its role asks for, no undefined keys), or
 * the first problem to say.
 */
export function measureFields(
  kind: "run" | "count",
  f: MeasureFormState,
): { fields: Record<string, number | string>; problem: null } | { fields: null; problem: string } {
  const fields: Record<string, number | string> = {};
  const role = f.role as MeasureLineRole & MeasureCountRole;
  for (const k of kind === "run" ? fieldsFor("run", role) : fieldsFor("count", role)) {
    const v = readInches(f.boxes[k] ?? "");
    if (v && typeof v === "object") return { fields: null, problem: v.problem };
    if (v !== undefined) fields[k] = v;
  }
  const label = f.label.trim().slice(0, MEASURE_LABEL_MAX);
  if (label) fields["label"] = label;
  return { fields, problem: null };
}

/** The hint under the toolbar while the Line tool is on. */
export const LINE_HINT =
  "Tap along the edge. Tap the last point again, double-tap or press Finish to end. A tap near a corner joins it.";
/** The hint under the toolbar while the Count tool is on. */
export const COUNT_HINT = "Tap each curb, drain, pipe, vent or scupper, then pick what it is.";

/** The hint under the toolbar while the Move tool is on (Dec 3, 2026). */
export const MOVE_HINT =
  "Drag an issue, text or penetration to move it. Drag anywhere else to move the picture.";
