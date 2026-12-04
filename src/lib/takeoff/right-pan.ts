/**
 * A right-button drag pans the drawing with the Select tool (owner, Dec 4, 2026: "on the takeoff
 * when you use the select tool can you make it to where when you right click you can drag the
 * picture?"). Only then: with a drawing tool, an outline in progress, side roles being picked or
 * copies being stamped, the right button keeps its own job (Stop / finish / create). The middle
 * button and Space + drag still pan as before. Pure: the viewer (components/takeoff/viewer.tsx)
 * asks it on a right-button press.
 */
export function selectRightPans(s: {
  tool: string;
  drawing: boolean;
  draft: number;
  edge: boolean;
  stamp: boolean;
}): boolean {
  return s.tool === "select" && !s.drawing && s.draft === 0 && !s.edge && !s.stamp;
}
