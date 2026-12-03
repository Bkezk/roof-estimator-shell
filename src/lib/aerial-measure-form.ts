/**
 * A Line or a Count being named on a ticket's Aerial (owner, Dec 2, 2026): what its form holds,
 * where the form opens, and a saved mark's form. Pure; the form is
 * src/components/service/aerial-measure-ui.tsx.
 */
import type { LngLat } from "@/lib/aerial-geo";
import type { CountMark, RunMark } from "@/lib/aerial-markup";
import type { MeasureField, MeasureFormState } from "@/lib/aerial-measure";

/** A Line or a Count being named: a new one (no `editId`) or one being changed. */
export type MeasurePending =
  | { kind: "run"; points: LngLat[]; editId?: string; form: MeasureFormState }
  | { kind: "count"; at: LngLat; editId?: string; form: MeasureFormState };

/** Where the form opens beside: a Count's dot, or the end of a Line. */
export const pendingSpot = (m: MeasurePending): LngLat =>
  m.kind === "count" ? m.at : m.points[m.points.length - 1]!;

/** A form filled from a saved mark (its boxes as text). */
export function formFromMark(m: RunMark | CountMark): MeasureFormState {
  const boxes: Partial<Record<MeasureField, string>> = {};
  for (const k of ["heightIn", "sizeIn", "widthIn", "lengthIn"] as const) {
    const v = (m as Partial<Record<MeasureField, number>>)[k];
    if (typeof v === "number") boxes[k] = String(v);
  }
  return { role: m.role, boxes, label: m.label ?? "" };
}
