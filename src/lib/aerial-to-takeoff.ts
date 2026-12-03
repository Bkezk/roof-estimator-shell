/**
 * "Open as takeoff" on a ticket's Aerial (owner, Dec 2, 2026). Technicians measure on the
 * ticket (./aerial-measure.ts) because the takeoff opens the bids; the office opens the ticket's
 * Aerial as a takeoff with everything already in it:
 *
 * - the picture: the ticket's imagery alone, at the ticket's zoom, widened so every mark is on it;
 * - every Text as the takeoff's own Text object (owner, Dec 3: "build the text too"): the same
 *   words, in the ticket's colour, at the ticket's size, where the ticket shows them, and
 *   movable, retypable and deletable there (src/lib/takeoff/text.ts);
 * - every Tag as the takeoff's own Deficiency pin, its label the name and its note kept (owner,
 *   Dec 3: "go with deficiency"): movable and editable there, never counted, never on the bid,
 *   listed on the marked-up PDF's Deficiencies page. A deficiency is always red in the takeoff;
 * - every Area as a takeoff area, every Line as a takeoff line of the same role (a parapet's
 *   height kept), every Count as a takeoff penetration of the same role with its sizes. Each is
 *   made by the takeoff's own `buildObject`, so it is named, coloured and edged exactly as one
 *   drawn in the takeoff; a Line or a Count the technician named keeps that name.
 *
 * Points are the picture's own pixels (`project` onto the widened view), and the page is scaled
 * from the imagery as "New takeoff › Satellite picture" is (src/lib/takeoff/aerial-scale.ts).
 * A Line drawn on an Area's corners lands on that Area's side exactly, so the takeoff tags the
 * side (src/lib/takeoff/side-tags.ts). The ticket's own markup is not changed. Pure.
 */
import {
  MIN_VIEW_ZOOM,
  lngLatToWorld,
  project,
  worldToLngLat,
  type AerialView,
  type LngLat,
} from "@/lib/aerial-geo";
import { colorHex, type Annotation } from "@/lib/aerial-markup";
import { aerialPageScale } from "@/lib/takeoff/aerial-scale";
import { syncSideTags } from "@/lib/takeoff/side-tags";
import type { CountAttrs, LinearAttrs, PagePoint, TakeoffObject } from "@/lib/takeoff/model";
import { buildObject } from "@/components/takeoff/shapes";

/** The ticket draws its text bold at 20 px on the picture (aerial-markup.tsx); the takeoff's
 * picture is the same pixels, so the words come across at the same size. */
export const TICKET_TEXT_SIZE = 20;

/** The widest or tallest the picture is made (px); past it the zoom steps out one level. */
export const TAKEOFF_PICTURE_MAX = 4000;
/** Room kept around the marks (px). */
export const TAKEOFF_PICTURE_PAD = 48;

/** Every lng/lat a mark sits on. */
function markPoints(a: Annotation): LngLat[] {
  return "points" in a ? a.points : [a.at];
}

/**
 * The view the takeoff's picture is made from: the ticket's view at its own zoom, grown to take
 * in every mark with a margin. A picture that would pass TAKEOFF_PICTURE_MAX steps out a zoom
 * level (never below MIN_VIEW_ZOOM).
 */
export function takeoffViewFor(view: AerialView, annotations: readonly Annotation[]): AerialView {
  for (let zoom = view.zoom; ; zoom--) {
    const [cx, cy] = lngLatToWorld(view.center[0], view.center[1], zoom);
    const k = 2 ** (zoom - view.zoom);
    const w = view.width * k;
    const h = view.height * k;
    let x0 = cx - w / 2;
    let y0 = cy - h / 2;
    let x1 = cx + w / 2;
    let y1 = cy + h / 2;
    for (const a of annotations)
      for (const [lng, lat] of markPoints(a)) {
        const [x, y] = lngLatToWorld(lng, lat, zoom);
        x0 = Math.min(x0, x - TAKEOFF_PICTURE_PAD);
        y0 = Math.min(y0, y - TAKEOFF_PICTURE_PAD);
        x1 = Math.max(x1, x + TAKEOFF_PICTURE_PAD);
        y1 = Math.max(y1, y + TAKEOFF_PICTURE_PAD);
      }
    const width = Math.ceil(x1 - x0);
    const height = Math.ceil(y1 - y0);
    if ((width <= TAKEOFF_PICTURE_MAX && height <= TAKEOFF_PICTURE_MAX) || zoom <= MIN_VIEW_ZOOM)
      return {
        center: worldToLngLat(x0 + width / 2, y0 + height / 2, zoom),
        zoom,
        width,
        height,
      };
  }
}

/** How many of each the takeoff gets (said when it opens). */
export interface TakeoffCarried {
  areas: number;
  lines: number;
  counts: number;
  tags: number;
  texts: number;
}

/**
 * The takeoff objects for a ticket's marks on `view` (the takeoff's picture view): areas, Lines
 * Counts, Tags (as Deficiency pins) and Text, in the order drawn, ids `ticket-<mark id>`. The
 * old freehand marks from before Oct 1 are not carried.
 */
export function takeoffObjectsFrom(
  view: AerialView,
  annotations: readonly Annotation[],
): { objects: TakeoffObject[]; carried: TakeoffCarried } {
  const scale = aerialPageScale(view);
  const at = (p: LngLat): PagePoint => {
    const [x, y] = project(view, p);
    return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
  };
  const objects: TakeoffObject[] = [];
  const carried: TakeoffCarried = { areas: 0, lines: 0, counts: 0, tags: 0, texts: 0 };
  for (const a of annotations) {
    const id = `ticket-${a.id}`;
    if (a.kind === "area") {
      objects.push(buildObject("area", id, 0, a.points.map(at), objects, {}, scale));
      carried.areas++;
    } else if (a.kind === "run") {
      const o = buildObject("linear", id, 0, a.points.map(at), objects, {}, scale, {
        linear: a.role,
        ...(a.role === "parapet" && a.heightIn ? { heightIn: a.heightIn } : {}),
      });
      if (o.kind === "linear" && a.label) o.attrs = { ...o.attrs, name: a.label } as LinearAttrs;
      objects.push(o);
      carried.lines++;
    } else if (a.kind === "count") {
      const o = buildObject("count", id, 0, [at(a.at)], objects, {}, scale, { count: a.role });
      if (o.kind === "count") {
        const attrs: CountAttrs = { ...o.attrs };
        if (a.label) attrs.name = a.label;
        if ((a.role === "pipe" || a.role === "drain") && a.sizeIn) attrs.sizeIn = a.sizeIn;
        if (a.role === "curb") {
          if (a.widthIn) attrs.widthIn = a.widthIn;
          if (a.lengthIn) attrs.lengthIn = a.lengthIn;
          if (a.heightIn) attrs.heightIn = a.heightIn;
        }
        o.attrs = attrs;
      }
      objects.push(o);
      carried.counts++;
    } else if (a.kind === "pin") {
      const o = buildObject("count", id, 0, [at(a.at)], objects, {}, scale, {
        count: "deficiency",
      });
      if (o.kind === "count") {
        const attrs: CountAttrs = { ...o.attrs, name: a.label };
        if (a.note) attrs.note = a.note;
        o.attrs = attrs;
      }
      objects.push(o);
      carried.tags++;
    } else if (a.kind === "text") {
      const o = buildObject("text", id, 0, [at(a.at)], objects, {}, scale, {
        text: a.text,
        textSize: TICKET_TEXT_SIZE,
      });
      o.color = colorHex(a.color);
      objects.push(o);
      carried.texts++;
    }
  }
  return { objects: syncSideTags(objects), carried };
}

/** The takeoff's name: "Ticket #6061 · Acme Plaza" (the customer, else the address). */
export function takeoffNameForTicket(job: {
  number: number;
  customer_name?: string | null;
  site_address?: string | null;
}): string {
  const who = (job.customer_name ?? "").trim() || (job.site_address ?? "").trim();
  return `Ticket #${job.number}${who ? ` · ${who}` : ""}`.slice(0, 200);
}

/** What the takeoff says it was given: "2 areas, 4 lines and 6 counts came from the ticket." */
export function carriedLine(c: TakeoffCarried): string {
  const parts = [
    c.areas ? `${c.areas} ${c.areas === 1 ? "area" : "areas"}` : null,
    c.lines ? `${c.lines} ${c.lines === 1 ? "line" : "lines"}` : null,
    c.counts ? `${c.counts} ${c.counts === 1 ? "penetration" : "penetrations"}` : null,
    c.tags ? `${c.tags} ${c.tags === 1 ? "issue" : "issues"}` : null,
    c.texts ? `${c.texts} ${c.texts === 1 ? "text" : "texts"}` : null,
  ].filter((p): p is string => !!p);
  if (!parts.length) return "The ticket's picture is in the takeoff. Nothing was measured on it.";
  const list =
    parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return `${list} came from the ticket.`;
}

/** The button's words and who sees it. */
export const OPEN_AS_TAKEOFF = "Open as takeoff";
export const OPEN_AS_TAKEOFF_HELP =
  "Makes a takeoff from this picture with every area, line, penetration, issue and text in it. The ticket's markup stays as it is.";
