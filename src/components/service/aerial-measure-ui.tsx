/**
 * The measuring parts of a ticket's Aerial (owner, Dec 2, 2026): the Lines and Counts drawn on
 * the picture, the form that names them, their lists under the picture, and "Open as takeoff".
 * The rules and the words are src/lib/aerial-measure.ts; the marks are src/lib/aerial-markup.ts;
 * what the takeoff is given is src/lib/aerial-to-takeoff.ts. The picture itself is `Stage` in
 * ./aerial-markup.tsx, which draws `MeasureMarks` among its marks.
 *
 * A phone or an iPad: the form is the bottom sheet the tags use, with thumb-sized buttons and
 * number keyboards; on a computer it opens beside the mark.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { FileStack, Loader2, Pencil, Trash2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { aerialImageryCanvas, canvasToPng } from "@/lib/aerial-png";
import { project, type AerialView, type ImagerySource, type LngLat } from "@/lib/aerial-geo";
import {
  COUNT_R,
  colorHex,
  countRows,
  legendHeight,
  lngLatLengthFt,
  paintOverlay,
  pathD,
  runLabelAt,
  runPictureLabel,
  runRows,
  type Annotation,
  type CountMark,
  type MarkupColor,
  type RunMark,
} from "@/lib/aerial-markup";
import {
  COUNT_ROLE_WORDS,
  CURB_HEIGHT_WORDS,
  FIELD_WORDS,
  LINE_ROLE_WORDS,
  MEASURE_COUNT_ROLES,
  MEASURE_LABEL_MAX,
  MEASURE_LINE_ROLES,
  PIPE_PICKS,
  countLetter,
  feetLabel,
  fieldsFor,
  measureFields,
  type MeasureCountRole,
  type MeasureField,
  type MeasureFormState,
  type MeasureLineRole,
} from "@/lib/aerial-measure";
import {
  OPEN_AS_TAKEOFF,
  OPEN_AS_TAKEOFF_HELP,
  carriedLine,
  paintedMarks,
  takeoffNameForTicket,
  takeoffObjectsFrom,
  takeoffViewFor,
} from "@/lib/aerial-to-takeoff";
import { takeoffFromAerial } from "@/lib/takeoff/aerial-takeoff";
import { TAKEOFF_BUCKET, createTakeoff, deleteTakeoff, saveTakeoff } from "@/lib/takeoff.functions";
import { loudError } from "@/components/service/field-utils";
import type { MeasurePending } from "@/lib/aerial-measure-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const halo = { paintOrder: "stroke" as const, stroke: "rgba(0,0,0,0.85)", strokeWidth: 4 };

/** The Lines and Counts on the picture, the Line being drawn, and a Count being placed. */
export function MeasureMarks({
  view,
  annotations,
  lineDraft,
  hover,
  pending,
  color,
}: {
  view: AerialView;
  annotations: readonly Annotation[];
  /** The Line in progress (lng/lat), empty when none. */
  lineDraft: readonly LngLat[];
  /** Where the mouse is (view px) while the Line tool is on: the live side. Never on a touch. */
  hover: [number, number] | null;
  pending: MeasurePending | null;
  color: MarkupColor;
}) {
  const px = (p: LngLat) => project(view, p);
  const editing = pending?.editId;
  const line = (key: string, pts: [number, number][], c: string, dashed = false) => (
    <g key={key} style={{ pointerEvents: "none" }}>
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
        strokeDasharray={dashed ? "10 7" : undefined}
      />
    </g>
  );
  const dot = (key: string, [x, y]: [number, number], c: string, letter: string, ring = false) => {
    const dark = c === colorHex("white") || c === colorHex("yellow");
    return (
      <g key={key} style={{ pointerEvents: "none" }}>
        {ring && <circle cx={x} cy={y} r={COUNT_R + 5} fill="none" stroke="#fff" strokeWidth={2} />}
        <circle cx={x} cy={y} r={COUNT_R} fill={c} stroke="#000" strokeWidth={2} />
        <text
          x={x}
          y={y + 0.5}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={12}
          fontWeight={700}
          fill={dark ? "#000" : "#fff"}
        >
          {letter}
        </text>
      </g>
    );
  };
  const draftPts = lineDraft.map(px);
  const draftFt = lngLatLengthFt([...lineDraft]);
  return (
    <g data-layer="measure">
      {annotations.map((a) => {
        if (a.kind !== "run" || a.id === editing) return null;
        const pts = a.points.map(px);
        const [lx, ly] = runLabelAt(pts);
        return (
          <g key={a.id} data-mark="run">
            {line(a.id, pts, colorHex(a.color))}
            <text
              x={lx}
              y={ly - 6}
              textAnchor="middle"
              fontSize={14}
              fontWeight={700}
              fill="#fff"
              style={{ ...halo, pointerEvents: "none" }}
            >
              {runPictureLabel(a)}
            </text>
          </g>
        );
      })}
      {annotations.map((a) =>
        a.kind === "count" && a.id !== editing
          ? dot(a.id, px(a.at), colorHex(a.color), countLetter(a.role))
          : null,
      )}
      {draftPts.length > 0 && (
        <g data-draft="line">
          {draftPts.length > 1 && line("draft", draftPts, colorHex(color))}
          {hover && line("live", [draftPts[draftPts.length - 1]!, hover], colorHex(color), true)}
          {draftPts.map(([x, y], i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={i === draftPts.length - 1 ? 6 : 4}
              fill="#fff"
              stroke="#000"
              strokeWidth={1.5}
              style={{ pointerEvents: "none" }}
            />
          ))}
          {draftPts.length > 1 && (
            <text
              x={draftPts[draftPts.length - 1]![0] + 10}
              y={draftPts[draftPts.length - 1]![1] - 10}
              fontSize={15}
              fontWeight={700}
              fill="#fff"
              style={{ ...halo, pointerEvents: "none" }}
            >
              {feetLabel(draftFt)}
            </text>
          )}
        </g>
      )}
      {pending?.kind === "run" && line("pending", pending.points.map(px), colorHex(color), true)}
      {pending?.kind === "count" &&
        dot(
          "pending",
          px(pending.at),
          colorHex(color),
          MEASURE_COUNT_ROLES.includes(pending.form.role as MeasureCountRole)
            ? countLetter(pending.form.role as MeasureCountRole)
            : "?",
          true,
        )}
    </g>
  );
}

/**
 * The form for a Line or a Count: what it is (the takeoff's roles, as big buttons), the sizes
 * its role asks for (blank = not measured), an optional name, Add or Save. A changed one also
 * offers Remove.
 */
export function MeasureForm({
  pending,
  onForm,
  onDone,
  onCancel,
  onRemove,
  phone = false,
}: {
  pending: MeasurePending;
  onForm: (f: MeasureFormState) => void;
  onDone: (fields: Record<string, number | string>) => void;
  onCancel: () => void;
  onRemove?: (() => void) | undefined;
  phone?: boolean | undefined;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const { form, kind } = pending;
  const roles: readonly string[] = kind === "run" ? MEASURE_LINE_ROLES : MEASURE_COUNT_ROLES;
  const words = (r: string) =>
    kind === "run"
      ? LINE_ROLE_WORDS[r as MeasureLineRole]
      : COUNT_ROLE_WORDS[r as MeasureCountRole];
  const fields =
    kind === "run"
      ? fieldsFor("run", form.role as MeasureLineRole)
      : fieldsFor("count", form.role as MeasureCountRole);
  const big = phone ? "h-[44px] px-3 text-sm" : "h-8 px-2 text-xs";
  const box = phone ? "h-[44px] text-base" : "h-9 text-base";
  const setBox = (k: MeasureField, v: string) => {
    setProblem(null);
    onForm({ ...form, boxes: { ...form.boxes, [k]: v } });
  };
  const submit = () => {
    const r = measureFields(kind, form);
    if (r.problem !== null) {
      setProblem(r.problem);
      return;
    }
    onDone(r.fields);
  };
  const title = pending.editId
    ? kind === "run"
      ? "Line"
      : "Count"
    : kind === "run"
      ? "New line"
      : "New count";
  return (
    <form
      className="space-y-2"
      data-form="measure"
      data-kind={kind}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="text-sm font-medium">
        {title}
        {kind === "run" && (
          <span className="font-normal text-muted-foreground">
            {" "}
            · {feetLabel(lngLatLengthFt(pending.points))}
          </span>
        )}
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="What it is">
        {roles.map((r) => (
          <Button
            key={r}
            type="button"
            variant={form.role === r ? "default" : "outline"}
            aria-pressed={form.role === r}
            className={big}
            data-role={r}
            onClick={() => {
              setProblem(null);
              onForm({ ...form, role: r });
            }}
          >
            {words(r)}
          </Button>
        ))}
      </div>
      {fields.length > 0 && (
        <div className={fields.length > 1 ? "grid grid-cols-3 gap-2" : "space-y-1"}>
          {fields.map((k) => (
            <div key={k} className="space-y-1">
              <Label htmlFor={`measure-${k}`} className="text-xs">
                {form.role === "curb" && k === "heightIn" ? CURB_HEIGHT_WORDS : FIELD_WORDS[k]}
              </Label>
              <Input
                id={`measure-${k}`}
                inputMode="decimal"
                className={box}
                value={form.boxes[k] ?? ""}
                onChange={(e) => setBox(k, e.target.value)}
              />
            </div>
          ))}
        </div>
      )}
      {form.role === "pipe" && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pipe size">
          {PIPE_PICKS.map((n) => (
            <Button
              key={n}
              type="button"
              variant={form.boxes.sizeIn === String(n) ? "default" : "outline"}
              className={big}
              onClick={() => setBox("sizeIn", String(n))}
            >
              {n} in
            </Button>
          ))}
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor="measure-label" className="text-xs">
          Name (optional)
        </Label>
        <Input
          id="measure-label"
          className={box}
          maxLength={MEASURE_LABEL_MAX}
          value={form.label}
          placeholder={kind === "run" ? "e.g. North wall" : "e.g. Exhaust fan"}
          onChange={(e) => onForm({ ...form, label: e.target.value })}
        />
      </div>
      {problem && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className={phone ? "h-[44px] flex-1 px-5" : "h-9"} data-action="done">
          {pending.editId ? "Save" : kind === "run" ? "Add line" : "Add count"}
        </Button>
        {onRemove && (
          <Button
            type="button"
            variant="outline"
            className={phone ? "h-[44px] flex-1" : "h-9"}
            onClick={onRemove}
            data-action="remove"
          >
            <Trash2 className="mr-1 h-4 w-4" /> Remove
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          className={phone ? "h-[44px] flex-1" : "h-9"}
          onClick={onCancel}
          data-action="cancel"
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The Lines and the Counts under the picture: each with its sizes, tap to show, Edit, Remove. */
export function MeasureLists({
  annotations,
  canEdit,
  onShow,
  onEdit,
  onRemove,
}: {
  annotations: Annotation[];
  canEdit: boolean;
  onShow: (m: { id: string; at: LngLat }) => void;
  onEdit: (m: RunMark | CountMark) => void;
  onRemove: (id: string) => void;
}) {
  const runs = runRows(annotations);
  const counts = countRows(annotations);
  const row = (
    key: string,
    swatch: React.ReactNode,
    name: string,
    detail: string,
    at: LngLat,
    mark: RunMark | CountMark,
  ) => (
    <li key={key} className="flex items-center gap-2 rounded-md border px-2 py-1">
      <button
        type="button"
        className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-left"
        title="Show it on the picture"
        onClick={() => onShow({ id: mark.id, at })}
      >
        {swatch}
        <span className="min-w-0 flex-1 break-words">
          <span className="font-medium">{name}</span>
          {detail && <span className="text-muted-foreground"> · {detail}</span>}
        </span>
      </button>
      {canEdit && (
        <>
          <button
            type="button"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded hover:bg-muted"
            aria-label={`Change ${name}`}
            onClick={() => onEdit(mark)}
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded hover:bg-muted"
            aria-label={`Remove ${name}`}
            onClick={() => onRemove(mark.id)}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </>
      )}
    </li>
  );
  return (
    <>
      {runs.length > 0 && (
        <div className="space-y-1 text-sm">
          <p className="text-xs font-medium text-muted-foreground">Lines</p>
          <ol className="space-y-1" aria-label="Lines">
            {runs.map((r) =>
              row(
                r.mark.id,
                <span
                  className="h-1 w-5 shrink-0 rounded"
                  style={{ background: colorHex(r.mark.color) }}
                />,
                r.name,
                r.detail,
                r.mark.points[0]!,
                r.mark,
              ),
            )}
          </ol>
        </div>
      )}
      {counts.length > 0 && (
        <div className="space-y-1 text-sm">
          <p className="text-xs font-medium text-muted-foreground">Counts</p>
          <ol className="space-y-1" aria-label="Counts">
            {counts.map((r) =>
              row(
                r.mark.id,
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-black text-[10px] font-bold"
                  style={{
                    background: colorHex(r.mark.color),
                    color: r.mark.color === "white" || r.mark.color === "yellow" ? "#000" : "#fff",
                  }}
                >
                  {r.letter}
                </span>,
                r.name,
                r.detail,
                r.mark.at,
                r.mark,
              ),
            )}
          </ol>
        </div>
      )}
    </>
  );
}

/**
 * "Open as takeoff" (owner, Dec 2, 2026): only for people with the takeoff. Makes the picture
 * (the tags and text painted on it, as the ticket shows them), the takeoff with its page scaled
 * from the imagery and tied to the ticket's customer, and every Area, Line and Count as the
 * takeoff's own objects; then opens it. A step that fails takes the new takeoff with it.
 */
export function OpenAsTakeoff({
  job,
  view,
  sources,
  annotations,
  address,
}: {
  job: {
    number: number;
    account_id: string | null;
    customer_name?: string | null;
    site_address?: string | null;
  };
  view: AerialView;
  sources: ImagerySource[];
  annotations: Annotation[];
  address: string;
}) {
  const navigate = useNavigate();
  const createFn = useServerFn(createTakeoff);
  const saveFn = useServerFn(saveTakeoff);
  const deleteFn = useServerFn(deleteTakeoff);
  const [step, setStep] = useState<string | null>(null);
  const open = useMutation({
    mutationFn: async () => {
      const tv = takeoffViewFor(view, annotations);
      const painted = paintedMarks(annotations);
      setStep("Making the picture…");
      const extra = legendHeight(painted);
      const { canvas, ctx } = await aerialImageryCanvas(tv, sources, extra);
      paintOverlay(ctx, tv, { annotations: painted, building: null }, { caption: null });
      const blob = await canvasToPng(canvas);
      const { input } = takeoffFromAerial(tv, address || job.site_address || "Aerial", {
        fileSize: blob.size,
        name: takeoffNameForTicket(job),
        accountId: job.account_id,
      });
      input.pages[0]!.height = tv.height + extra;
      const { objects, carried } = takeoffObjectsFrom(tv, annotations);
      setStep("Creating the takeoff…");
      const row = await createFn({ data: input });
      try {
        setStep("Uploading the picture…");
        const { error } = row.file_path
          ? await supabase.storage
              .from(TAKEOFF_BUCKET)
              .upload(row.file_path, blob, { contentType: "image/png", upsert: true })
          : { error: new Error("the takeoff has no file path") };
        if (error) throw new Error(`The picture did not upload: ${error.message}`);
        if (objects.length) {
          setStep("Adding the measurements…");
          await saveFn({ data: { id: row.id, objects } });
        }
      } catch (e) {
        await deleteFn({ data: { id: row.id } }).catch(() => {});
        throw e;
      }
      return { id: row.id, carried };
    },
    onSuccess: ({ id, carried }) => {
      setStep(null);
      toast.success(carriedLine(carried));
      void navigate({ to: "/takeoff", search: { id } });
    },
    onError: (e) => {
      setStep(null);
      loudError("Could not open it as a takeoff", e);
    },
  });
  return (
    <Button
      type="button"
      variant="outline"
      className="h-11"
      disabled={open.isPending}
      title={OPEN_AS_TAKEOFF_HELP}
      data-action="open-as-takeoff"
      onClick={() => open.mutate()}
    >
      {open.isPending ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <FileStack className="mr-2 h-4 w-4" />
      )}
      {step ?? OPEN_AS_TAKEOFF}
    </Button>
  );
}
