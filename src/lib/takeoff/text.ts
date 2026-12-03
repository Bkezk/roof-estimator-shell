/**
 * Text on a takeoff (owner, Dec 3, 2026: "build the text too ... just be thorough and ensure
 * it's done properly"). A text object is words on the plan: one anchor point (the left middle of
 * the words, as the ticket's Aerial draws its text), its words, a colour and a size in page px at
 * zoom 1, so it grows and shrinks with the plan like every other object. It is never a quantity.
 *
 * Pure (no React, no I/O): the default size, the size a new text takes at the zoom it is placed
 * at, the Smaller / Bigger steps, how the typed words are cleaned, what finishing a text box
 * does (make, change, remove or nothing), and the box the words fill (for clicking them, the
 * selection outline and keeping the printed labels off them).
 */
import type { PagePoint, TakeoffObject, TextAttrs } from "./model";

/** A text's size when none is saved (page px at zoom 1): the ticket's Aerial draws its at 20. */
export const TEXT_DEFAULT_SIZE = 20;
/** The smallest and largest size a text can take (page px at zoom 1). */
export const TEXT_MIN_SIZE = 4;
export const TEXT_MAX_SIZE = 1000;
/** The longest a text's words can be (characters). A ticket's text is up to 80. */
export const TEXT_MAX = 200;
/** How big a new text looks on screen when it is placed (screen px), at any zoom. */
export const TEXT_SCREEN_PX = 20;
/** Smaller / Bigger change the size by this factor. */
export const TEXT_SIZE_STEP = 1.25;
/** About how wide one bold character is, as a share of the font size (no measuring in SVG). */
export const TEXT_CHAR_EM = 0.62;
/** The dark outline round the letters, as a share of the font size (the ticket: 4 at 20). */
export const TEXT_HALO_EM = 0.2;
/** The halo's colour (the ticket's). */
export const TEXT_HALO = "rgba(0,0,0,0.85)";

/**
 * The colours a text can be given on its card: the four new texts cycle through
 * (OBJECT_COLORS.text in ./model.ts), then white. Each reads on the dark halo.
 */
export const TEXT_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#facc15", label: "Yellow" },
  { hex: "#ef4444", label: "Red" },
  { hex: "#3b82f6", label: "Blue" },
  { hex: "#22c55e", label: "Green" },
  { hex: "#ffffff", label: "White" },
];

export type TextObject = Extract<TakeoffObject, { kind: "text" }>;

export const isTextObject = (o: TakeoffObject | null | undefined): o is TextObject =>
  o?.kind === "text";

const clampSize = (n: number) =>
  Math.min(TEXT_MAX_SIZE, Math.max(TEXT_MIN_SIZE, Math.round(n * 10) / 10));

/** A text's font size in page px (the default when none is saved or the saved one is bad). */
export function textSize(attrs: Pick<TextAttrs, "size">): number {
  const s = attrs.size;
  return typeof s === "number" && Number.isFinite(s) && s > 0 ? clampSize(s) : TEXT_DEFAULT_SIZE;
}

/**
 * The size a new text takes when placed at `zoom`: TEXT_SCREEN_PX on screen, whatever the
 * zoom (a whole plan sheet fitted on screen and an aerial picture zoomed in both get readable
 * words), rounded to a whole page px.
 */
export function textSizeForZoom(zoom: number): number {
  if (!(zoom > 0) || !Number.isFinite(zoom)) return TEXT_DEFAULT_SIZE;
  return Math.min(TEXT_MAX_SIZE, Math.max(TEXT_MIN_SIZE, Math.round(TEXT_SCREEN_PX / zoom)));
}

/** One Smaller (-1) or Bigger (+1) step from `size`, kept inside the limits. */
export function stepTextSize(size: number, dir: -1 | 1): number {
  return clampSize(dir > 0 ? size * TEXT_SIZE_STEP : size / TEXT_SIZE_STEP);
}

/** The words as kept: one line (line breaks and tabs become spaces), trimmed, at most TEXT_MAX. */
export function cleanText(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, TEXT_MAX)
    .trim();
}

/**
 * What finishing a text box does: a new one (`id` null) with words is made, without words
 * nothing is kept; an existing one with new words is changed, with the same words nothing
 * happens, and emptied it is removed (an empty text would be invisible on the plan).
 */
export type TextFinish =
  | { kind: "create"; text: string }
  | { kind: "update"; id: string; text: string }
  | { kind: "remove"; id: string }
  | { kind: "none" };
export function textFinish(
  draft: { id: string | null; value: string },
  before?: string,
): TextFinish {
  const text = cleanText(draft.value);
  if (draft.id === null) return text ? { kind: "create", text } : { kind: "none" };
  if (!text) return { kind: "remove", id: draft.id };
  return text === (before ?? "").trim() ? { kind: "none" } : { kind: "update", id: draft.id, text };
}

/**
 * The box the words fill, in page px: from the anchor (left middle) to the right, an estimated
 * TEXT_CHAR_EM × size per character (at least one em wide), 1.3 × size tall, centred on the
 * anchor's height.
 */
export function textBox(
  anchor: PagePoint,
  text: string,
  size: number,
): { x: number; y: number; w: number; h: number } {
  const w = Math.max(size, text.length * size * TEXT_CHAR_EM);
  const h = size * 1.3;
  return { x: anchor[0], y: anchor[1] - h / 2, w, h };
}

/** A text object's box (its anchor, words and size). */
export function textObjectBox(o: TextObject): { x: number; y: number; w: number; h: number } {
  return textBox(o.points[0] ?? [0, 0], o.attrs.text, textSize(o.attrs));
}

/**
 * The typing box's font size on screen (a mouse types right on the plan): the words' own size at
 * this zoom, kept readable (14 to 96 px).
 */
export const inlineFontPx = (size: number, zoom: number): number =>
  Math.min(96, Math.max(14, Math.round(size * zoom)));

/** The typing box's width (ch): the words plus room for the next letter, at least 6. */
export const inlineWidthCh = (value: string): number => Math.max(6, value.length + 2);

/** Short words for a list row: the first `max` characters, with "…" when cut. */
export function textPreview(text: string, max = 24): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
