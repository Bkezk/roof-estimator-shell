/**
 * Objects tab — every drawn object grouped by kind, and the editor for the selected one: an
 * area's per-side edge table and cut-outs, a linear's role (and parapet height), a count's role
 * and sizes. Number boxes stay blank when 0 (placeholder 0); nothing is prefilled.
 *
 * The edge table shows the lines along the area's sides (src/lib/takeoff/side-tags.ts): a side
 * with a parapet wall along it reads "Parapet wall" (and the wall's height), no blocking, locked
 * until the line changes; a side with a gutter along it has the drip edge pre-set (editable) and
 * a "gutter" tag. It shows exactly what the bid seed takes for each side.
 *
 * While "Edge from this area" is on, its panel takes the top of the tab instead of the selected
 * object's card (owner, Sep 30: "the pop-up is easy to miss"): one row per side — its letter,
 * length and a role Select (the linear roles, or Leave out) — a live summary of what Create
 * makes (one line per side; owner, Oct 27), an optional parapet height for the walls it makes,
 * and big Create / Cancel buttons. The session is the editor's, shared with the viewer.
 *
 * Owner, Oct 27: the Count tool reads "Penetrations". A Deficiency (a penetration role) card has
 * a note and a picture strip: "Add pictures" is a plain file input (accept image/*, no `capture`,
 * so a phone offers the camera or the camera roll), each picture is shrunk / converted and
 * uploaded straight into the "takeoffs" bucket (./deficiency-photos.ts) and kept on the object;
 * Remove drops it from the object and deletes the file best-effort; View opens the lightbox.
 * An edge line with several segments (from before lines were made per side) has "Split at
 * corners": one line per segment, one undo step.
 *
 * Owner, Oct 27 (later): a linear that is not a parapet has "Material (optional)" — a search box
 * over the whole price list (./material-picker.tsx); the pick is kept on the line
 * (`attrs.material`, a snapshot) and the bid import makes a priced line of it × the length in
 * feet (src/lib/takeoff/material.ts). Switching the role to Parapet drops it (a wall's material
 * is the bid's parapet system).
 *
 * Owner, Dec 3, 2026: text objects (words on the plan) are listed under "Text", after the
 * penetrations. The selected one's card has its words (retyped here; an empty box keeps the last
 * words, Delete removes the text), Smaller / Bigger and its colour. Never a quantity.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  Camera,
  Copy,
  Eye,
  ImagePlus,
  Loader2,
  Lock,
  Scissors,
  SquareDashed,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import { ARP_SIZE_OPTIONS, TERMINATION_OPTIONS } from "@/lib/engine/edges";
import {
  drawnSideLabels,
  edgeLengths,
  polygonArea,
  type OutlineEdgeOptions,
} from "@/lib/takeoff/geometry";
import {
  COUNT_ROLES,
  COUNT_ROLE_LABELS,
  DEFICIENCY_COLOR,
  LINEAR_ROLES,
  LINEAR_ROLE_LABELS,
  PIPE_SIZE_PICKS,
  feetPerPx,
  nextColor,
  slopeFactor,
  slopeFactorLabel,
  type CountRole,
  type LinearRole,
  type TakeoffObject,
  type TakeoffPage,
  type TakeoffQuantities,
  type TakeoffSetup,
} from "@/lib/takeoff/model";
import { areaSideRows, resetEdgesToDefaults } from "@/lib/takeoff/side-tags";
import {
  TEXT_COLORS,
  TEXT_MAX,
  TEXT_MAX_SIZE,
  TEXT_MIN_SIZE,
  cleanText,
  stepTextSize,
  textPreview,
  textSize,
  type TextObject,
} from "@/lib/takeoff/text";
import { removeTakeoffPhoto, takeoffPhotoUploadPath } from "@/lib/takeoff-photos.functions";
import { loudError } from "@/components/service/field-utils";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { pointerCloseAutoFocus } from "./focus";
import {
  addPhotos,
  imageFilesOf,
  preparePhoto,
  removePhoto,
  takePickedFiles,
  uploadTakeoffPhoto,
  useDeficiencyPhotoUrls,
  withNote,
} from "./deficiency-photos";
import { DrainFields } from "./drain-fields";
import { MaterialPicker } from "./material-picker";
import { Tip } from "./toolbar";
import {
  COUNT_BASE_NAMES,
  COUNT_ROLE_HINTS,
  LEAVE_OUT_HINT,
  LEFT_OUT_COLOR,
  LINEAR_BASE_NAMES,
  LINEAR_ROLE_COLORS,
  LINEAR_ROLE_HINTS,
  drainDefaults,
  defaultEdgeOptions,
  edgeLengthsFt,
  edgeSideRoles,
  edgeSummary,
  fmtFt,
  fmtNum,
  fmtSqFt,
  isDefaultName,
  lengthLabel,
  netAreaSqFt,
  polylineLengthPx,
  setEdgeSide,
  uniqueName,
  withDrainPick,
  withoutDrainPicks,
  type EdgeSession,
} from "./shapes";

type Update = (id: string, fn: (o: TakeoffObject) => TakeoffObject) => void;

export interface ObjectsTabProps {
  /** The takeoff (its deficiency pictures live under `<takeoffId>/photos/` in the bucket). */
  takeoffId: string;
  objects: readonly TakeoffObject[];
  pages: readonly TakeoffPage[];
  quantities: TakeoffQuantities;
  /** The takeoff's setup: a penetration switched to Drain takes its drain defaults. */
  setup: TakeoffSetup;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onUpdate: Update;
  onDelete: (id: string) => void;
  /** "Split at corners": an edge line with several segments becomes one line per segment. */
  onSplit?: (id: string) => void;
  /** A deficiency's View button: show its pictures in the lightbox. */
  onViewDeficiency?: (id: string) => void;
  /** "Edge from this area": make linears along the selected area's sides (in the viewer). */
  onEdgeFromArea?: (areaId: string) => void;
  /** "Duplicate and stamp": copies of the selected object follow the cursor (in the viewer). */
  onDuplicate?: (objectId: string) => void;
  /** "Edge from this area" while it is on: its panel replaces the selected object's card. */
  edge?: EdgeSession | null;
  onEdgeChange?: (edge: EdgeSession | null) => void;
  onEdgeCreate?: () => void;
  /** A locked takeoff (it built a bid): the list still selects; nothing is editable. */
  readOnly?: boolean;
}

const KIND_TITLES = {
  area: "Areas",
  linear: "Linears",
  count: "Penetrations",
  text: "Text",
} as const;
/** The list's sections, in order (text last: it is a note, not a quantity). */
const OBJECT_LIST_KINDS = ["area", "linear", "count", "text"] as const;

export function ObjectsTab(props: ObjectsTabProps) {
  const { objects, pages, quantities } = props;
  const unscaled = new Set(quantities.unscaled.map((u) => u.objectId));
  const pageOf = (i: number) => pages.find((p) => p.index === i);
  const selected = objects.find((o) => o.id === props.selectedId) ?? null;
  const edge = props.edge ?? null;
  const edgeArea = edge
    ? objects.find((o) => o.id === edge.areaId && o.kind === "area")
    : undefined;

  const defNumber = new Map(quantities.deficiencies.map((d) => [d.objectId, d.number]));
  const summary = (o: TakeoffObject): string => {
    if (o.kind === "text") return `“${textPreview(o.attrs.text, 18)}”`;
    const fpp = feetPerPx(pageOf(o.page)?.scale);
    if (o.kind === "count" && o.attrs.role === "deficiency") {
      const n = o.attrs.photos?.length ?? 0;
      return `#${defNumber.get(o.id) ?? "?"} · ${n} picture${n === 1 ? "" : "s"}`;
    }
    if (o.kind === "count") return `qty ${Math.max(1, o.points.length)}`;
    if (fpp === null) return "";
    if (o.kind === "area")
      return fmtSqFt(
        (netAreaSqFt(o.points, o.attrs.cutouts, fpp) ?? 0) * slopeFactor(o.attrs.pitch),
      );
    return fmtFt(polylineLengthPx(o.points) * fpp);
  };

  return (
    <div className="space-y-4">
      <fieldset
        disabled={props.readOnly}
        aria-disabled={props.readOnly}
        className={`min-w-0 space-y-4 ${props.readOnly ? "pointer-events-none opacity-70" : ""}`}
      >
        {edge && edgeArea?.kind === "area" ? (
          <EdgePanel
            area={edgeArea}
            page={pageOf(edgeArea.page)}
            edge={edge}
            onChange={(e) => props.onEdgeChange?.(e)}
            onCreate={() => props.onEdgeCreate?.()}
            onCancel={() => props.onEdgeChange?.(null)}
          />
        ) : selected ? (
          <SelectedEditor
            key={selected.id}
            takeoffId={props.takeoffId}
            object={selected}
            page={pageOf(selected.page)}
            objects={objects}
            setup={props.setup}
            deficiencyNumber={defNumber.get(selected.id)}
            onUpdate={props.onUpdate}
            onDelete={props.onDelete}
            onDuplicate={props.onDuplicate}
            onSplit={props.onSplit}
            onViewDeficiency={props.onViewDeficiency}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            {props.readOnly
              ? "Locked: click an object to see it here (use Edit a copy to change anything)."
              : "Draw with Area, Linear, Penetrations or Text, or click an object (Select tool) to edit it here."}
          </p>
        )}
        {!edgeArea && selected?.kind === "area" && props.onEdgeFromArea && (
          <Tip
            name="Edge from this area"
            text="turn the area's sides into parapet, gutter or other lines, a role per side"
          >
            <Button
              size="sm"
              variant="outline"
              className="h-8 w-full gap-1"
              onClick={(e) => {
                props.onEdgeFromArea?.(selected.id);
                // Mouse click: hand the keys back to the drawing (Enter, Esc, role keys).
                if (e.detail > 0) e.currentTarget.blur();
              }}
            >
              <SquareDashed className="h-4 w-4" /> Edge from this area
            </Button>
          </Tip>
        )}
      </fieldset>

      {OBJECT_LIST_KINDS.map((kind) => {
        const list = objects.filter((o) => o.kind === kind);
        return (
          <section key={kind} className="space-y-1">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {KIND_TITLES[kind]} ({list.length})
            </h3>
            {list.length === 0 && <p className="text-xs text-muted-foreground">None yet.</p>}
            {list.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={(e) => {
                  props.onSelect(o.id);
                  // Mouse click: hand the keys back to the drawing (Delete, tool keys…).
                  if (e.detail > 0) e.currentTarget.blur();
                }}
                className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-muted ${
                  o.id === props.selectedId ? "bg-primary/10 ring-1 ring-primary/40" : ""
                }`}
              >
                <span
                  className="h-3 w-3 shrink-0 rounded-sm"
                  style={{ backgroundColor: o.color ?? "#2563eb" }}
                />
                {/* The object's name keeps its room; a long page name (an aerial page is named
                    after its address) gives way first and shows in full on hover. */}
                <span className="mr-auto min-w-0 truncate">{o.attrs.name}</span>
                <span
                  className="min-w-0 shrink-[999] truncate text-xs text-muted-foreground"
                  title={pageOf(o.page)?.name ?? `Page ${o.page + 1}`}
                >
                  {pageOf(o.page)?.name ?? `Page ${o.page + 1}`}
                </span>
                {unscaled.has(o.id) ? (
                  <span className="shrink-0 rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-900 dark:bg-amber-900/60 dark:text-amber-100">
                    no scale on this page
                  </span>
                ) : (
                  <span className="shrink-0 text-xs tabular-nums">{summary(o)}</span>
                )}
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}

function Num(props: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  className?: string;
}) {
  return (
    <NumberField
      className={props.className ?? "h-8"}
      step="any"
      inputMode="decimal"
      value={props.value ?? 0}
      onChange={(v) => props.onChange(v > 0 ? v : undefined)}
    />
  );
}

/** Set or clear one optional attribute without writing `undefined` into the saved JSON. */
function withAttr<T extends object, K extends keyof T>(attrs: T, k: K, v: T[K] | undefined): T {
  const nx = { ...attrs };
  if (v === undefined) delete nx[k];
  else nx[k] = v;
  return nx;
}

function SelectedEditor(props: {
  takeoffId: string;
  object: TakeoffObject;
  page: TakeoffPage | undefined;
  objects: readonly TakeoffObject[];
  setup: TakeoffSetup;
  /** A deficiency's number across the takeoff. */
  deficiencyNumber?: number | undefined;
  onUpdate: Update;
  onDelete: (id: string) => void;
  onDuplicate?: ((id: string) => void) | undefined;
  onSplit?: ((id: string) => void) | undefined;
  onViewDeficiency?: ((id: string) => void) | undefined;
}) {
  const o = props.object;
  const fpp = feetPerPx(props.page?.scale);
  const update = (fn: (o: TakeoffObject) => TakeoffObject) => props.onUpdate(o.id, fn);
  const setName = (name: string) =>
    update((x) => ({ ...x, attrs: { ...x.attrs, name } }) as TakeoffObject);
  const isDeficiency = o.kind === "count" && o.attrs.role === "deficiency";
  const canSplit = o.kind === "linear" && !!o.attrs.fromArea && o.points.length > 2;

  return (
    <section className="space-y-3 rounded-md border p-3">
      <div className="flex items-center gap-2">
        {isDeficiency ? (
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
            style={{ backgroundColor: DEFICIENCY_COLOR }}
            title="Deficiency number (the pin shows it)"
          >
            {props.deficiencyNumber ?? "!"}
          </span>
        ) : (
          <span
            className="h-3 w-3 shrink-0 rounded-sm"
            style={{ backgroundColor: o.color ?? "#2563eb" }}
          />
        )}
        <Input
          className="h-8 flex-1"
          value={o.attrs.name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Name"
        />
        {isDeficiency && props.onViewDeficiency && (
          <Tip name="View" text="show this deficiency's pictures full screen (for the customer)">
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 px-2"
              aria-label="View deficiency"
              onClick={(e) => {
                props.onViewDeficiency?.(o.id);
                if (e.detail > 0) e.currentTarget.blur();
              }}
            >
              <Eye className="h-4 w-4" /> View
            </Button>
          </Tip>
        )}
        {canSplit && props.onSplit && (
          <Tip
            name="Split at corners"
            text="one line per side, each with its own height (same role and area; Ctrl+Z undoes)"
          >
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label="Split at corners"
              onClick={(e) => {
                props.onSplit?.(o.id);
                if (e.detail > 0) e.currentTarget.blur();
              }}
            >
              <Scissors className="h-4 w-4" />
            </Button>
          </Tip>
        )}
        {props.onDuplicate && (
          <Tip name="Duplicate" text="stamp copies of this shape on the drawing (Ctrl+D)">
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label="Duplicate object"
              onClick={(e) => {
                props.onDuplicate?.(o.id);
                // Mouse click: hand the keys back to the drawing (Esc stops stamping).
                if (e.detail > 0) e.currentTarget.blur();
              }}
            >
              <Copy className="h-4 w-4" />
            </Button>
          </Tip>
        )}
        <Tip name="Delete" text="remove this shape (Delete; Ctrl+Z brings it back)">
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-destructive"
            onClick={() => props.onDelete(o.id)}
            aria-label="Delete object"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </Tip>
      </div>
      {fpp === null && o.kind !== "count" && o.kind !== "text" && (
        <p className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-900 dark:bg-amber-900/60 dark:text-amber-100">
          No scale on this page — set one with the Scale tool to get real sizes.
        </p>
      )}
      {canSplit && (
        <p className="rounded bg-sky-100 px-2 py-1 text-xs text-sky-900 dark:bg-sky-900/60 dark:text-sky-100">
          This line runs along {o.points.length - 1} sides. Split at corners makes one line per side
          so each can have its own height.
        </p>
      )}
      {o.kind === "area" && (
        <AreaEditor
          object={o}
          objects={props.objects}
          fpp={fpp}
          setup={props.setup}
          update={update}
        />
      )}
      {o.kind === "linear" && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Role</Label>
            <Select
              value={o.attrs.role}
              onValueChange={(v) =>
                update((x) => {
                  if (x.kind !== "linear") return x;
                  const role = v as LinearRole;
                  const rename = isDefaultName(x.attrs.name, LINEAR_BASE_NAMES[x.attrs.role]);
                  const others = props.objects.filter((y) => y.id !== x.id);
                  let attrs = { ...x.attrs, role };
                  if (rename) attrs.name = uniqueName(LINEAR_BASE_NAMES[role], others);
                  if (role !== "parapet") attrs = withAttr(attrs, "heightIn", undefined);
                  else attrs = withAttr(attrs, "material", undefined);
                  return { ...x, attrs };
                })
              }
            >
              <Tip name={LINEAR_ROLE_LABELS[o.attrs.role]} text={LINEAR_ROLE_HINTS[o.attrs.role]}>
                <SelectTrigger className="h-8" aria-label="Line role">
                  <SelectValue />
                </SelectTrigger>
              </Tip>
              <SelectContent onCloseAutoFocus={pointerCloseAutoFocus}>
                {LINEAR_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {LINEAR_ROLE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Length</Label>
            <p className="flex h-8 items-center text-sm tabular-nums">
              {fpp === null ? "—" : fmtFt(polylineLengthPx(o.points) * fpp)}
            </p>
          </div>
          {o.attrs.role === "parapet" ? (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Height (in)</Label>
              <Num
                value={o.attrs.heightIn}
                onChange={(v) =>
                  update((x) =>
                    x.kind === "linear" ? { ...x, attrs: withAttr(x.attrs, "heightIn", v) } : x,
                  )
                }
              />
            </div>
          ) : (
            <MaterialPicker
              id={`material-${o.id}`}
              value={o.attrs.material}
              onChange={(m) =>
                update((x) =>
                  x.kind === "linear" ? { ...x, attrs: withAttr(x.attrs, "material", m) } : x,
                )
              }
            />
          )}
        </div>
      )}
      {o.kind === "text" && <TextFields object={o} update={update} />}
      {o.kind === "count" && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Role</Label>
            <Select
              value={o.attrs.role}
              onValueChange={(v) =>
                update((x) => {
                  if (x.kind !== "count") return x;
                  const role = v as CountRole;
                  const rename = isDefaultName(x.attrs.name, COUNT_BASE_NAMES[x.attrs.role]);
                  const others = props.objects.filter((y) => y.id !== x.id);
                  let attrs = { ...x.attrs, role };
                  if (rename) attrs.name = uniqueName(COUNT_BASE_NAMES[role], others);
                  if (role !== "curb") {
                    attrs = withAttr(attrs, "widthIn", undefined);
                    attrs = withAttr(attrs, "lengthIn", undefined);
                    attrs = withAttr(attrs, "heightIn", undefined);
                  } else attrs = withAttr(attrs, "sizeIn", undefined);
                  if (role !== "drain") attrs = withoutDrainPicks(attrs);
                  else if (x.attrs.role !== "drain")
                    attrs = { ...attrs, ...drainDefaults(props.setup) };
                  // A deficiency is red; back to another role it takes the next pin colour. Its
                  // note and pictures stay on the object (shown again if it becomes one again).
                  const color =
                    role === "deficiency"
                      ? DEFICIENCY_COLOR
                      : x.attrs.role === "deficiency"
                        ? nextColor("count", others)
                        : x.color;
                  return color === undefined ? { ...x, attrs } : { ...x, color, attrs };
                })
              }
            >
              <Tip name={COUNT_ROLE_LABELS[o.attrs.role]} text={COUNT_ROLE_HINTS[o.attrs.role]}>
                <SelectTrigger className="h-8" aria-label="Penetration type">
                  <SelectValue />
                </SelectTrigger>
              </Tip>
              <SelectContent onCloseAutoFocus={pointerCloseAutoFocus}>
                {COUNT_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {COUNT_ROLE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Quantity</Label>
            <div className="flex h-8 items-center gap-2 text-sm tabular-nums">
              {o.points.length}
              {o.points.length > 1 && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => update((x) => ({ ...x, points: x.points.slice(0, -1) }))}
                >
                  Remove last
                </Button>
              )}
            </div>
          </div>
          {o.attrs.role === "deficiency" && (
            <DeficiencyFields takeoffId={props.takeoffId} object={o} update={update} />
          )}
          {o.attrs.role !== "curb" && o.attrs.role !== "deficiency" && (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                {o.attrs.role === "pipe" ? "Pipe size (in)" : "Size (in)"}
              </Label>
              <Num
                value={o.attrs.sizeIn}
                onChange={(v) =>
                  update((x) =>
                    x.kind === "count" ? { ...x, attrs: withAttr(x.attrs, "sizeIn", v) } : x,
                  )
                }
              />
            </div>
          )}
          {o.attrs.role === "pipe" && (
            <div className="col-span-2 space-y-1">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-xs text-muted-foreground">Quick pick:</span>
                {PIPE_SIZE_PICKS.map((sz) => (
                  <Button
                    key={sz}
                    size="sm"
                    variant={o.attrs.sizeIn === sz ? "secondary" : "outline"}
                    className="h-7 px-2 text-xs"
                    aria-pressed={o.attrs.sizeIn === sz}
                    onClick={() =>
                      update((x) =>
                        x.kind === "count" ? { ...x, attrs: withAttr(x.attrs, "sizeIn", sz) } : x,
                      )
                    }
                  >
                    {sz}&quot;
                  </Button>
                ))}
              </div>
              {!o.attrs.sizeIn && (
                <p className="flex items-center gap-1 rounded bg-amber-100 px-2 py-1 text-xs text-amber-900 dark:bg-amber-900/60 dark:text-amber-100">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Give the pipes a size so they go into the bid&apos;s Pipe Stacks
                </p>
              )}
            </div>
          )}
          {o.attrs.role === "drain" && (
            <>
              <DrainFields
                idPrefix={`drain-${o.id}`}
                value={o.attrs}
                onChange={(k, v) =>
                  update((x) =>
                    x.kind === "count" ? { ...x, attrs: withDrainPick(x.attrs, k, v) } : x,
                  )
                }
              />
              {(!o.attrs.bootSize || !o.attrs.ringSize) && (
                <p className="col-span-2 flex items-center gap-1 rounded bg-amber-100 px-2 py-1 text-xs text-amber-900 dark:bg-amber-900/60 dark:text-amber-100">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Pick a boot and ring so this drain goes into the bid
                </p>
              )}
            </>
          )}
          {o.attrs.role === "curb" && (
            <div className="col-span-2 space-y-1">
              <Label className="text-xs text-muted-foreground">
                Curb width × length × height (in)
              </Label>
              <div className="flex items-center gap-2">
                <Num
                  value={o.attrs.widthIn}
                  onChange={(v) =>
                    update((x) =>
                      x.kind === "count" ? { ...x, attrs: withAttr(x.attrs, "widthIn", v) } : x,
                    )
                  }
                />
                <span className="text-muted-foreground">×</span>
                <Num
                  value={o.attrs.lengthIn}
                  onChange={(v) =>
                    update((x) =>
                      x.kind === "count" ? { ...x, attrs: withAttr(x.attrs, "lengthIn", v) } : x,
                    )
                  }
                />
                <span className="text-muted-foreground">×</span>
                <Num
                  value={o.attrs.heightIn}
                  onChange={(v) =>
                    update((x) =>
                      x.kind === "count" ? { ...x, attrs: withAttr(x.attrs, "heightIn", v) } : x,
                    )
                  }
                />
              </div>
              {(!o.attrs.widthIn || !o.attrs.lengthIn) && (
                <p className="flex items-center gap-1 rounded bg-amber-100 px-2 py-1 text-xs text-amber-900 dark:bg-amber-900/60 dark:text-amber-100">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  No size yet — the bid gets these curbs with a blank size to fill in
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * A text's words, size and colour. The words are saved as they are typed (one undo step per
 * text while typing); an emptied box keeps the last words (Delete removes the text) and shows
 * them again when it is left.
 */
function TextFields(props: {
  object: TextObject;
  update: (fn: (o: TakeoffObject) => TakeoffObject) => void;
}) {
  const o = props.object;
  const [draft, setDraft] = useState(o.attrs.text);
  // Words changed elsewhere (typed on the plan, undo): show them, unless they are what is typed.
  const [seen, setSeen] = useState(o.attrs.text);
  if (seen !== o.attrs.text) {
    setSeen(o.attrs.text);
    if (cleanText(draft) !== o.attrs.text) setDraft(o.attrs.text);
  }
  const size = textSize(o.attrs);
  const setAttrs = (patch: Partial<TextObject["attrs"]>) =>
    props.update((x) => (x.kind === "text" ? { ...x, attrs: { ...x.attrs, ...patch } } : x));
  const empty = !cleanText(draft);
  const sizeButton = (dir: -1 | 1, label: string, icon: ReactNode) => (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-8 gap-1 px-2"
      disabled={dir < 0 ? size <= TEXT_MIN_SIZE : size >= TEXT_MAX_SIZE}
      onClick={(e) => {
        setAttrs({ size: stepTextSize(size, dir) });
        if (e.detail > 0) e.currentTarget.blur();
      }}
    >
      {icon} {label}
    </Button>
  );
  return (
    <div className="space-y-2" data-text-fields>
      <div className="space-y-1">
        <Label htmlFor={`text-${o.id}`} className="text-xs text-muted-foreground">
          Words on the plan
        </Label>
        <Input
          id={`text-${o.id}`}
          className="h-9"
          maxLength={TEXT_MAX}
          value={draft}
          autoComplete="off"
          onChange={(e) => {
            setDraft(e.target.value);
            const text = cleanText(e.target.value);
            if (text && text !== o.attrs.text) setAttrs({ text });
          }}
          onBlur={() => {
            if (cleanText(draft) !== o.attrs.text) setDraft(o.attrs.text);
          }}
        />
        {empty && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            A text needs words. Type some, or use Delete to remove it.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Size</span>
        {sizeButton(-1, "Smaller", <ZoomOut className="h-4 w-4" />)}
        {sizeButton(1, "Bigger", <ZoomIn className="h-4 w-4" />)}
        <span className="text-xs tabular-nums text-muted-foreground">{Math.round(size)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Colour</span>
        {TEXT_COLORS.map(({ hex: c, label }) => (
          <button
            key={c}
            type="button"
            aria-label={`Colour: ${label}`}
            title={label}
            aria-pressed={(o.color ?? "").toLowerCase() === c}
            className={`h-7 w-7 rounded-full border-2 ${
              (o.color ?? "").toLowerCase() === c
                ? "border-foreground ring-2 ring-primary/50"
                : "border-muted-foreground/40"
            }`}
            style={{ backgroundColor: c }}
            onClick={(e) => {
              props.update((x) => ({ ...x, color: c }));
              if (e.detail > 0) e.currentTarget.blur();
            }}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * A deficiency's note and pictures (owner, Oct 27). Pictures go up one at a time straight into
 * the "takeoffs" bucket (shrunk, JPEG / PNG) at the path the server hands out, and each lands on
 * the object as it finishes, so a batch that half fails keeps what went up; a failure is a loud
 * toast naming the file. Remove drops the picture from the object at once and deletes its file
 * best-effort (a failure there is a warning: the file is only an orphan in the bucket).
 */
function DeficiencyFields(props: {
  takeoffId: string;
  object: Extract<TakeoffObject, { kind: "count" }>;
  update: (fn: (o: TakeoffObject) => TakeoffObject) => void;
}) {
  const { object: o, takeoffId } = props;
  const photos = o.attrs.photos ?? [];
  const urls = useDeficiencyPhotoUrls(
    takeoffId,
    photos.map((p) => p.path),
  );
  const pathFn = useServerFn(takeoffPhotoUploadPath);
  const removeFn = useServerFn(removeTakeoffPhoto);
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const idRef = useRef(o.id);
  idRef.current = o.id;

  const add = async (picked: ArrayLike<File> | null | undefined) => {
    const files = imageFilesOf(picked);
    if (!files.length) {
      toast.error("Pick picture files (JPG, PNG, HEIC…)");
      return;
    }
    let landed = 0;
    for (const [i, file] of files.entries()) {
      setProgress(`Uploading ${i + 1} of ${files.length}…`);
      try {
        const ready = await preparePhoto(file);
        const { path } = await pathFn({ data: { takeoff_id: takeoffId, kind: ready.kind } });
        await uploadTakeoffPhoto(path, ready.blob, ready.kind);
        const photo = file.name ? { path, name: file.name } : { path };
        props.update((x) =>
          x.kind === "count" ? { ...x, attrs: addPhotos(x.attrs, [photo]) } : x,
        );
        landed += 1;
      } catch (e) {
        loudError(`${file.name || "A picture"} did not upload`, e);
      }
    }
    setProgress(null);
    if (landed > 0) toast.success(landed === 1 ? "Picture added" : `${landed} pictures added`);
  };
  const remove = (path: string) => {
    props.update((x) => (x.kind === "count" ? { ...x, attrs: removePhoto(x.attrs, path) } : x));
    removeFn({ data: { takeoff_id: takeoffId, path } }).catch((e: unknown) =>
      toast.warning(
        `The picture was taken off the deficiency, but its file could not be deleted from storage: ${
          e instanceof Error ? e.message : String(e)
        }`,
      ),
    );
  };

  return (
    <>
      <div className="col-span-2 space-y-1">
        <Label className="text-xs text-muted-foreground" htmlFor={`def-note-${o.id}`}>
          Note (what is wrong here — shown to the customer)
        </Label>
        <AutoTextarea
          id={`def-note-${o.id}`}
          rows={2}
          className="text-sm"
          placeholder="e.g. Ponding water at the drain; membrane seam open 3 ft"
          value={o.attrs.note ?? ""}
          onChange={(e) => {
            const note = e.target.value;
            props.update((x) =>
              x.kind === "count" ? { ...x, attrs: withNote(x.attrs, note) } : x,
            );
          }}
        />
      </div>
      <div className="col-span-2 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs text-muted-foreground">Pictures ({photos.length})</Label>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            aria-label="Add pictures"
            onChange={(e) => void add(takePickedFiles(e.target))}
          />
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1 px-2"
            disabled={progress !== null}
            onClick={() => inputRef.current?.click()}
            title="Take a picture or pick one from the camera roll (a phone offers both)"
          >
            {progress ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ImagePlus className="h-4 w-4" />
            )}
            {progress ?? "Add pictures"}
          </Button>
        </div>
        {photos.length === 0 ? (
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Camera className="h-3.5 w-3.5" /> No pictures yet — add one to show the customer.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {photos.map((p, i) => {
              const url = urls.data?.[p.path];
              return (
                <div
                  key={p.path}
                  className="relative h-20 w-20 overflow-hidden rounded-md border bg-muted"
                >
                  {urls.isLoading ? (
                    <div className="flex h-full w-full items-center justify-center">
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    </div>
                  ) : url ? (
                    <img
                      src={url}
                      alt={p.name ?? `Picture ${i + 1}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div
                      className="flex h-full w-full items-center justify-center p-1 text-center text-[10px] text-muted-foreground"
                      title={urls.error ? String(urls.error) : "Missing from storage"}
                    >
                      {urls.error ? "could not load" : "missing"}
                    </div>
                  )}
                  <button
                    type="button"
                    className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white hover:bg-black/80"
                    aria-label={`Remove picture ${i + 1}`}
                    title="Remove this picture"
                    onClick={() => remove(p.path)}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {urls.error && photos.length > 0 && (
          <p className="text-xs text-destructive">
            Could not load the pictures:{" "}
            {String(urls.error instanceof Error ? urls.error.message : urls.error)}
          </p>
        )}
      </div>
    </>
  );
}

/** The role Select's value for a side left out ("Edge from this area"). */
const LEAVE_OUT = "leave_out";

/** A role's colour swatch and name, as the Select shows it (grey and dashed for Leave out). */
function RoleOption(props: { role: LinearRole | null }) {
  const r = props.role;
  return (
    <span className="flex items-center gap-2">
      <span
        className="h-2.5 w-4 shrink-0 rounded-sm"
        style={
          r
            ? { backgroundColor: LINEAR_ROLE_COLORS[r] }
            : { border: `2px dashed ${LEFT_OUT_COLOR}` }
        }
      />
      {r ? LINEAR_ROLE_LABELS[r] : "Leave out"}
    </span>
  );
}

/**
 * "Edge from this area": a role (or Leave out) per side, what Create makes, Create / Cancel.
 * Untouched sides follow the role chips' current role until set here or clicked on the plan.
 */
function EdgePanel(props: {
  area: Extract<TakeoffObject, { kind: "area" }>;
  page: TakeoffPage | undefined;
  edge: EdgeSession;
  onChange: (edge: EdgeSession) => void;
  onCreate: () => void;
  onCancel: () => void;
}) {
  const { area, edge } = props;
  const fpp = feetPerPx(props.page?.scale);
  const n = area.points.length;
  const roles = edgeSideRoles(edge, n);
  const labels = drawnSideLabels(area.points);
  const lens = edgeLengths(area.points);
  const sum = edgeSummary(area.points, roles, fpp);
  const toRole = (v: string): LinearRole | null => (v === LEAVE_OUT ? null : (v as LinearRole));
  const setSide = (i: number, v: string) => props.onChange(setEdgeSide(edge, n, i, toRole(v)));
  const setAll = (v: string) => props.onChange({ ...edge, sides: roles.map(() => toRole(v)) });
  const allValue = common(roles.map((r) => r ?? LEAVE_OUT));
  const hint = (r: LinearRole | null) =>
    r ? `${LINEAR_ROLE_LABELS[r]}: ${LINEAR_ROLE_HINTS[r]}` : `Leave out: ${LEAVE_OUT_HINT}`;
  const options = (
    <SelectContent onCloseAutoFocus={pointerCloseAutoFocus}>
      {LINEAR_ROLES.map((r) => (
        <SelectItem key={r} value={r}>
          <RoleOption role={r} />
        </SelectItem>
      ))}
      <SelectItem value={LEAVE_OUT}>
        <RoleOption role={null} />
      </SelectItem>
    </SelectContent>
  );
  // Bring the panel into view when the mode starts (the tab may be scrolled down the list).
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [area.id]);
  return (
    <section
      ref={ref}
      className="space-y-3 rounded-md border-2 border-primary bg-primary/5 p-3 shadow-sm"
      aria-label={`Edge from ${area.attrs.name}`}
    >
      <div className="flex items-start gap-2">
        <SquareDashed className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 space-y-1">
          <h3 className="text-base font-semibold leading-tight">Edge from {area.attrs.name}</h3>
          <p className="text-xs text-muted-foreground">
            Pick what runs along each side, or Leave out a side (a side shared with another roof).
            Clicking a side on the plan cycles it; the role chips (keys 1–5) set the role of sides
            not set here.
          </p>
        </div>
      </div>
      {fpp === null && (
        <p className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-900 dark:bg-amber-900/60 dark:text-amber-100">
          No scale on this page — lengths are in px until you set one with the Scale tool.
        </p>
      )}
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr className="text-left">
            <th className="py-1 pr-2 font-medium">Side</th>
            <th className="pr-2 font-medium">Length</th>
            <th className="font-medium">Role</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-t bg-muted/40">
            <td className="py-1.5 pr-2 font-semibold" colSpan={2}>
              All sides
            </td>
            <td>
              <Select value={allValue ?? ""} onValueChange={setAll}>
                <Tip name="All sides" text="give every side the same role, or leave them all out">
                  <SelectTrigger className="h-8 w-full" aria-label="Role of all sides">
                    <SelectValue placeholder="Mixed" />
                  </SelectTrigger>
                </Tip>
                {options}
              </Select>
            </td>
          </tr>
          {roles.map((r, i) => (
            <tr key={i} className="border-t">
              <td className="py-1.5 pr-2 font-semibold">{labels[i]}</td>
              <td className="whitespace-nowrap pr-2 tabular-nums">{lengthLabel(lens[i]!, fpp)}</td>
              <td>
                <Select value={r ?? LEAVE_OUT} onValueChange={(v) => setSide(i, v)}>
                  <Tip name={`Side ${labels[i]}`} text={hint(r)}>
                    <SelectTrigger className="h-8 w-full" aria-label={`Side ${labels[i]} role`}>
                      <SelectValue />
                    </SelectTrigger>
                  </Tip>
                  {options}
                </Select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {roles.some((r) => r === "parapet") && (
        <div className="flex items-center gap-2">
          <Label className="text-xs text-muted-foreground">Parapet height (in)</Label>
          <NumberField
            className="h-8 w-[96px]"
            step="any"
            inputMode="decimal"
            placeholder="blank"
            title="The wall height every parapet line made here starts with; blank = set each later"
            value={edge.heightIn ?? 0}
            onChange={(v) => {
              const next = { ...edge };
              if (v > 0) next.heightIn = v;
              else delete next.heightIn;
              props.onChange(next);
            }}
          />
          <span className="text-xs text-muted-foreground">for every parapet side</span>
        </div>
      )}
      <p className="rounded border bg-card px-2 py-1.5 text-sm font-medium" aria-live="polite">
        {sum.text}
      </p>
      <div className="flex gap-2">
        <Tip
          name="Create"
          wrap={!sum.lines}
          wrapClassName="flex flex-1"
          text="make one line per side, so each wall has its own height (Enter or right-click on the plan)"
        >
          <Button
            className="h-10 flex-1 text-base"
            disabled={!sum.lines}
            onClick={(e) => {
              props.onCreate();
              if (e.detail > 0) e.currentTarget.blur();
            }}
          >
            Create {sum.lines > 0 ? `${sum.lines} line${sum.lines === 1 ? "" : "s"}` : ""}
          </Button>
        </Tip>
        <Tip name="Cancel" text="leave without making any lines (Esc)">
          <Button
            variant="outline"
            className="h-10 flex-1 text-base"
            onClick={(e) => {
              props.onCancel();
              if (e.detail > 0) e.currentTarget.blur();
            }}
          >
            Cancel
          </Button>
        </Tip>
      </div>
    </section>
  );
}

/** One value when every side agrees, else undefined ("Mixed"). */
function common<T>(xs: readonly T[]): T | undefined {
  return xs.length && xs.every((x) => x === xs[0]) ? xs[0] : undefined;
}
/** A checkbox state over all sides: on, off, or mixed. */
const triState = (xs: readonly boolean[]): boolean | "indeterminate" =>
  xs.every(Boolean) ? true : xs.some(Boolean) ? "indeterminate" : false;

function AreaEditor(props: {
  object: Extract<TakeoffObject, { kind: "area" }>;
  objects: readonly TakeoffObject[];
  fpp: number | null;
  setup: TakeoffSetup;
  update: (fn: (o: TakeoffObject) => TakeoffObject) => void;
}) {
  const o = props.object;
  const { fpp } = props;
  const lens = edgeLengthsFt(o.points, fpp);
  // Side labels as the drawing and the bid show them (A–D on a four-sided outline, else 1..N).
  const sideLabels = drawnSideLabels(o.points);
  // Per side: what the bid takes for it, and the parapet / gutter line along it (if any). A
  // parapet side's termination, blocking and tall-wall mark are the wall's — locked here.
  const rows = areaSideRows(o, props.objects);
  const edges: OutlineEdgeOptions[] = rows.map((r) => r.shown);
  const lockedSide = rows.map((r) => r.locked);
  const free = edges.filter((_, i) => !lockedSide[i]);
  const cutouts = o.attrs.cutouts ?? [];
  const net = netAreaSqFt(o.points, cutouts, fpp);
  // A pitched roof: the drawing is the plan, the roof surface is plan × the slope factor.
  const factor = slopeFactor(o.attrs.pitch);

  const setEdge = <K extends keyof OutlineEdgeOptions>(
    i: number,
    k: K,
    v: OutlineEdgeOptions[K] | undefined,
  ) =>
    props.update((x) => {
      if (x.kind !== "area") return x;
      const cur: OutlineEdgeOptions[] = x.points.map((_, j) => x.attrs.edges?.[j] ?? {});
      cur[i] = withAttr(cur[i]!, k, v);
      return { ...x, attrs: { ...x.attrs, edges: cur } };
    });
  // "All sides": one change applied to every side (value per side, e.g. blocking = its length).
  // A parapet side's termination and blocking are the wall's: "All sides" leaves them alone.
  const setAll = <K extends keyof OutlineEdgeOptions>(
    k: K,
    v: (i: number) => OutlineEdgeOptions[K] | undefined,
  ) =>
    props.update((x) => {
      if (x.kind !== "area") return x;
      const cur = x.points.map((_, j) => {
        const e = x.attrs.edges?.[j] ?? {};
        if (lockedSide[j] && (k === "termination" || k === "blockingFt")) return e;
        return withAttr(e, k, v(j));
      });
      return { ...x, attrs: { ...x.attrs, edges: cur } };
    });
  // Re-apply the Setup tab's edge defaults to every side (tall-wall marks are kept); a side
  // with a parapet / gutter line along it keeps that line's role on top of the defaults.
  const resetToSetup = () =>
    props.update((x) => {
      if (x.kind !== "area") return x;
      const defaults = defaultEdgeOptions(x.points, props.setup, fpp);
      const cur = resetEdgesToDefaults(x.attrs.edges ?? [], defaults);
      return { ...x, attrs: { ...x.attrs, edges: cur } };
    });
  const allPerimeter = triState(edges.map((e) => e.isPerimeter ?? false));
  const allBlocking = triState(free.map((e) => (e.blockingFt ?? 0) > 0));
  const allTermination = common(free.map((e) => e.termination ?? "No Termination"));
  const allArp = common(edges.map((e) => e.arpSizeIn ?? 0));

  return (
    <div className="space-y-3">
      <p className="text-sm tabular-nums">
        {net === null ? "Area —" : fmtSqFt(net * factor)}
        {net !== null && factor !== 1 && (
          <span className="text-muted-foreground"> ({fmtSqFt(net)} on plan)</span>
        )}
        {fpp !== null && (
          <span className="text-muted-foreground">
            {" "}
            · perimeter {fmtFt(lens.reduce((s, l) => s + l, 0))} · {o.points.length} sides
          </span>
        )}
      </p>
      <div className="flex items-end gap-2">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Pitch (rise per 12)</Label>
          <NumberField
            className="h-8 w-[96px]"
            step="any"
            inputMode="decimal"
            placeholder="flat"
            title="Roof slope as inches of rise per 12 in of run (4 = 4:12). Blank = flat. The area is multiplied by the slope factor; edge lengths stay as drawn."
            value={o.attrs.pitch ?? 0}
            onChange={(v) =>
              props.update((x) =>
                x.kind === "area"
                  ? { ...x, attrs: withAttr(x.attrs, "pitch", v > 0 ? v : undefined) }
                  : x,
              )
            }
          />
        </div>
        <span
          className="pb-2 text-xs tabular-nums text-muted-foreground"
          title="Slope factor: sqrt(1 + (pitch / 12)²) — roof area per plan area"
        >
          {factor === 1 ? "flat (×1)" : slopeFactorLabel(o.attrs.pitch)}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-muted-foreground">
            <tr className="text-left">
              <th className="py-1 pr-1 font-medium">Side</th>
              <th className="pr-1 font-medium">Length</th>
              <th className="pr-1 font-medium" title="Perimeter edge">
                Perim
              </th>
              <th className="pr-1 font-medium">Termination</th>
              <th className="pr-1 font-medium">Blocking ft</th>
              <th className="pr-1 font-medium">ARP</th>
              <th className="font-medium" title="Tall wall">
                Tall
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t bg-muted/40" title="Change every side at once">
              <td className="py-1 pr-1 font-semibold" colSpan={2}>
                All sides
              </td>
              <td className="pr-1">
                <Checkbox
                  checked={allPerimeter}
                  onCheckedChange={(c) => setAll("isPerimeter", () => c === true)}
                  aria-label="All sides perimeter"
                />
              </td>
              <td className="pr-1">
                <Select
                  value={allTermination ?? ""}
                  disabled={!free.length}
                  onValueChange={(v) => setAll("termination", () => v)}
                >
                  <SelectTrigger
                    className="h-7 w-[118px] px-2 text-xs"
                    aria-label="All sides termination"
                  >
                    <SelectValue placeholder="Mixed" />
                  </SelectTrigger>
                  <SelectContent onCloseAutoFocus={pointerCloseAutoFocus}>
                    {TERMINATION_OPTIONS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </td>
              <td className="pr-1">
                <label
                  className="flex items-center gap-1"
                  title={
                    fpp === null
                      ? "Set the page scale first: blocking uses each side's length"
                      : "On: each side's own length in feet; off: none"
                  }
                >
                  <Checkbox
                    checked={allBlocking}
                    disabled={fpp === null || !free.length}
                    onCheckedChange={(c) =>
                      setAll("blockingFt", (i) =>
                        c === true ? Math.round((lens[i] ?? 0) * 100) / 100 : 0,
                      )
                    }
                    aria-label="All sides blocking"
                  />
                  <span className="text-muted-foreground">full</span>
                </label>
              </td>
              <td className="pr-1">
                <Select
                  value={allArp === undefined ? "" : String(allArp)}
                  onValueChange={(v) => setAll("arpSizeIn", () => Number(v))}
                >
                  <SelectTrigger className="h-7 w-[64px] px-2 text-xs" aria-label="All sides ARP">
                    <SelectValue placeholder="Mixed" />
                  </SelectTrigger>
                  <SelectContent onCloseAutoFocus={pointerCloseAutoFocus}>
                    {ARP_SIZE_OPTIONS.map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n === 0 ? "None" : `${n} in`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </td>
              <td />
            </tr>
            {edges.map((e, i) => {
              const row = rows[i]!;
              const along = row.lineName ? `“${row.lineName}”` : "the line";
              return (
                <tr key={i} className="border-t">
                  <td className="py-1 pr-1 font-medium">
                    <span className="flex items-center gap-1">
                      {sideLabels[i]}
                      {row.role === "gutter" && (
                        <span
                          className="rounded border px-1 text-[10px] font-normal leading-4"
                          style={{
                            borderColor: LINEAR_ROLE_COLORS.gutter,
                            color: LINEAR_ROLE_COLORS.gutter,
                          }}
                          title={`A gutter (${along}) runs along this side: its termination is pre-set to a drip edge`}
                        >
                          gutter
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="whitespace-nowrap pr-1 tabular-nums">
                    {fpp === null ? "—" : `${fmtNum(lens[i]!)} ft`}
                  </td>
                  <td className="pr-1">
                    <Checkbox
                      checked={e.isPerimeter ?? false}
                      onCheckedChange={(c) => setEdge(i, "isPerimeter", c === true)}
                      aria-label={`Side ${sideLabels[i]} perimeter`}
                    />
                  </td>
                  <td className="pr-1">
                    {row.locked ? (
                      <span
                        className="flex h-7 min-w-[118px] items-center gap-1 whitespace-nowrap rounded-md border border-dashed px-2 text-xs"
                        style={{ borderColor: LINEAR_ROLE_COLORS.parapet }}
                        title={`A parapet wall (${along}) runs along this side: no termination or blocking here — the wall is flashed on the bid's Parapets screen. Change or delete the line to edit this side.`}
                        aria-label={`Side ${sideLabels[i]} termination: parapet wall`}
                      >
                        <Lock className="h-3 w-3 shrink-0 text-muted-foreground" />
                        Parapet wall
                        {row.heightIn ? (
                          <span className="text-muted-foreground">· {fmtNum(row.heightIn)} in</span>
                        ) : null}
                      </span>
                    ) : (
                      <Select
                        value={e.termination ?? "No Termination"}
                        onValueChange={(v) => setEdge(i, "termination", v)}
                      >
                        <SelectTrigger
                          className="h-7 w-[118px] px-2 text-xs"
                          aria-label={`Side ${sideLabels[i]} termination`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent onCloseAutoFocus={pointerCloseAutoFocus}>
                          {TERMINATION_OPTIONS.map((t) => (
                            <SelectItem key={t} value={t}>
                              {t}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </td>
                  <td className="pr-1">
                    {row.locked ? (
                      <span
                        className="block w-[64px] px-2 tabular-nums text-muted-foreground"
                        title="A parapet side has no blocking"
                        aria-label={`Side ${sideLabels[i]} blocking: none`}
                      >
                        0
                      </span>
                    ) : (
                      <Num
                        className="h-7 w-[64px] px-2 text-xs"
                        value={e.blockingFt}
                        onChange={(v) => setEdge(i, "blockingFt", v ?? 0)}
                      />
                    )}
                  </td>
                  <td className="pr-1">
                    <Select
                      value={String(e.arpSizeIn ?? 0)}
                      onValueChange={(v) => setEdge(i, "arpSizeIn", Number(v))}
                    >
                      <SelectTrigger className="h-7 w-[64px] px-2 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent onCloseAutoFocus={pointerCloseAutoFocus}>
                        {ARP_SIZE_OPTIONS.map((n) => (
                          <SelectItem key={n} value={String(n)}>
                            {n === 0 ? "None" : `${n} in`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td>
                    <Checkbox
                      checked={e.hasTallWall ?? false}
                      disabled={row.locked}
                      title={
                        row.locked
                          ? "Set from the wall's height: on when the perimeter wall is over 24 in"
                          : undefined
                      }
                      onCheckedChange={(c) =>
                        setEdge(i, "hasTallWall", c === true ? true : undefined)
                      }
                      aria-label={`Side ${sideLabels[i]} tall wall`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        className="text-xs text-primary underline-offset-2 hover:underline"
        title="Re-apply the Setup tab's edge defaults (perimeter, termination, blocking, ARP) to every side"
        onClick={(e) => {
          resetToSetup();
          if (e.detail > 0) e.currentTarget.blur();
        }}
      >
        Reset to setup defaults
      </button>
      <div className="space-y-1">
        <h4 className="text-xs font-semibold text-muted-foreground">Cut-outs</h4>
        {cutouts.length === 0 && (
          <p className="text-xs text-muted-foreground">
            None. Use the Cut-out tool (X) to subtract a well or penthouse from this area.
          </p>
        )}
        {cutouts.map((c, i) => (
          <div key={i} className="flex items-center gap-2 text-sm">
            <span className="flex-1">
              Cut-out {i + 1}
              <span className="ml-2 text-xs text-muted-foreground tabular-nums">
                {fpp === null ? "" : fmtSqFt(polygonArea(c) * fpp * fpp)}
              </span>
            </span>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 text-destructive"
              aria-label={`Delete cut-out ${i + 1}`}
              onClick={() =>
                props.update((x) =>
                  x.kind === "area"
                    ? {
                        ...x,
                        attrs: withAttr(
                          x.attrs,
                          "cutouts",
                          (x.attrs.cutouts ?? []).filter((_, j) => j !== i).length
                            ? (x.attrs.cutouts ?? []).filter((_, j) => j !== i)
                            : undefined,
                        ),
                      }
                    : x,
                )
              }
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
