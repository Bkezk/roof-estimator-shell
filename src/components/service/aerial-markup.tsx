/**
 * The ticket's Aerial section (owner, Sep 30), on the office ticket page and the tech's
 * close-out: the property on our own aerial imagery (Kentucky's KyFromAbove, Tennessee's TDOT)
 * with its building outline and the outline's area ("footprint" — not a roof measurement), and
 * the tech's markup on top: measured areas, tags (a numbered pin with a label and a note) and
 * text, in a small fixed set of colours, with Undo and Clear. Pointer events, so a finger and a
 * mouse both draw.
 *
 * Owner, Oct 1: the takeoff's area drawer replaced Draw and Line — the Area tool
 * (src/lib/aerial-area.ts): tap corners, or hold and drag a rectangle; sides snap square to the
 * previous side or level / plumb within 7°; the target marker shows the live end; tap the first
 * corner, double-tap / double-click, right-click or Enter closes; Esc cancels. Each area shows
 * its sq ft (the imagery's Web Mercator scale at the view's zoom and latitude) and the section
 * lists them with a total. Saved freehand / line marks from before still draw. A new corner
 * within 8 screen px of an existing area's corner or side links onto it (whatever the Snap
 * toggle), so adjoining sections share corners and edges. Under the Areas list, the Tags and the
 * Text marks are listed too; clicking a row pulses that mark on the picture.
 *
 * A save stores a PNG of the picture (imagery + outline + marks + the legend) on the ticket as its
 * aerial photo and the vector JSON beside it; re-opening the section loads the last saved markup
 * for editing. Since Dec 3, 2026 it saves by itself a moment after each change (owner: "the
 * markup should auto save please instead of having to manually save"; src/lib/aerial-autosave.ts).
 * Nothing here creates repairs or bids.
 *
 * Geometry and the PNG painter are pure (src/lib/aerial-geo.ts, src/lib/aerial-markup.ts); the
 * server side is src/lib/service-aerial.functions.ts.
 */
import { Suspense, lazy, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  Building2,
  CircleDot,
  Eraser,
  Hand,
  Loader2,
  Magnet,
  Map as MapIcon,
  MapPin,
  Pentagon,
  Ruler,
  Save,
  Scan,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import { canAccess, isOffice } from "@/lib/access";
import { COUNT_HINT, LINE_HINT, MOVE_HINT } from "@/lib/aerial-measure";
import { AUTOSAVE_MS, autosaveDue, autosaveLine } from "@/lib/aerial-autosave";
import { TAP_SLOP_PX, pinchCss, pinchedView } from "@/lib/aerial-pinch";
import {
  MeasureForm,
  MeasureLists,
  MeasureMarks,
  OpenAsTakeoff,
} from "@/components/service/aerial-measure-ui";
import { formFromMark, pendingSpot, type MeasurePending } from "@/lib/aerial-measure-form";
import { useAuth } from "@/lib/auth-store";
import { aerialImageryCanvas, canvasToPng } from "@/lib/aerial-png";
import { placePercent, popoverSide, textBoxWidthCh } from "@/lib/aerial-place";
import { scrollToClearSpot, sheetStyleFor } from "@/lib/keyboard-inset";
import { useKeyboardInset } from "@/hooks/use-keyboard-inset";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { ServiceJobRow } from "@/lib/service.functions";
import { listJobPhotos } from "@/lib/service-field.functions";
import {
  aerialBuildingAt,
  getTicketAerial,
  saveTicketAerial,
  type FoundBuilding,
  type TicketAerial,
} from "@/lib/service-aerial.functions";
import {
  VIEW_H,
  VIEW_W,
  clampZoom,
  footprintAreaSqFt,
  footprintLabel,
  footprintPolygons,
  imageryFor,
  viewAreaSqFt,
  panView,
  project,
  screenScale,
  screenToView,
  tilesForView,
  unproject,
  viewFor,
  type AerialView,
  type ImagerySource,
  type LngLat,
} from "@/lib/aerial-geo";
import {
  AREA_FILL_ALPHA,
  MARKUP_COLORS,
  TAG_LABEL_MAX,
  TAG_NOTE_MAX,
  TAG_PRESETS,
  TEXT_MAX,
  LINE_JOIN_PX,
  areaCornersLngLat,
  areaLinkPolys,
  areaMarkSqFt,
  areaRows,
  colorFill,
  colorHex,
  emptyHistory,
  legendHeight,
  lineTapAt,
  markupReducer,
  markupSummary,
  newAnnotationId,
  markAt,
  movedMark,
  paintOverlay,
  parseMarkup,
  pathD,
  serializeMarkup,
  tapsLastPoint,
  tagNumbers,
  tagRows,
  textRows,
  type AerialBuilding,
  type AerialMarkup,
  type Annotation,
  type MarkupAction,
  type MarkupColor,
} from "@/lib/aerial-markup";
import {
  areaLabel,
  drawing,
  emptyAreaDraw,
  labelAt,
  liveEnd,
  liveLinked,
  liveRect,
  stepArea,
  type AreaDraw,
  type AreaLinks,
  type AreaDrawAction,
  type Pt,
} from "@/lib/aerial-area";
import { pickRoughLine } from "@/components/prospect-map-focus";
import { isTypingTarget } from "@/components/takeoff/shapes";
import { TargetMarker } from "@/components/takeoff/overlay";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Box, PhotoThumb } from "@/components/service/field-shared";
import {
  askHere,
  NO_ADDRESS_OPEN_PROPERTY,
  noAddressLines,
  shouldAskHere,
  type HereState,
} from "@/components/service/aerial-no-address";
import {
  coarsePointer,
  errText,
  FIELD_READ,
  fieldKeys,
  loudError,
  removeFromServiceBucket,
  uploadToServiceBucket,
  whenShort,
} from "@/components/service/field-utils";

const ProspectMap = lazy(() => import("@/components/prospect-map"));

const aerialKey = (jobId: string) => ["service-aerial", jobId] as const;

/**
 * Owner, Oct 1: Area replaced Draw and Line (old free / line marks still draw). Dec 2, 2026:
 * Line and Count measure what the takeoff needs, on every ticket (src/lib/aerial-measure.ts).
 */
type Tool = "move" | "area" | "line" | "count" | "pin" | "text";
const TOOLS: { id: Tool; label: string; icon: typeof Hand }[] = [
  { id: "move", label: "Move", icon: Hand },
  { id: "area", label: "Area", icon: Pentagon },
  { id: "line", label: "Line", icon: Ruler },
  { id: "count", label: "Penetration", icon: CircleDot },
  { id: "pin", label: "Issue", icon: MapPin },
  { id: "text", label: "Text", icon: Type },
];

/** The Aerial section; shown when the ticket has an address (its own or its site's). */
export function AerialSection({
  job,
  canEdit,
  plain,
}: {
  job: ServiceJobRow;
  canEdit: boolean;
  /** Inside a step card already (the inspection close-out's Checklist card): no box of its own. */
  plain?: boolean | undefined;
}) {
  const { session } = useAuth();
  const photosFn = useServerFn(listJobPhotos);
  // The same query (and key) the ticket's photo sections read: the header needs no lookup.
  const photos = useQuery({
    queryKey: fieldKeys.photos(job.id),
    queryFn: () => photosFn({ data: { id: job.id } }),
    enabled: !!session,
    ...FIELD_READ,
  });
  if (!(job.site_address ?? "").trim() && !job.site_id) return null;
  const saved = (photos.data ?? [])
    .filter((p) => p.role === "aerial")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  // What was measured shows on the ticket without opening the box (owner, Dec 2, 2026: "it
  // doesn't need to notify anyone it just needs to be visually seen").
  const savedMarks = saved ? parseMarkup(saved.annotations)?.annotations : undefined;
  return (
    <Box
      title="Aerial"
      icon={MapIcon}
      collapsible
      defaultOpen={false}
      storageKey="aerial"
      summary={
        saved
          ? savedMarks?.length
            ? `${markupSummary(savedMarks)} · saved ${whenShort(saved.created_at)}`
            : `markup saved ${whenShort(saved.created_at)}`
          : "the property from above"
      }
      plain={plain}
    >
      <AerialBody job={job} canEdit={canEdit} />
    </Box>
  );
}

function AerialBody({ job, canEdit }: { job: ServiceJobRow; canEdit: boolean }) {
  const { session } = useAuth();
  const getFn = useServerFn(getTicketAerial);
  const q = useQuery({
    queryKey: aerialKey(job.id),
    queryFn: () => getFn({ data: { id: job.id } }),
    enabled: !!session,
    staleTime: 5 * 60_000,
  });
  if (q.error)
    return (
      <div className="space-y-2 text-sm">
        <p className="text-destructive">Could not load the aerial: {errText(q.error)}</p>
        <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
          Try again
        </Button>
      </div>
    );
  if (!q.data)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Finding the property…
      </p>
    );
  return (
    // One editor per ticket: its own saves (every few seconds now) must not start it over.
    <AerialEditor key={job.id} job={job} data={q.data} canEdit={canEdit} />
  );
}

const buildingOf = (f: FoundBuilding | null): AerialBuilding | null =>
  f ? { id: f.id, footprint: f.footprint, address: f.address, state: f.state, how: f.how } : null;

function initialView(data: TicketAerial): AerialView | null {
  if (data.saved) {
    const m = data.saved.markup;
    return { center: m.center, zoom: m.zoom, width: VIEW_W, height: VIEW_H };
  }
  if (data.found)
    return viewFor(footprintPolygons(data.found.footprint), [data.found.lng, data.found.lat]);
  return null;
}

function AerialEditor({
  job,
  data,
  canEdit,
}: {
  job: ServiceJobRow;
  data: TicketAerial;
  canEdit: boolean;
}) {
  const qc = useQueryClient();
  const saveFn = useServerFn(saveTicketAerial);
  const pickFn = useServerFn(aerialBuildingAt);
  const [building, setBuilding] = useState<AerialBuilding | null>(
    () => data.saved?.markup.building ?? buildingOf(data.found),
  );
  const [view, setViewRaw] = useState<AerialView | null>(() => initialView(data));
  const [history, dispatchRaw] = useReducer(
    markupReducer,
    data.saved?.markup.annotations ?? [],
    emptyHistory,
  );
  const [dirty, setDirtyRaw] = useState(false);
  // Each change bumps `rev`; a save that started at an older rev leaves the markup dirty.
  const [rev, setRev] = useState(0);
  const revRef = useRef(0);
  const setDirty = (d: boolean) => {
    if (d) {
      revRef.current += 1;
      setRev(revRef.current);
    }
    setDirtyRaw(d);
  };
  const dispatch = (a: MarkupAction) => {
    dispatchRaw(a);
    setDirty(true);
  };
  const [tool, setTool] = useState<Tool>(canEdit ? "area" : "move");
  const [color, setColor] = useState<MarkupColor>("red");
  // A Line in progress (lng/lat, so a zoom or a pan keeps it on the roof), and a Line or a Count
  // being named in its form (Dec 2, 2026). The last role picked is the next one's start.
  const [lineDraft, setLineDraft] = useState<LngLat[]>([]);
  const [measure, setMeasure] = useState<MeasurePending | null>(null);
  const [lastLineRole, setLastLineRole] = useState<string>("parapet");
  const [lastCountRole, setLastCountRole] = useState<string>("curb");
  /** End the Line in progress: two points or more open its form. */
  const finishLine = (pts: LngLat[] = lineDraft) => {
    setLineDraft([]);
    if (pts.length < 2) return;
    setMeasure({ kind: "run", points: pts, form: { role: lastLineRole, boxes: {}, label: "" } });
  };
  /** The form's Add or Save: the mark is made, or changed in place. */
  const doneMeasure = (fields: Record<string, number | string>) => {
    if (!measure) return;
    const old = measure.editId
      ? history.annotations.find((a) => a.id === measure.editId)
      : undefined;
    const base = {
      id: measure.editId ?? newAnnotationId(),
      color: old && "color" in old ? old.color : color,
      ...fields,
    };
    const annotation = (
      measure.kind === "run"
        ? { ...base, kind: "run", points: measure.points, role: measure.form.role }
        : { ...base, kind: "count", at: measure.at, role: measure.form.role }
    ) as Annotation;
    if (measure.kind === "run") setLastLineRole(measure.form.role);
    else setLastCountRole(measure.form.role);
    dispatch(measure.editId ? { type: "update", annotation } : { type: "add", annotation });
    setMeasure(null);
  };
  const editMark = (m: Extract<Annotation, { kind: "run" | "count" }>) => {
    setPending(null);
    setLineDraft([]);
    setMeasure(
      m.kind === "run"
        ? { kind: "run", points: m.points, editId: m.id, form: formFromMark(m) }
        : { kind: "count", at: m.at, editId: m.id, form: formFromMark(m) },
    );
  };
  // The area in progress (view px). A ref mirrors it so pointer events that arrive before a
  // re-render (a move then a release) step from the latest shape.
  const [areaDraw, setAreaDrawState] = useState<AreaDraw>(emptyAreaDraw);
  const areaRef = useRef<AreaDraw>(areaDraw);
  const setAreaDraw = (d: AreaDraw) => {
    areaRef.current = d;
    setAreaDrawState(d);
  };
  /** One input to the Area tool; a closed shape becomes an area mark. */
  const areaInput = (a: AreaDrawAction) => {
    const r = stepArea(areaRef.current, a);
    setAreaDraw(r.draw);
    if (r.hint) toast.info(r.hint);
    if (r.done && view)
      dispatch({
        type: "add",
        annotation: {
          id: newAnnotationId(),
          kind: "area",
          color,
          // A corner linked to a saved area's corner keeps that corner's exact lng/lat.
          points: areaCornersLngLat(view, r.done, history.annotations),
        },
      });
  };
  /** A new view; an area in progress is carried onto it (its corners stay on the roof). */
  const setView = (v: AerialView) => {
    if (view && drawing(areaRef.current)) {
      const from = view;
      areaInput({ type: "remap", f: ([x, y]) => project(v, unproject(from, x, y)) });
    }
    setViewRaw(v);
  };
  // A tag or text being placed (owner, Oct 8): the tag is drawn at once with its menu beside
  // it, the text box opens at the click; `label` is what has been typed so far.
  const [pending, setPending] = useState<{
    kind: "pin" | "text";
    at: LngLat;
    label: string;
  } | null>(null);
  const addPending = (fields: { label: string; note: string }) => {
    if (!pending || !fields.label.trim()) {
      setPending(null);
      return;
    }
    const base = { id: newAnnotationId(), color, at: pending.at };
    dispatch({
      type: "add",
      annotation:
        pending.kind === "pin"
          ? { ...base, kind: "pin", label: fields.label.trim(), note: fields.note.trim() }
          : { ...base, kind: "text", text: fields.label.trim() },
    });
    setPending(null);
  };
  // A phone (owner, Nov 20: "the tags pop up box is half off screen"). The tag's menu is 320 px
  // wide and opened beside the tag, so on a phone half of it ran off the side of the screen; the
  // text box was cut by the picture's edge the same way. On a phone both are now a sheet pinned
  // to the bottom of the screen: always whole, lifted onto the keyboard when it is up
  // (lib/keyboard-inset.ts), with thumb-sized buttons. The picture is not dimmed, the page moves
  // up when the tag would sit under the sheet, and a tap on the picture moves the tag there.
  const coarse = useMemo(() => coarsePointer(), []);
  const phoneSheet = coarse && canEdit && (!!pending || !!measure);
  const keyboard = useKeyboardInset(phoneSheet);
  const spot = useRef<HTMLSpanElement | null>(null);
  const sheetBox = useRef<HTMLDivElement | null>(null);
  const sheetInput = useRef<HTMLInputElement | null>(null);
  const spotAt = pending ? pending.at : measure ? pendingSpot(measure) : null;
  const pendingAt = spotAt ? `${spotAt[0]},${spotAt[1]}` : "";
  useEffect(() => {
    if (!phoneSheet) return;
    // Once the sheet is laid out: move the page so the spot shows above it.
    const id = window.setTimeout(() => {
      const at = spot.current?.getBoundingClientRect();
      const box = sheetBox.current;
      if (!at || !box) return;
      const by = scrollToClearSpot({
        spotY: at.top,
        sheetTop: window.innerHeight - keyboard.bottom - box.offsetHeight,
        topLimit: 56,
      });
      if (by > 0) window.scrollBy({ top: by, behavior: "smooth" });
    }, 60);
    return () => window.clearTimeout(id);
  }, [phoneSheet, pendingAt, keyboard.bottom]);
  const [pickOpen, setPickOpen] = useState(false);
  // A property with no address at all (owner, Nov 19): the picker says so, and on a phone asks
  // for the phone's own position once, as it opens (aerial-no-address.ts). Never when an
  // address or its town was found.
  const { profile } = useAuth();
  const office = isOffice(profile);
  // "Open as takeoff" is for the people who have the takeoff (it opens the bids).
  const mayTakeoff = canAccess(profile, "takeoff");
  const [here, setHere] = useState<HereState>({ status: "idle" });
  const openPicker = () => {
    setPickOpen(true);
    if (
      !shouldAskHere({
        hasView: !!view,
        near: data.near,
        noAddress: data.noAddress,
        coarse: coarsePointer(),
        here,
      })
    )
      return;
    setHere({ status: "asking" });
    void askHere(typeof navigator === "undefined" ? null : navigator.geolocation).then(setHere);
  };
  const noAddress = !view && !!data.noAddress;
  const hereAt = here.status === "here" ? { lat: here.lat, lng: here.lng } : null;
  // What the office reads, and the link that opens the property to type its address.
  const noAddressNote = noAddress ? (
    <div className="space-y-1 text-sm" data-pick-no-address={here.status}>
      {noAddressLines({ office, here }).map((line) => (
        <p key={line}>{line}</p>
      ))}
      {office && job.site_id && (
        <Link
          to="/properties/$id"
          params={{ id: job.site_id }}
          className="font-medium underline underline-offset-2"
          data-action="open-property"
        >
          {NO_ADDRESS_OPEN_PROPERTY}
        </Link>
      )}
    </div>
  ) : null;
  // A tag / text row clicked in the lists under the picture: that mark pulses for FLASH_MS.
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stageBox = useRef<HTMLDivElement>(null);
  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
    },
    [],
  );
  /** Show where a mark is: bring the picture on screen (and the mark into it), pulse it. */
  const showMark = (m: { id: string; at: LngLat }) => {
    if (view) {
      const [x, y] = project(view, m.at);
      if (x < 0 || y < 0 || x > view.width || y > view.height) setView({ ...view, center: m.at });
    }
    stageBox.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setFlash(m.id);
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS);
  };

  // Esc cancels the area in progress; Enter closes it (as the takeoff). Keys in a text field
  // (the tag form) are left alone.
  const areaKeys = useRef<(e: KeyboardEvent) => void>(() => {});
  areaKeys.current = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (tool === "line" && lineDraft.length > 0) {
      // As the Area: Esc drops the Line in progress, Enter ends it.
      if (e.key === "Escape") {
        e.preventDefault();
        setLineDraft([]);
      } else if (e.key === "Enter") {
        e.preventDefault();
        finishLine();
      }
      return;
    }
    if (tool !== "area") return;
    if (e.key === "Escape" && drawing(areaRef.current)) {
      e.preventDefault();
      areaInput({ type: "cancel" });
    } else if (e.key === "Enter" && areaRef.current.points.length > 0) {
      e.preventDefault();
      areaInput({ type: "close" });
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => areaKeys.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const polys = useMemo(() => footprintPolygons(building?.footprint ?? null), [building]);
  const area = useMemo(() => footprintAreaSqFt(polys), [polys]);
  const imagery = view
    ? imageryFor({
        buildingState: building?.state,
        addressState: data.addressState,
        at: view.center,
      })
    : null;

  const pick = useMutation({
    mutationFn: (p: { lat: number; lng: number }) => pickFn({ data: p }),
    onSuccess: (f) => {
      setBuilding(buildingOf(f));
      setView(viewFor(footprintPolygons(f.footprint), [f.lng, f.lat]));
      setDirty(true);
      setPickOpen(false);
      toast.success(
        f.areaSqFt ? `Building picked · ${footprintLabel(f.areaSqFt)}` : "Building picked",
      );
    },
    onError: (e) => toast.error(`Could not pick that building: ${errText(e)}`),
  });

  const [savedAt, setSavedAt] = useState<string | null>(data.saved?.photo.created_at ?? null);
  const [failed, setFailed] = useState<{ rev: number; why: string } | null>(null);
  const save = useMutation({
    mutationFn: async (_rev: number) => {
      if (!view || !imagery) throw new Error("No aerial to save");
      const markup = serializeMarkup({
        v: 1,
        center: view.center,
        zoom: view.zoom,
        building,
        annotations: history.annotations,
      });
      const blob = await renderAerialPng(view, imagery.sources, markup, data.address);
      const path = `${job.id}/aerial-${Date.now()}.png`;
      await uploadToServiceBucket(path, blob, "image/png");
      try {
        return await saveFn({
          data: { service_job_id: job.id, storage_path: path, file_size: blob.size, markup },
        });
      } catch (e) {
        await removeFromServiceBucket(path);
        throw e;
      }
    },
    onSuccess: (row, startedAt) => {
      // Saved quietly (it saves after every change): the line under the picture says so.
      if (revRef.current === startedAt) setDirtyRaw(false);
      setFailed(null);
      setSavedAt(row.created_at);
      void qc.invalidateQueries({ queryKey: fieldKeys.photos(job.id) });
      void qc.invalidateQueries({ queryKey: fieldKeys.events(job.id) });
    },
    onError: (e, startedAt) => {
      // Said once, loudly; it tries again at the next change or with Try again.
      if (!failed) loudError("Could not save the markup", e);
      setFailed({ rev: startedAt, why: errText(e) });
    },
  });
  // Something half done waits: a Line or an Area being drawn, a form open.
  const halfDone = lineDraft.length > 0 || drawing(areaDraw) || !!pending || !!measure;
  useEffect(() => {
    if (
      !autosaveDue({
        canEdit,
        dirty,
        saving: save.isPending,
        halfDone,
        noPicture: !view || !imagery,
      }) ||
      failed?.rev === rev
    )
      return;
    const id = window.setTimeout(() => save.mutate(revRef.current), AUTOSAVE_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, dirty, rev, save.isPending, halfDone, !!view, !!imagery, failed?.rev]);
  // Leaving the page with a change not saved: the browser asks first.
  useEffect(() => {
    if (!dirty && !save.isPending) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, save.isPending]);
  // Closing the Aerial box (or leaving the ticket) with a change not yet saved saves it then.
  const flush = useRef<() => void>(() => {});
  flush.current = () => {
    if (dirty && !save.isPending && !halfDone && view && imagery) save.mutate(revRef.current);
  };
  useEffect(() => () => flush.current(), []);

  const pickDialog = (
    <Dialog open={pickOpen} onOpenChange={(o) => !pick.isPending && setPickOpen(o)}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Pick the building</DialogTitle>
          <DialogDescription>
            {!view && data.nearRough ? `${pickRoughLine(data.nearPlace)} ` : ""}
            Zoom in until the building outlines show, then tap inside the roof.
          </DialogDescription>
        </DialogHeader>
        {noAddressNote}
        {pickOpen && (
          <Suspense
            fallback={
              <p className="flex h-[60vh] items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading the map…
              </p>
            }
          >
            <ProspectMap
              buildings={[]}
              selectedId={null}
              onSelect={() => {}}
              onTapEmpty={(lng, lat) => {
                if (!pick.isPending) pick.mutate({ lat, lng });
              }}
              // Nothing found but the street is on the map (owner, Oct 26): open there.
              // No address at all and the phone said where it is (Nov 19): open there.
              focus={
                view ? { lat: view.center[1], lng: view.center[0] } : (data.near ?? hereAt ?? null)
              }
              // Only the town or zip code is known (Nov 19): open over the town, with no pin.
              // The phone's own position: the roofs around it, with no pin either.
              focusRough={!view && (data.nearRough ? true : !data.near && hereAt ? "here" : false)}
              // On the roof the phone knows where the building is: a "where am I" button.
              locateMe
              fitTo={view || data.near || hereAt ? undefined : data.addressState}
              className="h-[60vh] w-full rounded-md border"
            />
          </Suspense>
        )}
        {pick.isPending && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Reading the outline…
          </p>
        )}
      </DialogContent>
    </Dialog>
  );

  if (!view || !imagery)
    return (
      <div className="space-y-2 text-sm">
        <p className="font-medium">
          {data.noAddress ? "No address on this property" : "No aerial for this address"}
        </p>
        {/* Nothing to look up is said as it is (Nov 19), not as a lookup that found nothing. */}
        {!data.noAddress && (
          <p className="text-muted-foreground">
            {data.address ? `${data.address}. ` : ""}
            {data.note ?? "Nothing in our map data matches it."}
          </p>
        )}
        {!pickOpen && noAddressNote}
        <Button type="button" variant="outline" onClick={openPicker}>
          <Building2 className="mr-2 h-4 w-4" /> Pick the building on the map
        </Button>
        {pickDialog}
      </div>
    );

  const tags = tagRows(history.annotations);
  const texts = textRows(history.annotations);
  const areas = areaRows(history.annotations, view.zoom);
  const how =
    building?.how === "picked"
      ? "picked on the map"
      : building?.how === "photo_gps"
        ? "where the ticket's photos were taken"
        : building?.how === "address"
          ? "matched to the address"
          : null;

  return (
    <div className="space-y-3">
      {data.note && !data.saved && <p className="text-xs text-muted-foreground">{data.note}</p>}
      {canEdit && (
        <Toolbar
          tool={tool}
          onTool={(t) => {
            setTool(t);
            setPending(null);
            setMeasure(null);
            setLineDraft([]);
            areaInput({ type: "cancel" });
          }}
          snap={areaDraw.snap}
          onSnap={(on) => areaInput({ type: "snap", on })}
          color={color}
          onColor={setColor}
          canUndo={history.past.length > 0 || areaDraw.points.length > 0 || lineDraft.length > 0}
          onUndo={() =>
            // A point of the Line or a corner of the area in progress first, then the marks.
            lineDraft.length > 0
              ? setLineDraft(lineDraft.slice(0, -1))
              : areaRef.current.points.length > 0
                ? areaInput({ type: "undo" })
                : dispatch({ type: "undo" })
          }
          canClear={history.annotations.length > 0 || drawing(areaDraw) || lineDraft.length > 0}
          onClear={() => {
            setLineDraft([]);
            setMeasure(null);
            if (!history.annotations.length) {
              areaInput({ type: "cancel" });
              return;
            }
            if (window.confirm("Clear every mark and issue? (Undo brings them back.)")) {
              areaInput({ type: "cancel" });
              dispatch({ type: "clear" });
            }
          }}
        />
      )}
      {canEdit && tool === "area" && (
        <p className="text-xs text-muted-foreground">
          Tap each corner, or hold and drag for a rectangle. Tap the first corner, double-tap or
          right-click to finish · Esc cancels.
        </p>
      )}
      {canEdit && tool === "line" && (
        <div className="flex flex-wrap items-center gap-2" data-hint="line">
          <p className="flex-1 text-xs text-muted-foreground">{LINE_HINT}</p>
          {lineDraft.length > 0 && (
            <>
              <Button
                type="button"
                className="h-11 px-4"
                disabled={lineDraft.length < 2}
                onClick={() => finishLine()}
                data-action="finish-line"
              >
                Finish line
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-11"
                onClick={() => setLineDraft([])}
                data-action="cancel-line"
              >
                Cancel
              </Button>
            </>
          )}
        </div>
      )}
      {canEdit && tool === "move" && (
        <p className="text-xs text-muted-foreground" data-hint="move">
          {MOVE_HINT}
        </p>
      )}
      {canEdit && tool === "count" && (
        <p className="text-xs text-muted-foreground" data-hint="count">
          {COUNT_HINT}
        </p>
      )}
      <div ref={stageBox}>
        <Stage
          view={view}
          sources={imagery.sources}
          annotations={history.annotations}
          tool={canEdit ? tool : "move"}
          color={color}
          areaDraw={areaDraw}
          onArea={areaInput}
          onView={setView}
          onPlace={(kind, at) =>
            // On a phone a tap on the picture while the sheet is open moves the tag there and
            // keeps what was typed (a wrong spot is one tap to put right).
            setPending(
              coarse && pending && pending.kind === kind
                ? { ...pending, at }
                : { kind, at, label: "" },
            )
          }
          lineDraft={lineDraft}
          onLineTap={(at, ends) => {
            if (measure) return;
            if (ends) finishLine();
            else setLineDraft([...lineDraft, at]);
          }}
          onCountTap={(at) =>
            // As a tag on a phone: a tap while the sheet is open moves the new Count there. One
            // being changed stays where it is until its form is closed.
            !measure?.editId &&
            setMeasure(
              measure?.kind === "count" && !measure.editId
                ? { ...measure, at }
                : { kind: "count", at, form: { role: lastCountRole, boxes: {}, label: "" } },
            )
          }
          measure={measure}
          onMoveMark={
            canEdit
              ? (id, at) => {
                  const m = history.annotations.find((a) => a.id === id);
                  if (m) dispatch({ type: "update", annotation: movedMark(m, at) });
                }
              : undefined
          }
          flash={flash}
          draft={pending}
        >
          {pending &&
            canEdit &&
            (() => {
              const [x, y] = project(view, pending.at);
              const pos = placePercent(x, y, view);
              if (coarse)
                return (
                  <>
                    <span
                      ref={spot}
                      className="pointer-events-none absolute h-0 w-0"
                      style={pos}
                      data-spot="new-label"
                    />
                    {pending.kind === "text" && pending.label && (
                      // The words where they will go, as they are typed in the sheet.
                      <span
                        className="pointer-events-none absolute -translate-y-1/2 whitespace-nowrap text-xl font-bold"
                        style={{
                          ...pos,
                          color: colorHex(color),
                          textShadow: "0 0 3px #000, 0 0 3px #000",
                        }}
                        aria-hidden
                      >
                        {pending.label}
                      </span>
                    )}
                    <Sheet open modal={false} onOpenChange={(o) => !o && setPending(null)}>
                      <SheetContent
                        ref={sheetBox}
                        side="bottom"
                        className="max-h-[70vh] overflow-y-auto rounded-t-xl px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-neutral-700 [&>button]:right-1 [&>button]:top-1 [&>button]:flex [&>button]:h-[44px] [&>button]:w-[44px] [&>button]:items-center [&>button]:justify-center"
                        style={sheetStyleFor(keyboard)}
                        data-sheet="place-label"
                        data-kind={pending.kind}
                        onOpenAutoFocus={(e) => {
                          // A tag: no keyboard until the label box is tapped (the ready-made
                          // labels are a thumb away and the picture stays in view). A text has
                          // to be typed, so its box takes the keyboard at once.
                          e.preventDefault();
                          if (pending.kind === "text") sheetInput.current?.focus();
                        }}
                        onEscapeKeyDown={() => setPending(null)}
                        onInteractOutside={(e) => {
                          // A tap on the picture moves the tag (onPlace); the sheet stays.
                          const t = e.target;
                          if (t instanceof Node && stageBox.current?.contains(t)) {
                            e.preventDefault();
                            return;
                          }
                          // A tap elsewhere: keep a labelled one, drop an unlabelled one.
                          e.preventDefault();
                          addPending({ label: pending.label, note: "" });
                        }}
                      >
                        <SheetHeader className="space-y-0 pr-8 text-left">
                          <SheetTitle className="text-base">
                            {pending.kind === "pin" ? "New issue" : "New text"}
                          </SheetTitle>
                          <SheetDescription className="text-xs">
                            Goes where you tapped. Tap the picture to move it.
                          </SheetDescription>
                        </SheetHeader>
                        <PlaceForm
                          kind={pending.kind}
                          phone
                          inputRef={sheetInput}
                          label={pending.label}
                          onLabel={(label) => setPending({ ...pending, label })}
                          onAdd={addPending}
                          onCancel={() => setPending(null)}
                        />
                      </SheetContent>
                    </Sheet>
                  </>
                );
              if (pending.kind === "pin")
                return (
                  <Popover open modal={false}>
                    <PopoverAnchor asChild>
                      <span className="pointer-events-none absolute h-0 w-0" style={pos} />
                    </PopoverAnchor>
                    <PopoverContent
                      side={popoverSide(x, view.width)}
                      align="start"
                      sideOffset={22}
                      className="w-80 p-3"
                      onEscapeKeyDown={() => setPending(null)}
                      // A click elsewhere: keep a labelled tag, drop an unlabelled one (a click
                      // on the picture then places the next tag).
                      onInteractOutside={() => addPending({ label: pending.label, note: "" })}
                    >
                      <PlaceForm
                        kind="pin"
                        label={pending.label}
                        onLabel={(label) => setPending({ ...pending, label })}
                        onAdd={addPending}
                        onCancel={() => setPending(null)}
                      />
                    </PopoverContent>
                  </Popover>
                );
              return (
                <div className="absolute -translate-y-1/2" style={pos}>
                  <input
                    aria-label="Text on the picture"
                    autoFocus
                    maxLength={TEXT_MAX}
                    value={pending.label}
                    onChange={(e) => setPending({ ...pending, label: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addPending({ label: pending.label, note: "" });
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setPending(null);
                      }
                    }}
                    onBlur={() => addPending({ label: pending.label, note: "" })}
                    className="rounded border border-dashed border-white/70 bg-black/30 px-1 text-xl font-bold outline-none"
                    style={{
                      color: colorHex(color),
                      textShadow: "0 0 3px #000, 0 0 3px #000",
                      width: `${textBoxWidthCh(pending.label)}ch`,
                    }}
                  />
                </div>
              );
            })()}
          {measure &&
            canEdit &&
            (() => {
              const [x, y] = project(view, pendingSpot(measure));
              const pos = placePercent(x, y, view);
              const form = (phone: boolean) => (
                <MeasureForm
                  key={measure.editId ?? "new"}
                  pending={measure}
                  phone={phone}
                  onForm={(f) => setMeasure({ ...measure, form: f })}
                  onDone={doneMeasure}
                  onCancel={() => setMeasure(null)}
                  onRemove={
                    measure.editId
                      ? () => {
                          dispatch({ type: "remove", id: measure.editId! });
                          setMeasure(null);
                        }
                      : undefined
                  }
                />
              );
              if (coarse)
                return (
                  <>
                    <span
                      ref={spot}
                      className="pointer-events-none absolute h-0 w-0"
                      style={pos}
                      data-spot="new-measure"
                    />
                    <Sheet open modal={false} onOpenChange={(o) => !o && setMeasure(null)}>
                      <SheetContent
                        ref={sheetBox}
                        side="bottom"
                        className="max-h-[75vh] overflow-y-auto rounded-t-xl px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-neutral-700 [&>button]:right-1 [&>button]:top-1 [&>button]:flex [&>button]:h-[44px] [&>button]:w-[44px] [&>button]:items-center [&>button]:justify-center"
                        style={sheetStyleFor(keyboard)}
                        data-sheet="measure"
                        onOpenAutoFocus={(e) => e.preventDefault()}
                        onEscapeKeyDown={() => setMeasure(null)}
                        onInteractOutside={(e) => {
                          // A tap on the picture moves a new Count (onCountTap); the sheet stays.
                          e.preventDefault();
                        }}
                      >
                        <SheetHeader className="space-y-0 pr-8 text-left">
                          <SheetTitle className="text-base">
                            {measure.kind === "run" ? "What is this line?" : "What is this?"}
                          </SheetTitle>
                          <SheetDescription className="text-xs">
                            {measure.kind === "count" && !measure.editId
                              ? "Tap the picture to move it."
                              : "Pick what it is. Sizes you leave blank are not measured."}
                          </SheetDescription>
                        </SheetHeader>
                        {form(true)}
                      </SheetContent>
                    </Sheet>
                  </>
                );
              return (
                <Popover open modal={false}>
                  <PopoverAnchor asChild>
                    <span className="pointer-events-none absolute h-0 w-0" style={pos} />
                  </PopoverAnchor>
                  <PopoverContent
                    side={popoverSide(x, view.width)}
                    align="start"
                    sideOffset={18}
                    className="w-96 p-3"
                    onEscapeKeyDown={() => setMeasure(null)}
                    // A click elsewhere leaves the form open: it holds sizes being typed.
                    onInteractOutside={(e) => e.preventDefault()}
                    onOpenAutoFocus={(e) => e.preventDefault()}
                  >
                    {form(false)}
                  </PopoverContent>
                </Popover>
              );
            })()}
        </Stage>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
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
            title="Fit the building"
            onClick={() => setView(viewFor(polys, view.center))}
          >
            <Scan className="mr-1 h-4 w-4" /> Fit
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={openPicker}>
          <Building2 className="mr-1 h-4 w-4" />{" "}
          {building ? "Different building" : "Pick the building"}
        </Button>
        <span className="text-xs text-muted-foreground">
          {imagery.sources.map((s) => s.credit).join(" · ")}
        </span>
      </div>
      <p className="text-sm">
        {area ? (
          <>
            <span className="font-medium">{footprintLabel(area)}</span>{" "}
            <span className="text-muted-foreground">
              (the outline seen from above — not a roof measurement)
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">No building outline on this picture.</span>
        )}
        {how && <span className="text-muted-foreground"> · Building {how}.</span>}
      </p>

      {areas.rows.length > 0 && (
        <div className="space-y-1 text-sm">
          <ol className="space-y-1" aria-label="Areas">
            {areas.rows.map((r) => (
              <li key={r.mark.id} className="flex items-center gap-2 rounded-md border px-2 py-1.5">
                <span
                  className="h-4 w-4 shrink-0 rounded-sm border-2"
                  style={{
                    borderColor: colorHex(r.mark.color),
                    background: colorFill(r.mark.color, AREA_FILL_ALPHA),
                  }}
                />
                <span className="flex-1 font-medium">Area {r.n}</span>
                <span className="tabular-nums">{areaLabel(r.sqft)}</span>
                {canEdit && (
                  <button
                    type="button"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded hover:bg-muted"
                    aria-label={`Remove area ${r.n}`}
                    onClick={() => dispatch({ type: "remove", id: r.mark.id })}
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ol>
          <p className={`flex items-center gap-2 px-2 font-medium ${canEdit ? "pr-11" : ""}`}>
            <span className="flex-1">Total</span>
            <span className="tabular-nums">{areaLabel(areas.total)}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            Measured on the aerial: flat, as seen from above (no pitch).
          </p>
        </div>
      )}

      <MeasureLists
        annotations={history.annotations}
        canEdit={canEdit}
        onShow={showMark}
        onEdit={editMark}
        onRemove={(id) => {
          if (measure?.editId === id) setMeasure(null);
          dispatch({ type: "remove", id });
        }}
      />

      {tags.length > 0 && (
        <div className="space-y-1 text-sm">
          <p className="text-xs font-medium text-muted-foreground">Issues</p>
          <ol className="space-y-1" aria-label="Issues">
            {tags.map((r) => (
              <li key={r.mark.id} className="flex items-start gap-2 rounded-md border px-2 py-1.5">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  title="Show it on the picture"
                  onClick={() => showMark(r.mark)}
                >
                  <MarkDot color={r.mark.color} />
                  <span className="min-w-0 flex-1 break-words">
                    <span className="font-medium">
                      {r.n}. {r.mark.label}
                    </span>
                    {r.mark.note && <span className="text-muted-foreground"> — {r.mark.note}</span>}
                  </span>
                </button>
                {canEdit && (
                  <RemoveButton
                    label={`Remove issue ${r.n}`}
                    onClick={() => dispatch({ type: "remove", id: r.mark.id })}
                  />
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      {texts.length > 0 && (
        <div className="space-y-1 text-sm">
          <p className="text-xs font-medium text-muted-foreground">Text</p>
          <ul className="space-y-1" aria-label="Text">
            {texts.map((r) => (
              <li key={r.mark.id} className="flex items-start gap-2 rounded-md border px-2 py-1.5">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  title="Show it on the picture"
                  onClick={() => showMark(r.mark)}
                >
                  <MarkDot color={r.mark.color} />
                  <span className="min-w-0 flex-1 break-words">{r.text}</span>
                </button>
                {canEdit && (
                  <RemoveButton
                    label={`Remove text ${r.text}`}
                    onClick={() => dispatch({ type: "remove", id: r.mark.id })}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <span
          className={`flex items-center gap-1 text-xs ${failed ? "font-medium text-destructive" : "text-muted-foreground"}`}
          data-autosave={failed ? "failed" : save.isPending || dirty ? "saving" : "saved"}
          role="status"
        >
          {save.isPending && <Loader2 className="h-3 w-3 animate-spin" />}
          {markupSummary(history.annotations)} ·{" "}
          {canEdit
            ? autosaveLine({
                dirty,
                saving: save.isPending,
                halfDone,
                failed: failed?.why ?? null,
                savedWhen: savedAt ? whenShort(savedAt) : null,
              })
            : savedAt
              ? `saved ${whenShort(savedAt)}`
              : ""}
        </span>
        {failed && canEdit && (
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={save.isPending}
            onClick={() => save.mutate(revRef.current)}
          >
            <Save className="mr-2 h-4 w-4" /> Try again
          </Button>
        )}
        {data.saved && <PhotoThumb photo={data.saved.photo} size="sm" />}
        {mayTakeoff && (
          <OpenAsTakeoff
            job={job}
            view={view}
            sources={imagery.sources}
            annotations={history.annotations}
            address={data.address ?? ""}
          />
        )}
      </div>
      {pickDialog}
    </div>
  );
}

/** No Line in progress (a stable empty list for Stage's default). */
const NO_POINTS: readonly LngLat[] = [];

/** How long a mark pulses after its row is clicked. */
const FLASH_MS = 1500;

/** A mark's colour, as a dot beside its row. */
function MarkDot({ color }: { color: MarkupColor }) {
  return (
    <span
      className="mt-0.5 h-4 w-4 shrink-0 rounded-full border border-black/60"
      style={{ background: colorHex(color) }}
    />
  );
}

/** The × on a row of the lists under the picture (through the history: Undo brings it back). */
function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded hover:bg-muted"
      aria-label={label}
      onClick={onClick}
    >
      <X className="h-4 w-4" />
    </button>
  );
}

function Toolbar(props: {
  tool: Tool;
  onTool: (t: Tool) => void;
  /** The Area tool's Snap: sides square up within 7° (on) or land as tapped (off). */
  snap: boolean;
  onSnap: (on: boolean) => void;
  color: MarkupColor;
  onColor: (c: MarkupColor) => void;
  canUndo: boolean;
  onUndo: () => void;
  canClear: boolean;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Tool">
        {TOOLS.map((t) => (
          <Button
            key={t.id}
            type="button"
            size="sm"
            variant={props.tool === t.id ? "default" : "outline"}
            aria-pressed={props.tool === t.id}
            className="h-10 px-3"
            onClick={() => props.onTool(t.id)}
          >
            <t.icon className="mr-1 h-4 w-4" /> {t.label}
          </Button>
        ))}
        {props.tool === "area" && (
          <Button
            type="button"
            size="sm"
            variant={props.snap ? "default" : "outline"}
            aria-pressed={props.snap}
            className="h-10 px-3"
            title={
              props.snap
                ? "Snap on: sides square up within 7°. Turn off for a building that sits at a slight angle. Corners always link to existing areas."
                : "Snap off: sides keep the angle you tap. Corners always link to existing areas."
            }
            onClick={() => props.onSnap(!props.snap)}
          >
            <Magnet className="mr-1 h-4 w-4" /> Snap {props.snap ? "on" : "off"}
          </Button>
        )}
      </div>
      <div className="flex gap-1" role="group" aria-label="Colour">
        {MARKUP_COLORS.map((c) => (
          <button
            key={c.id}
            type="button"
            title={c.label}
            aria-label={c.label}
            aria-pressed={props.color === c.id}
            className={`h-9 w-9 rounded-full border-2 ${props.color === c.id ? "border-foreground ring-2 ring-ring ring-offset-2" : "border-muted-foreground/40"}`}
            style={{ background: c.hex }}
            onClick={() => props.onColor(c.id)}
          />
        ))}
      </div>
      <div className="flex gap-1">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-10"
          disabled={!props.canUndo}
          onClick={props.onUndo}
        >
          <Undo2 className="mr-1 h-4 w-4" /> Undo
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-10"
          disabled={!props.canClear}
          onClick={props.onClear}
        >
          <Eraser className="mr-1 h-4 w-4" /> Clear
        </Button>
      </div>
    </div>
  );
}

/**
 * The picture: imagery tiles, the outline and the marks in one SVG that scales to the screen.
 * Exported (Nov 30, 2026) for the Roof Care plan's "Measure on the aerial" window
 * (components/roof-care/measure-roof.tsx), which draws areas on the same picture with the same
 * Area tool. Nothing about it changed for the ticket.
 */
export function Stage({
  view,
  sources,
  annotations: given,
  tool,
  color,
  areaDraw,
  onArea,
  onView,
  onPlace,
  lineDraft = NO_POINTS,
  onLineTap,
  onCountTap,
  measure = null,
  onMoveMark,
  flash,
  draft,
  onPicture,
  children,
}: {
  view: AerialView;
  sources: ImagerySource[];
  annotations: Annotation[];
  tool: Tool;
  color: MarkupColor;
  areaDraw: AreaDraw;
  onArea: (a: AreaDrawAction) => void;
  onView: (v: AerialView) => void;
  onPlace: (kind: "pin" | "text", at: LngLat) => void;
  /** The Line in progress (Dec 2, 2026); the measure window has no Line tool. */
  lineDraft?: readonly LngLat[];
  /** A Line tap: where it landed (on a corner when near one), and whether it ends the Line. */
  onLineTap?: (at: LngLat, ends: boolean) => void;
  /** A Count tap: where it goes. */
  onCountTap?: (at: LngLat) => void;
  /** A Line or a Count being named in its form. */
  measure?: MeasurePending | null;
  /**
   * A Tag, Text or Count dragged with the Move tool to a new spot (Dec 3, 2026: "you cant move
   * the text once you have it on there"). Absent: nothing moves (a read-only ticket).
   */
  onMoveMark?: ((id: string, at: LngLat) => void) | undefined;
  /** The mark to pulse (its row was clicked), or null. */
  flash: string | null;
  /** A tag being placed (owner, Oct 8): drawn at once, with its label as it is typed. */
  draft: { kind: "pin" | "text"; at: LngLat; label: string } | null;
  /**
   * How the picture's tiles in view came in (Nov 30, 2026 audit, fault 15d): how many there
   * are, how many loaded and how many failed. Told again whenever one answers or the view moves
   * onto other tiles. The picture said nothing when its tiles failed: a dark box that could
   * still be drawn on. The ticket's Aerial does not ask; the Roof Care measure window does.
   */
  onPicture?: (t: { tiles: number; loaded: number; failed: number }) => void;
  /** Overlays positioned over the picture's box (the tag's menu, the text box). */
  children?: React.ReactNode;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; view: AerialView } | null>(null);
  /** The pointer holding an Area press (a second finger is ignored). */
  const areaPointer = useRef<number | null>(null);
  /** Screen px per view px (the SVG is stretched to the screen): on-screen tolerances. */
  const [scale, setScale] = useState(1);
  const [touch, setTouch] = useState(false);
  /** The mouse over the picture while the Line tool is on (the live side); never a finger. */
  const [hover, setHover] = useState<Pt | null>(null);
  /** A Tag, Text or Count being dragged with the Move tool: drawn where it is being taken. */
  const [markDrag, setMarkDrag] = useState<{ id: string; at: LngLat; moved: boolean } | null>(null);
  const markDragRef = useRef<{ id: string; from: Pt; at: LngLat; moved: boolean } | null>(null);
  const annotations = useMemo(
    () =>
      markDrag ? given.map((a) => (a.id === markDrag.id ? movedMark(a, markDrag.at) : a)) : given,
    [given, markDrag],
  );
  const tiles = sources.flatMap((s) => tilesForView(view, s));
  // How each tile in view ended: true loaded, false failed, absent still on its way. A tile
  // that leaves the view is forgotten: it is asked for again when it comes back.
  const tileEnds = useRef(new Map<string, boolean>());
  const tellPicture = useRef(() => {});
  tellPicture.current = () => {
    if (!onPicture) return;
    const inView = new Set(tiles.map((t) => t.key));
    for (const key of [...tileEnds.current.keys()])
      if (!inView.has(key)) tileEnds.current.delete(key);
    let loaded = 0;
    let failed = 0;
    for (const ok of tileEnds.current.values()) {
      if (ok) loaded++;
      else failed++;
    }
    onPicture({ tiles: inView.size, loaded, failed });
  };
  const tileEnded = (key: string, ok: boolean) => {
    tileEnds.current.set(key, ok);
    tellPicture.current();
  };
  const tileKeys = tiles.map((t) => t.key).join(" ");
  useEffect(() => {
    tellPicture.current();
  }, [tileKeys]);
  const px = (p: LngLat) => project(view, p);
  const numbers = tagNumbers(annotations);
  // What a new area's corners link to: the saved areas' corners on this view.
  const links = useMemo(() => areaLinkPolys(annotations, view), [annotations, view]);
  const flashed = flash ? annotations.find((a) => a.id === flash) : undefined;

  const toView = (e: React.PointerEvent): Pt => {
    const r = svg.current!.getBoundingClientRect();
    const k = screenScale(r, view);
    if (k > 0 && Math.abs(k - scale) > 1e-6) setScale(k);
    return screenToView(r, view, e.clientX, e.clientY);
  };
  // Pinch to zoom (Dec 3, 2026; src/lib/aerial-pinch.ts): the fingers on the picture, the pinch
  // in progress (its start in the picture box's own px and in view px), and a one-finger tap that
  // waits for its lift so the first finger of a pinch never places anything.
  const fingers = useRef(new Map<number, Pt>());
  const pinch = useRef<{
    d0: number;
    from: Pt;
    fromView: Pt;
    view: AerialView;
    to: Pt;
    scale: number;
  } | null>(null);
  const [pinchStyle, setPinchStyle] = useState<{
    transform: string;
    transformOrigin: string;
  } | null>(null);
  const tapWait = useRef<{ id: number; sx: number; sy: number; p: Pt } | null>(null);
  /** The picture's box as laid out (the SVG itself is stretched during a pinch). */
  const boxRect = () => (svg.current?.parentElement ?? svg.current!).getBoundingClientRect();
  const fingerPair = (): { mid: Pt; d: number } | null => {
    const [a, b] = [...fingers.current.values()];
    if (!a || !b) return null;
    return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  };
  const startPinch = () => {
    const pair = fingerPair();
    if (!pair || pair.d <= 0) return;
    // Whatever the first finger started is dropped: a pinch never draws, moves a mark or pans.
    tapWait.current = null;
    drag.current = null;
    if (markDragRef.current) {
      markDragRef.current = null;
      setMarkDrag(null);
    }
    if (areaPointer.current !== null) {
      areaPointer.current = null;
      onArea({ type: "lift" });
    }
    const r = boxRect();
    const from: Pt = [pair.mid[0] - r.left, pair.mid[1] - r.top];
    pinch.current = {
      d0: pair.d,
      from,
      fromView: screenToView(r, view, pair.mid[0], pair.mid[1]),
      view,
      to: from,
      scale: 1,
    };
    setPinchStyle(pinchCss(from, from, 1));
  };
  /** A tap with a Tag, Text, Count or Line tool at `p` (view px). */
  const tapAt = (p: Pt) => {
    if (tool === "pin" || tool === "text") {
      onPlace(tool, unproject(view, p[0], p[1]));
      return;
    }
    if (tool === "count") {
      onCountTap?.(unproject(view, p[0], p[1]));
      return;
    }
    // The Line: a tap near a corner joins it; a tap on the last point (or a double-tap) ends it.
    const r = svg.current!.getBoundingClientRect();
    const k = screenScale(r, view) || scale;
    const tol = LINE_JOIN_PX / k;
    if (tapsLastPoint(view, p, tol, lineDraft)) {
      onLineTap?.(lineDraft[lineDraft.length - 1]!, true);
      return;
    }
    onLineTap?.(lineTapAt(view, p, tol, annotations, lineDraft).at, false);
  };
  const tapTool = tool === "pin" || tool === "text" || tool === "count" || tool === "line";
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === "area" && e.button === 2) {
      // Right-click: finish the area (the takeoff's "Stop").
      e.preventDefault();
      onArea({ type: "close" });
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    const p = toView(e);
    if (e.pointerType === "touch") {
      fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
      svg.current?.setPointerCapture?.(e.pointerId);
      if (fingers.current.size === 2) {
        startPinch();
        return;
      }
      if (fingers.current.size > 2 || pinch.current) return;
      if (tapTool) {
        tapWait.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, p };
        return;
      }
    }
    if (tapTool) {
      tapAt(p);
      return;
    }
    if (tool === "area") {
      if (areaPointer.current !== null) return;
      areaPointer.current = e.pointerId;
      setTouch(e.pointerType === "touch");
      svg.current?.setPointerCapture(e.pointerId);
      onArea({ type: "down", p, sx: e.clientX, sy: e.clientY });
      return;
    }
    svg.current?.setPointerCapture(e.pointerId);
    // The Move tool: a press on a Tag, Text or Count takes it; anywhere else moves the picture.
    const hitId = onMoveMark ? markAt(view, p, given, e.pointerType === "touch" ? 14 : 6) : null;
    const hitMark = hitId ? given.find((a) => a.id === hitId) : undefined;
    if (hitMark && "at" in hitMark) {
      markDragRef.current = { id: hitMark.id, from: p, at: hitMark.at, moved: false };
      setMarkDrag({ id: hitMark.id, at: hitMark.at, moved: false });
      return;
    }
    drag.current = { x: p[0], y: p[1], view };
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "touch" && fingers.current.has(e.pointerId)) {
      fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
      const pc = pinch.current;
      if (pc) {
        const pair = fingerPair();
        if (!pair) return;
        const r = boxRect();
        const to: Pt = [pair.mid[0] - r.left, pair.mid[1] - r.top];
        const sc = pair.d / pc.d0;
        pinch.current = { ...pc, to, scale: sc };
        setPinchStyle(pinchCss(pc.from, to, sc));
        return;
      }
      const tw = tapWait.current;
      if (
        tw &&
        tw.id === e.pointerId &&
        Math.hypot(e.clientX - tw.sx, e.clientY - tw.sy) > TAP_SLOP_PX
      )
        tapWait.current = null;
    }
    const p = toView(e);
    const md = markDragRef.current;
    if (md) {
      // A few pixels of wobble is still a press, not a move.
      const moved = md.moved || Math.hypot(p[0] - md.from[0], p[1] - md.from[1]) > 3;
      const at = unproject(view, p[0], p[1]);
      markDragRef.current = { ...md, at, moved };
      setMarkDrag({ id: md.id, at, moved });
      return;
    }
    if (drag.current) {
      const d = drag.current;
      onView(panView(d.view, p[0] - d.x, p[1] - d.y));
      return;
    }
    if (tool === "line") {
      setHover(e.pointerType === "mouse" && lineDraft.length > 0 ? p : null);
      return;
    }
    if (tool !== "area") return;
    if (areaPointer.current !== null && e.pointerId !== areaPointer.current) return;
    if (areaPointer.current === null && e.pointerType === "touch") return;
    onArea({ type: "move", p, sx: e.clientX, sy: e.clientY });
  };
  const up = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "touch") fingers.current.delete(e.pointerId);
    const pc = pinch.current;
    if (pc) {
      // The first finger to lift ends the pinch on the nearest whole zoom level.
      if (fingers.current.size < 2) {
        pinch.current = null;
        setPinchStyle(null);
        const r = boxRect();
        const endMid = screenToView(r, pc.view, pc.to[0] + r.left, pc.to[1] + r.top);
        onView(pinchedView(pc.view, pc.fromView, endMid, pc.scale));
      }
      return;
    }
    const tw = tapWait.current;
    if (tw && tw.id === e.pointerId) {
      tapWait.current = null;
      if (e.type !== "pointercancel") tapAt(tw.p);
      return;
    }
    drag.current = null;
    const md = markDragRef.current;
    if (md) {
      markDragRef.current = null;
      setMarkDrag(null);
      if (md.moved && e.type !== "pointercancel") onMoveMark?.(md.id, md.at);
      return;
    }
    if (areaPointer.current === null || e.pointerId !== areaPointer.current) return;
    areaPointer.current = null;
    if (e.type === "pointercancel") {
      onArea({ type: "lift" });
      return;
    }
    const r = svg.current?.getBoundingClientRect();
    const k = (r && screenScale(r, view)) || scale;
    onArea({ type: "up", p: toView(e), scale: k, touch: e.pointerType === "touch", links });
  };

  const cursor = tool === "move" ? "grab" : tool === "text" ? "text" : "crosshair";
  const lineOf = (key: string, pts: [number, number][], c: string) => (
    <g key={key}>
      <path
        d={pathD(pts)}
        fill="none"
        stroke="rgba(0,0,0,0.55)"
        strokeWidth={7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={pathD(pts)}
        fill="none"
        stroke={c}
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
  const halo = { paintOrder: "stroke" as const, stroke: "rgba(0,0,0,0.85)", strokeWidth: 4 };

  return (
    // Owner, Oct 1: the picture is capped at about half the screen's height and letterboxed
    // (4:3 kept, centred on the dark ground); zoom and Move work inside it. The SVG's own box
    // keeps the view's shape (its width is capped at the cap height, less the 2 px border,
    // × 4 / 3), so screenToView maps a pointer to view px at any rendered size.
    <div className="max-h-[min(60vh,560px)] overflow-hidden rounded-md border bg-neutral-800">
      {/* The picture's own box: the SVG fills it, and overlays (the tag's menu anchor, the text
        box) are placed over it by percentages (lib/aerial-place.ts). */}
      <div
        className="relative mx-auto"
        style={{
          maxWidth: `min(100%, calc((min(60vh, 560px) - 2px) * ${view.width / view.height}))`,
        }}
      >
        <svg
          ref={svg}
          viewBox={`0 0 ${view.width} ${view.height}`}
          className="block h-auto w-full touch-none select-none"
          style={{
            cursor,
            aspectRatio: `${view.width} / ${view.height}`,
            ...(pinchStyle ?? {}),
          }}
          role="img"
          aria-label="Aerial view of the property"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={() => {
            setHover(null);
            if (tool === "area" && areaPointer.current === null) onArea({ type: "leave" });
          }}
          onContextMenu={(e) => {
            // Right-click finishes an area: no browser menu over the picture.
            if (tool === "area") e.preventDefault();
          }}
        >
          {tiles.map((t) => (
            <image
              key={t.key}
              href={t.url}
              x={t.left}
              y={t.top}
              width={t.size}
              height={t.size}
              preserveAspectRatio="none"
              onLoad={() => tileEnded(t.key, true)}
              onError={() => tileEnded(t.key, false)}
            />
          ))}
          {annotations.map((a) => {
            if (a.kind !== "area") return null;
            const pts = a.points.map(px);
            const [lx, ly] = labelAt(pts);
            return (
              <g key={a.id}>
                <path
                  d={`${pathD(pts)} Z`}
                  fill={colorFill(a.color, AREA_FILL_ALPHA)}
                  stroke="rgba(0,0,0,0.55)"
                  strokeWidth={6}
                  strokeLinejoin="round"
                />
                <path
                  d={`${pathD(pts)} Z`}
                  fill="none"
                  stroke={colorHex(a.color)}
                  strokeWidth={3}
                  strokeLinejoin="round"
                />
                <text
                  x={lx}
                  y={ly}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={16}
                  fontWeight={700}
                  fill="#fff"
                  style={{ ...halo, pointerEvents: "none" }}
                >
                  {areaLabel(areaMarkSqFt(a, view.zoom))}
                </text>
              </g>
            );
          })}
          {annotations
            .filter((a) => a.kind === "free" || a.kind === "line")
            .map((a) =>
              a.kind === "free" || a.kind === "line"
                ? lineOf(a.id, a.points.map(px), colorHex(a.color))
                : null,
            )}
          {annotations.map((a) => {
            if (a.kind !== "text") return null;
            const [x, y] = px(a.at);
            return (
              <text
                key={a.id}
                x={x}
                y={y}
                fill={colorHex(a.color)}
                fontSize={20}
                fontWeight={700}
                dominantBaseline="middle"
                style={halo}
              >
                {a.text}
              </text>
            );
          })}
          {annotations.map((a) => {
            if (a.kind !== "pin") return null;
            const [x, y] = px(a.at);
            const dark = a.color === "white" || a.color === "yellow";
            return (
              <g key={a.id}>
                <circle
                  cx={x}
                  cy={y}
                  r={13}
                  fill={colorHex(a.color)}
                  stroke="#000"
                  strokeWidth={2}
                />
                <text
                  x={x}
                  y={y + 0.5}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={14}
                  fontWeight={700}
                  fill={dark ? "#000" : "#fff"}
                >
                  {numbers.get(a.id)}
                </text>
                <text
                  x={x + 17}
                  y={y}
                  dominantBaseline="middle"
                  fontSize={16}
                  fontWeight={700}
                  fill="#fff"
                  style={halo}
                >
                  {a.label}
                </text>
              </g>
            );
          })}
          <MeasureMarks
            view={view}
            annotations={annotations}
            lineDraft={lineDraft}
            hover={tool === "line" ? hover : null}
            pending={measure}
            color={color}
          />
          {tool === "area" && (
            <AreaDraft
              view={view}
              draw={areaDraw}
              scale={scale}
              touch={touch}
              color={color}
              links={links}
            />
          )}
          {draft && draft.kind === "pin" && (
            <g aria-label="New issue being placed">
              <circle
                cx={px(draft.at)[0]}
                cy={px(draft.at)[1]}
                r={13}
                fill={colorHex(color)}
                stroke="#000"
                strokeWidth={2}
              />
              <text
                x={px(draft.at)[0]}
                y={px(draft.at)[1] + 0.5}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={14}
                fontWeight={700}
                fill={color === "white" || color === "yellow" ? "#000" : "#fff"}
              >
                {numbers.size + 1}
              </text>
              {draft.label && (
                <text
                  x={px(draft.at)[0] + 17}
                  y={px(draft.at)[1]}
                  dominantBaseline="middle"
                  fontSize={16}
                  fontWeight={700}
                  fill="#fff"
                  style={halo}
                >
                  {draft.label}
                </text>
              )}
            </g>
          )}
          {flashed && (flashed.kind === "pin" || flashed.kind === "text") && (
            <FlashRing mark={flashed} at={px(flashed.at)} />
          )}
          {flashed && flashed.kind === "count" && <FlashRing mark={flashed} at={px(flashed.at)} />}
          {flashed && flashed.kind === "run" && (
            <path
              d={pathD(flashed.points.map(px))}
              fill="none"
              stroke="#fff"
              strokeWidth={10}
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ pointerEvents: "none" }}
            >
              <animate
                attributeName="opacity"
                values="1;0.15;1"
                dur="0.5s"
                repeatCount="indefinite"
              />
            </path>
          )}
        </svg>
        {children}
      </div>
    </div>
  );
}

/**
 * The area in progress: the drag-a-box rectangle, or the corners so far with the live side to
 * the target marker and the closing side dashed, its sq ft once it has three corners, and a ring
 * on the first corner when the next tap would close it.
 */
function AreaDraft({
  view,
  draw,
  scale,
  touch,
  color,
  links,
}: {
  view: AerialView;
  draw: AreaDraw;
  scale: number;
  touch: boolean;
  color: MarkupColor;
  /** The saved areas (view px) a corner links to. */
  links: AreaLinks;
}) {
  const c = colorHex(color);
  const rect = liveRect(draw, scale, links);
  const end = liveEnd(draw, scale, touch, links);
  // On an existing area's corner or side: a filled ring on the target marker says so.
  const linked = liveLinked(draw, scale, touch, links);
  const k = 1 / scale; // view px for one screen px
  const label = (pts: Pt[]) => {
    const [x, y] = labelAt(pts);
    return (
      <text
        x={x}
        y={y}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={16}
        fontWeight={700}
        fill="#fff"
        style={{
          paintOrder: "stroke",
          stroke: "rgba(0,0,0,0.85)",
          strokeWidth: 4,
          pointerEvents: "none",
        }}
      >
        {areaLabel(viewAreaSqFt(view, pts))}
      </text>
    );
  };
  if (rect)
    return (
      <g style={{ pointerEvents: "none" }}>
        <path
          d={`${pathD(rect)} Z`}
          fill={colorFill(color, AREA_FILL_ALPHA)}
          stroke={c}
          strokeWidth={3}
          strokeDasharray="8 5"
        />
        {label(rect)}
      </g>
    );
  const pts = draw.points;
  const shape = end && !(pts.length > 0 && end === pts[0]) ? [...pts, end] : pts;
  // liveEnd returns the first corner itself when the next tap would close the shape.
  const closes = pts.length >= 3 && end === pts[0];
  return (
    <g style={{ pointerEvents: "none" }}>
      {shape.length >= 3 && (
        <path d={`${pathD(shape)} Z`} fill={colorFill(color, AREA_FILL_ALPHA)} stroke="none" />
      )}
      {shape.length >= 2 && (
        <path
          d={pathD(shape)}
          fill="none"
          stroke={c}
          strokeWidth={3}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
      {shape.length >= 3 && (
        <path
          d={pathD([shape[shape.length - 1]!, shape[0]!])}
          fill="none"
          stroke={c}
          strokeWidth={2}
          strokeDasharray="6 5"
        />
      )}
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3.5 * k} fill={c} stroke="#000" strokeWidth={1 * k} />
      ))}
      {closes && pts[0] && (
        <circle
          cx={pts[0][0]}
          cy={pts[0][1]}
          r={10 * k}
          fill="none"
          stroke="#fff"
          strokeWidth={2 * k}
        />
      )}
      {shape.length >= 3 && label(shape)}
      {end && linked && (
        <circle
          cx={end[0]}
          cy={end[1]}
          r={5 * k}
          fill={colorFill(color, 0.6)}
          stroke={c}
          strokeWidth={2 * k}
        />
      )}
      {end && <TargetMarker at={end} zoom={scale} color={c} />}
    </g>
  );
}

/**
 * The pulse on a tag or a text mark whose row was clicked (shown for FLASH_MS): a ring that
 * swells around a tag's pin, a blinking box around a text mark's words.
 */
function FlashRing({ mark, at: [x, y] }: { mark: Annotation; at: [number, number] }) {
  const ring = { fill: "none", stroke: "#fff", strokeWidth: 3, pointerEvents: "none" as const };
  if (mark.kind === "text") {
    // The words are bold 20px from (x, y), vertically centred: about 0.62em per character.
    const w = Math.max(24, mark.text.length * 12.4) + 12;
    return (
      <rect x={x - 6} y={y - 16} width={w} height={32} rx={6} style={ring}>
        <animate attributeName="opacity" values="1;0.15;1" dur="0.5s" repeatCount="indefinite" />
      </rect>
    );
  }
  return (
    <circle cx={x} cy={y} r={18} style={ring}>
      <animate attributeName="r" values="16;30;16" dur="0.75s" repeatCount="indefinite" />
      <animate attributeName="opacity" values="1;0.3;1" dur="0.75s" repeatCount="indefinite" />
    </circle>
  );
}

/** A tag's label (preset chips or free text) and note, or a text label. */
/**
 * The tag's menu (owner, Oct 8: beside the tag, in a popover): the presets, the label (lifted,
 * so the pin on the picture shows it as it is typed), a note, Add / Cancel.
 */
function PlaceForm({
  kind,
  label,
  onLabel,
  onAdd,
  onCancel,
  phone = false,
  inputRef,
}: {
  kind: "pin" | "text";
  label: string;
  onLabel: (label: string) => void;
  onAdd: (f: { label: string; note: string }) => void;
  onCancel: () => void;
  /** The phone's bottom sheet (Nov 20): thumb-sized buttons, the note behind "Add a note". */
  phone?: boolean | undefined;
  inputRef?: React.RefObject<HTMLInputElement | null> | undefined;
}) {
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const setLabel = onLabel;
  const max = kind === "pin" ? TAG_LABEL_MAX : TEXT_MAX;
  const ok = label.trim().length > 0;
  if (phone)
    return (
      <form
        className="space-y-2 pt-2"
        data-form="place-label"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onAdd({ label: label.trim(), note: note.trim() });
        }}
      >
        {kind === "pin" && (
          <div className="flex flex-wrap gap-1.5" data-chips="presets">
            {TAG_PRESETS.map((t) => (
              <Button
                key={t}
                type="button"
                variant={label === t ? "default" : "outline"}
                aria-pressed={label === t}
                className="h-[44px] px-3 text-sm"
                onClick={() => setLabel(t)}
              >
                {t}
              </Button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <Input
            id="aerial-label"
            ref={inputRef}
            aria-label={kind === "pin" ? "Label" : "Text"}
            className="h-[44px] text-base"
            maxLength={max}
            value={label}
            placeholder={kind === "pin" ? "Or type your own" : "e.g. Leak here"}
            onChange={(e) => setLabel(e.target.value)}
          />
          <Button
            type="submit"
            className="h-[44px] shrink-0 px-5"
            disabled={!ok}
            data-action="done"
          >
            {kind === "pin" ? "Add issue" : "Add text"}
          </Button>
        </div>
        {kind === "pin" && (noteOpen || note) && (
          <div className="space-y-1">
            <Label htmlFor="aerial-note" className="text-xs">
              Note
            </Label>
            <Textarea
              id="aerial-note"
              rows={2}
              className="text-base"
              maxLength={TAG_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        )}
        <div className="flex gap-2">
          {kind === "pin" && !noteOpen && !note && (
            <Button
              type="button"
              variant="outline"
              className="h-[44px] flex-1"
              onClick={() => setNoteOpen(true)}
              data-action="add-note"
            >
              Add a note
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            className="h-[44px] flex-1"
            onClick={onCancel}
            data-action="cancel"
          >
            <Trash2 className="mr-1 h-4 w-4" /> Cancel
          </Button>
        </div>
      </form>
    );
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onAdd({ label: label.trim(), note: note.trim() });
      }}
    >
      <p className="text-sm font-medium">{kind === "pin" ? "New issue here" : "Text here"}</p>
      {kind === "pin" && (
        <div className="flex flex-wrap gap-1">
          {TAG_PRESETS.map((t) => (
            <Button
              key={t}
              type="button"
              size="sm"
              variant={label === t ? "default" : "outline"}
              className="h-8"
              onClick={() => setLabel(t)}
            >
              {t}
            </Button>
          ))}
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor="aerial-label" className="text-xs">
          {kind === "pin" ? "Label" : "Text"}
        </Label>
        <Input
          id="aerial-label"
          autoFocus
          className="h-10 text-base"
          maxLength={max}
          value={label}
          placeholder={kind === "pin" ? "e.g. Open seam" : ""}
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      {kind === "pin" && (
        <div className="space-y-1">
          <Label htmlFor="aerial-note" className="text-xs">
            Note
          </Label>
          <Textarea
            id="aerial-note"
            rows={2}
            className="text-base"
            maxLength={TAG_NOTE_MAX}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!ok}>
          {kind === "pin" ? "Add issue" : "Add text"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          <Trash2 className="mr-1 h-4 w-4" /> Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * The saved picture: the imagery (src/lib/aerial-png.ts, shared with the takeoff's "From an
 * address"), then the outline, marks, caption and the legend.
 */
async function renderAerialPng(
  view: AerialView,
  sources: ImagerySource[],
  markup: AerialMarkup,
  caption: string,
): Promise<Blob> {
  const { canvas, ctx } = await aerialImageryCanvas(
    view,
    sources,
    legendHeight(markup.annotations),
  );
  paintOverlay(ctx, view, markup, { caption: caption || null });
  return canvasToPng(canvas);
}
