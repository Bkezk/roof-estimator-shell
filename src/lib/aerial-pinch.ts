/**
 * Pinch to zoom on a ticket's Aerial picture (owner, Dec 3, 2026: "you also need to be able to
 * zoom by pinching on the iphone and ipad"). The picture's zoom is a whole imagery level (each
 * level doubles it), so a pinch is shown stretched while the fingers are down and lands on the
 * nearest level when they lift, with the spot that was between the fingers kept under them.
 *
 * Two fingers never draw: the first finger's tap on a Tag, Text, Count or Line waits for its lift
 * (a second finger makes it a pinch instead), and an Area press in progress is dropped.
 *
 * Pure: the arithmetic. The fingers are read in `Stage` (src/components/service/aerial-markup.tsx).
 */
import {
  MAX_VIEW_ZOOM,
  MIN_VIEW_ZOOM,
  lngLatToWorld,
  unproject,
  worldToLngLat,
  type AerialView,
} from "@/lib/aerial-geo";

type Pt = [number, number];

/** A finger that moves this far (screen px) before it lifts is not a tap. */
export const TAP_SLOP_PX = 10;

/** How many whole levels a pinch of `scale` (finger distance now ÷ at the start) zooms. */
export function pinchLevels(scale: number): number {
  if (!(scale > 0) || !Number.isFinite(scale)) return 0;
  return Math.round(Math.log2(scale));
}

/**
 * The view after a pinch: `levels` whole zoom levels in (or out), held to the imagery's levels,
 * and moved so the ground under `fromMid` (view px, where the fingers started) is under `toMid`
 * (view px, where they lifted).
 */
export function pinchedView(view: AerialView, fromMid: Pt, toMid: Pt, scale: number): AerialView {
  const zoom = Math.min(MAX_VIEW_ZOOM, Math.max(MIN_VIEW_ZOOM, view.zoom + pinchLevels(scale)));
  const [lng, lat] = unproject(view, fromMid[0], fromMid[1]);
  const [wx, wy] = lngLatToWorld(lng, lat, zoom);
  const cx = wx - (toMid[0] - view.width / 2);
  const cy = wy - (toMid[1] - view.height / 2);
  return { ...view, zoom, center: worldToLngLat(cx, cy, zoom) };
}

/** The picture's stretch while the fingers are down (a CSS transform about where they started). */
export function pinchCss(
  fromMid: Pt,
  toMid: Pt,
  scale: number,
): { transform: string; transformOrigin: string } {
  const s = Math.min(8, Math.max(0.125, scale));
  return {
    transformOrigin: `${fromMid[0]}px ${fromMid[1]}px`,
    transform: `translate(${toMid[0] - fromMid[0]}px, ${toMid[1] - fromMid[1]}px) scale(${s})`,
  };
}
