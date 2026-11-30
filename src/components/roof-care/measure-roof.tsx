/**
 * Roof Care › Measure on the aerial (owner, Nov 30, 2026: "we should probably have a button
 * beside the manager confirm button that pulls up the aerial imagery of the building with the
 * drawing tools so they can get the Sq footage"). The rules and every word are in
 * src/lib/roof-care-measure.ts; the server's read is src/lib/roof-care-measure.functions.ts.
 *
 * One window: the property's straight-down picture (Kentucky's KyFromAbove, Tennessee's TDOT),
 * framed on the building, with the ticket Aerial's own picture and Area tool. The picture is
 * the ticket's `Stage` itself (components/service/aerial-markup.tsx), the drawing is
 * src/lib/aerial-area.ts, the square feet are src/lib/aerial-markup.ts (areaRows), and the view
 * is src/lib/aerial-geo.ts: nothing is measured a second way here. A roof with several levels
 * or wings is drawn as several areas; each shows its size and the window shows the total.
 *
 * NOTHING is stored by this window: no drawing is saved and no row is written. "Use N sq ft"
 * only hands the total back to whoever opened it (the correction's size box). The record of a
 * measurement is the note saved with the correction.
 *
 * The building's stored outline, when the map has one, is drawn as a faint dashed guide. It is
 * not an area: it is never counted, and corners do not link to it.
 */
import { Suspense, lazy, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Eraser,
  Hand,
  Loader2,
  Magnet,
  Pentagon,
  Scan,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  areaLabel,
  drawing,
  emptyAreaDraw,
  stepArea,
  type AreaDraw,
  type AreaDrawAction,
} from "@/lib/aerial-area";
import {
  clampZoom,
  footprintPolygons,
  imageryFor,
  project,
  unproject,
  viewFor,
  type AerialView,
} from "@/lib/aerial-geo";
import {
  AREA_FILL_ALPHA,
  FOOTPRINT_STROKE,
  areaCornersLngLat,
  areaRows,
  colorFill,
  colorHex,
  emptyHistory,
  markupReducer,
  newAnnotationId,
  pathD,
  type AreaMark,
  type MarkupColor,
} from "@/lib/aerial-markup";
import { useAuth } from "@/lib/auth-store";
import {
  MEASURE_AREA_HINT,
  MEASURE_CLOSE,
  MEASURE_CLOSE_ASK,
  MEASURE_FINDING,
  MEASURE_FINISH_FIRST,
  MEASURE_FLAT_NOTE,
  MEASURE_GUIDE_NOTE,
  MEASURE_HOW,
  MEASURE_MOVE_HINT,
  MEASURE_NOTHING_DRAWN,
  MEASURE_PICTURE_OFF,
  MEASURE_START_OVER,
  MEASURE_TITLE,
  MEASURE_TRY_AGAIN,
  NO_PICTURE_LINES,
  measureLead,
  measuredSqft,
  pictureDidNotLoad,
  pictureKey,
  pictureNote,
  measuredUseLabel,
  type MeasureAerial,
  type NoPicture,
} from "@/lib/roof-care-measure";
import { roofCareMeasureAerial } from "@/lib/roof-care-measure.functions";

/**
 * The ticket Aerial's own picture, loaded when the window opens: the plan card does not carry
 * the ticket's Aerial section until somebody measures.
 */
const Stage = lazy(() =>
  import("@/components/service/aerial-markup").then((m) => ({ default: m.Stage })),
);

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * A key pressed in a box that takes typing. The takeoff's own check (isTypingTarget) counts
 * everything inside a window as typing, and this picture is always inside one, so Enter would
 * never finish a shape here: only a real typing box is left alone.
 */
const typingIn = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement &&
  (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/** Every measured area is drawn in one colour: the ticket's first. */
const COLOR: MarkupColor = "red";

type Tool = "move" | "area";
const TOOLS: { id: Tool; label: string; icon: typeof Hand }[] = [
  { id: "move", label: "Move", icon: Hand },
  { id: "area", label: "Area", icon: Pentagon },
];

/** Thumb-sized on a phone, the dialogs' usual height on a desk. */
const FOOT_BUTTON = "h-11 sm:h-9";

export function MeasureRoofDialog({
  siteId,
  planSqft,
  planMapSqft,
  onUse,
  onClose,
}: {
  siteId: string;
  /** The size the plan has now. */
  planSqft: number;
  /** The map's size kept on the plan at its sign-up, said until the map answers. */
  planMapSqft: number | null;
  /** "Use N sq ft": the total, to the whole square foot. Whoever opened the window closes it. */
  onUse: (sqft: number) => void;
  onClose: () => void;
}) {
  const { session } = useAuth();
  const fn = useServerFn(roofCareMeasureAerial);
  const q = useQuery({
    queryKey: ["roof-care-measure", siteId],
    queryFn: () => fn({ data: { site_id: siteId } }),
    enabled: !!session,
    // Asked afresh every time the window opens, and never kept (Nov 30, 2026 audit, fault 13):
    // a property whose address was corrected must not show the old building for five minutes.
    staleTime: 0,
    gcTime: 0,
    retry: false,
    // And never asked again behind an open window (fault 15b): coming back to the tab asked
    // again, and when that one failed the picture and every area drawn on it were thrown away.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // Esc with a shape in progress drops the shape and leaves the window open (the body says).
  const onEsc = useRef<() => boolean>(() => false);
  // Close, the × and Esc ask first when finished areas would be lost (fault 15b). "Use N sq ft"
  // does not come this way: whoever opened the window closes it.
  const hasAreas = useRef<() => boolean>(() => false);
  const close = () => {
    if (hasAreas.current() && !window.confirm(MEASURE_CLOSE_ASK)) return;
    onClose();
  };
  // No picture on the screen: nothing is being drawn on it and nothing is drawn.
  if (!q.data || q.data.none) {
    onEsc.current = () => false;
    hasAreas.current = () => false;
  }
  const closeOnly = (
    <DialogFooter className="shrink-0 gap-2 border-t px-4 py-3 sm:px-6">
      <Button
        type="button"
        variant="outline"
        className={FOOT_BUTTON}
        onClick={onClose}
        data-action="roof-care-measure-close"
      >
        {MEASURE_CLOSE}
      </Button>
    </DialogFooter>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="flex max-h-[92dvh] max-w-3xl flex-col gap-0 overflow-hidden p-0"
        data-roof-care-measure={q.data ? (q.data.none ?? "picture") : q.error ? "error" : "finding"}
        // A finger that lands beside the picture must not throw the drawing away: the window
        // closes by Close, the × or Esc.
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          if (onEsc.current()) e.preventDefault();
        }}
      >
        <DialogHeader className="shrink-0 px-4 pb-3 pr-10 pt-4 text-left sm:px-6 sm:pt-6">
          <DialogTitle>{MEASURE_TITLE}</DialogTitle>
          <DialogDescription>{MEASURE_HOW}</DialogDescription>
        </DialogHeader>
        {/* A failed read is said only when there is nothing to show: a picture already on the
            screen, and what is drawn on it, stay. */}
        {q.error && !q.data ? (
          <>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-4 text-sm sm:px-6">
              <p className="font-medium text-destructive" role="alert" data-measure-problem>
                Could not load the aerial picture: {errText(q.error)}
              </p>
              <Button
                type="button"
                variant="outline"
                className="h-10"
                disabled={q.isFetching}
                onClick={() => void q.refetch()}
              >
                {q.isFetching && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Try again
              </Button>
            </div>
            {closeOnly}
          </>
        ) : !q.data ? (
          <>
            <p className="flex min-h-0 flex-1 items-center gap-2 px-4 pb-4 text-sm text-muted-foreground sm:px-6">
              <Loader2 className="h-4 w-4 animate-spin" /> {MEASURE_FINDING}
            </p>
            {closeOnly}
          </>
        ) : q.data.none ? (
          <>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-4 text-sm sm:px-6">
              <MeasureLead planSqft={planSqft} mapSqft={planMapSqft} />
              <NoPictureLine why={q.data.none} />
            </div>
            {closeOnly}
          </>
        ) : (
          <MeasureBody
            // A new answer with another point is another building: the picture is framed again.
            key={pictureKey(q.data.at)}
            aerial={q.data}
            planSqft={planSqft}
            mapSqft={q.data.map_sqft ?? planMapSqft}
            onUse={onUse}
            onClose={close}
            onEsc={onEsc}
            hasAreas={hasAreas}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The line at the top: what the plan has now, and what the map shows. */
export function MeasureLead({ planSqft, mapSqft }: { planSqft: number; mapSqft: number | null }) {
  return (
    <p className="text-sm font-medium" data-measure-lead>
      {measureLead(planSqft, mapSqft)}
    </p>
  );
}

/** No picture can be shown: one plain sentence, and the window then offers only Close. */
export function NoPictureLine({ why }: { why: NoPicture }) {
  return (
    <p className="text-sm" role="status" data-measure-none={why}>
      {NO_PICTURE_LINES[why]}
    </p>
  );
}

/**
 * The areas drawn so far, each with its size and its ×, and the total: the rows of the
 * ticket's Aerial, with the same sizes (areaRows).
 */
export function MeasuredAreas({
  rows,
  total,
  onRemove,
  drawingNow = false,
}: {
  rows: { mark: AreaMark; n: number; sqft: number }[];
  total: number;
  onRemove: (id: string) => void;
  /** A shape is in progress on the picture: it is not in the rows and not in the total. */
  drawingNow?: boolean;
}) {
  // Said while a shape is in progress: it looks counted on the picture and is not (fault 2).
  const finishFirst = drawingNow ? (
    <p
      className="text-sm font-medium text-amber-800 dark:text-amber-300"
      role="status"
      data-measure-finish-first
    >
      {MEASURE_FINISH_FIRST}
    </p>
  ) : null;
  if (rows.length === 0)
    return (
      finishFirst ?? (
        <p className="text-sm text-muted-foreground" data-measure-areas="0">
          {MEASURE_NOTHING_DRAWN}
        </p>
      )
    );
  return (
    <div className="space-y-1 text-sm" data-measure-areas={rows.length}>
      <ol className="space-y-1" aria-label="Areas">
        {rows.map((r) => (
          <li key={r.mark.id} className="flex items-center gap-2 rounded-md border px-2 py-1">
            <span
              className="h-4 w-4 shrink-0 rounded-sm border-2"
              style={{
                borderColor: colorHex(r.mark.color),
                background: colorFill(r.mark.color, AREA_FILL_ALPHA),
              }}
            />
            <span className="flex-1 font-medium">Area {r.n}</span>
            <span className="tabular-nums" data-measure-area={r.n}>
              {areaLabel(r.sqft)}
            </span>
            <button
              type="button"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded hover:bg-muted"
              aria-label={`Remove area ${r.n}`}
              onClick={() => onRemove(r.mark.id)}
            >
              <X className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ol>
      <p className="flex items-center gap-2 px-2 pr-[3.25rem] font-medium">
        <span className="flex-1">Total</span>
        <span className="tabular-nums" data-measure-total>
          {areaLabel(total)}
        </span>
      </p>
      <p className="text-xs text-muted-foreground">{MEASURE_FLAT_NOTE}</p>
      {finishFirst}
    </div>
  );
}

/**
 * The two buttons at the bottom: Close, and "Use N sq ft" once something is drawn. `held`: Use
 * is off and names no size, while a shape is still in progress (the total leaves it out) or the
 * picture did not load.
 */
export function MeasureFoot({
  total,
  onUse,
  onClose,
  held = false,
}: {
  total: number;
  onUse: (sqft: number) => void;
  onClose: () => void;
  held?: boolean;
}) {
  const sqft = held ? null : measuredSqft(total);
  return (
    <DialogFooter className="shrink-0 gap-2 border-t px-4 py-3 sm:px-6">
      <Button
        type="button"
        variant="outline"
        className={FOOT_BUTTON}
        onClick={onClose}
        data-action="roof-care-measure-close"
      >
        {MEASURE_CLOSE}
      </Button>
      <Button
        type="button"
        className={FOOT_BUTTON}
        disabled={sqft == null}
        onClick={() => {
          if (sqft != null) onUse(sqft);
        }}
        data-action="roof-care-measure-use"
      >
        {measuredUseLabel(held ? null : total)}
      </Button>
    </DialogFooter>
  );
}

function MeasureBody({
  aerial,
  planSqft,
  mapSqft,
  onUse,
  onClose,
  onEsc,
  hasAreas,
}: {
  aerial: MeasureAerial;
  planSqft: number;
  mapSqft: number | null;
  onUse: (sqft: number) => void;
  onClose: () => void;
  onEsc: React.RefObject<() => boolean>;
  /** Asked by Close, the × and Esc: are there finished areas to lose? */
  hasAreas: React.RefObject<() => boolean>;
}) {
  const polys = useMemo(() => footprintPolygons(aerial.footprint), [aerial.footprint]);
  const at = aerial.at!;
  const [view, setViewRaw] = useState<AerialView>(() => viewFor(polys, [at.lng, at.lat]));
  // The areas live here and nowhere else: closing the window forgets them.
  const [history, dispatch] = useReducer(markupReducer, [], emptyHistory);
  const [tool, setTool] = useState<Tool>("area");
  // The area in progress (view px). A ref mirrors it so pointer events that arrive before a
  // re-render (a move then a release) step from the latest shape, as on the ticket.
  // Snap starts off here (owner, Nov 30, 2026: "snapping on the aeral drawing defaulted to
  // off"): a roof is traced where its edges are. The button turns it on. The ticket's Aerial
  // keeps its own start.
  const [areaDraw, setAreaDrawState] = useState<AreaDraw>(() => ({
    ...emptyAreaDraw(),
    snap: false,
  }));
  // The state's picture did not come in (the picture itself says, fault 15d): said above it with
  // Try again, which draws the picture afresh. The areas are kept: they live in this window.
  const [pictureOff, setPictureOff] = useState(false);
  const [pictureTry, setPictureTry] = useState(0);
  const areaRef = useRef<AreaDraw>(areaDraw);
  const setAreaDraw = (d: AreaDraw) => {
    areaRef.current = d;
    setAreaDrawState(d);
  };
  /** One input to the Area tool; a closed shape becomes an area. */
  const areaInput = (a: AreaDrawAction) => {
    const r = stepArea(areaRef.current, a);
    setAreaDraw(r.draw);
    if (r.hint) toast.info(r.hint);
    if (r.done)
      dispatch({
        type: "add",
        annotation: {
          id: newAnnotationId(),
          kind: "area",
          color: COLOR,
          // A corner linked to an earlier area's corner keeps that corner's exact lng/lat.
          points: areaCornersLngLat(view, r.done, history.annotations),
        },
      });
  };
  /** A new view; an area in progress is carried onto it (its corners stay on the roof). */
  const setView = (v: AerialView) => {
    if (drawing(areaRef.current)) {
      const from = view;
      areaInput({ type: "remap", f: ([x, y]) => project(v, unproject(from, x, y)) });
    }
    setViewRaw(v);
  };

  // Esc drops the area in progress (the window stays open); Enter closes the shape.
  onEsc.current = () => {
    if (!drawing(areaRef.current)) return false;
    areaInput({ type: "cancel" });
    return true;
  };
  hasAreas.current = () => history.annotations.length > 0;
  const enterKey = useRef<(e: KeyboardEvent) => void>(() => {});
  enterKey.current = (e: KeyboardEvent) => {
    if (tool !== "area" || typingIn(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Enter" && areaRef.current.points.length > 0) {
      e.preventDefault();
      areaInput({ type: "close" });
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => enterKey.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const imagery = imageryFor({
    buildingState: aerial.buildingState,
    addressState: aerial.addressState,
    at: view.center,
  });
  const areas = areaRows(history.annotations, view.zoom);
  const note = pictureNote(aerial);
  const canUndo = history.past.length > 0 || areaDraw.points.length > 0;
  const canStartOver = history.annotations.length > 0 || drawing(areaDraw);
  // A shape in progress is drawn filled with its sq ft, and is not in the total (fault 2).
  const drawingNow = drawing(areaDraw);

  return (
    <>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3 sm:px-6">
        <MeasureLead planSqft={planSqft} mapSqft={mapSqft} />
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Tool">
            {TOOLS.map((t) => (
              <Button
                key={t.id}
                type="button"
                size="sm"
                variant={tool === t.id ? "default" : "outline"}
                aria-pressed={tool === t.id}
                className="h-10 px-3"
                onClick={() => {
                  setTool(t.id);
                  areaInput({ type: "cancel" });
                }}
              >
                <t.icon className="mr-1 h-4 w-4" /> {t.label}
              </Button>
            ))}
            {tool === "area" && (
              <Button
                type="button"
                size="sm"
                variant={areaDraw.snap ? "default" : "outline"}
                aria-pressed={areaDraw.snap}
                className="h-10 px-3"
                title={
                  areaDraw.snap
                    ? "Snap on: sides square up within 7°. Turn off for a building that sits at a slight angle. Corners always link to existing areas."
                    : "Snap off: sides keep the angle you tap. Corners always link to existing areas."
                }
                onClick={() => areaInput({ type: "snap", on: !areaDraw.snap })}
              >
                <Magnet className="mr-1 h-4 w-4" /> Snap {areaDraw.snap ? "on" : "off"}
              </Button>
            )}
          </div>
          <div className="flex gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-10"
              disabled={!canUndo}
              onClick={() =>
                // A corner of the area in progress first, then the areas.
                areaRef.current.points.length > 0
                  ? areaInput({ type: "undo" })
                  : dispatch({ type: "undo" })
              }
            >
              <Undo2 className="mr-1 h-4 w-4" /> Undo
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-10"
              disabled={!canStartOver}
              onClick={() => {
                // Every area and the one in progress go (Undo brings the areas back).
                areaInput({ type: "cancel" });
                dispatch({ type: "clear" });
              }}
              data-action="roof-care-measure-start-over"
            >
              <Eraser className="mr-1 h-4 w-4" /> {MEASURE_START_OVER}
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {tool === "area" ? MEASURE_AREA_HINT : MEASURE_MOVE_HINT}
        </p>
        {pictureOff && (
          <div
            className="flex flex-wrap items-center gap-2 text-sm font-medium text-destructive"
            role="alert"
            data-measure-picture-off
          >
            <span>{MEASURE_PICTURE_OFF}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-10"
              onClick={() => {
                // The picture is drawn afresh, so every tile is asked for again.
                setPictureOff(false);
                setPictureTry((n) => n + 1);
              }}
              data-action="roof-care-measure-picture-again"
            >
              {MEASURE_TRY_AGAIN}
            </Button>
          </div>
        )}
        {/* The picture, no taller than about half the screen so the total and the buttons stay
            in reach under it. */}
        <div
          className="mx-auto w-full"
          style={{ maxWidth: "calc(50dvh * 4 / 3)" }}
          data-measure-stage
        >
          <Suspense
            fallback={
              <p
                className="flex items-center justify-center gap-2 rounded-md border bg-muted text-sm text-muted-foreground"
                style={{ aspectRatio: `${view.width} / ${view.height}` }}
              >
                <Loader2 className="h-4 w-4 animate-spin" /> Loading the picture…
              </p>
            }
          >
            <Stage
              key={pictureTry}
              view={view}
              sources={imagery.sources}
              annotations={history.annotations}
              tool={tool}
              color={COLOR}
              areaDraw={areaDraw}
              onArea={areaInput}
              onView={setView}
              // No tags and no text here: only areas are drawn.
              onPlace={() => {}}
              flash={null}
              draft={null}
              onPicture={(t) => setPictureOff(pictureDidNotLoad(t))}
            >
              {polys.length > 0 && (
                // The map's own outline of the building: a faint guide over the picture. It is
                // not an area, it is not counted, and it takes no pointer.
                <svg
                  viewBox={`0 0 ${view.width} ${view.height}`}
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  aria-hidden
                  data-measure-guide
                >
                  {polys.map((poly, i) =>
                    poly.map((ring, j) => (
                      <path
                        key={`${i}-${j}`}
                        d={`${pathD(ring.map((p) => project(view, p)))} Z`}
                        fill="none"
                        stroke={FOOTPRINT_STROKE}
                        strokeOpacity={0.75}
                        strokeWidth={2}
                        strokeDasharray="7 6"
                        strokeLinejoin="round"
                      />
                    )),
                  )}
                </svg>
              )}
            </Stage>
          </Suspense>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-10 w-10 p-0"
            aria-label="Zoom out"
            disabled={clampZoom(view.zoom - 1) === view.zoom}
            onClick={() => setView({ ...view, zoom: clampZoom(view.zoom - 1) })}
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-10 w-10 p-0"
            aria-label="Zoom in"
            disabled={clampZoom(view.zoom + 1) === view.zoom}
            onClick={() => setView({ ...view, zoom: clampZoom(view.zoom + 1) })}
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
          {polys.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-10"
              title="Fit the building"
              onClick={() => setView(viewFor(polys, view.center))}
            >
              <Scan className="mr-1 h-4 w-4" /> Fit
            </Button>
          )}
          <span className="min-w-0 text-xs text-muted-foreground">
            {imagery.sources.map((s) => s.credit).join(" · ")}
          </span>
        </div>
        {polys.length > 0 && (
          <p className="text-xs text-muted-foreground" data-measure-guide-note>
            {MEASURE_GUIDE_NOTE}
          </p>
        )}
        {note && (
          <p className="text-xs font-medium text-amber-800 dark:text-amber-300" data-measure-note>
            {note}
          </p>
        )}
        <MeasuredAreas
          rows={areas.rows}
          total={areas.total}
          onRemove={(id) => dispatch({ type: "remove", id })}
          drawingNow={drawingNow}
        />
      </div>
      <MeasureFoot
        total={areas.total}
        onUse={onUse}
        onClose={onClose}
        held={drawingNow || pictureOff}
      />
    </>
  );
}
