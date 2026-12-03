/**
 * The SVG drawn over the page: saved objects (areas, linears, counts), the scale line (labelled
 * with the sheet note when the scale was read off the sheet), the shape being drawn, the snap
 * marker (magenta on an object, teal on the plan's own lines), the side picker of "Edge from
 * this area" (each side in its role's colour), and the ghost copy of "Duplicate and stamp".
 * Coordinates are page px at zoom 1 (the SVG's viewBox), so every on-screen size — stroke, font,
 * marker radius — is divided by the zoom to stay constant on screen.
 *
 * Owner, Oct 27: `ObjectsLayer` follows the View menu (./view-prefs.ts): fills, labels and lines
 * can be hidden and "Only selected" hides every other object; the selected object always keeps
 * its outline. A deficiency pin (a penetration with the role "deficiency") is red, shows its
 * number across the takeoff and a small camera badge when it has pictures.
 *
 * Owner, Dec 3, 2026: a text object is its words, bold, in its colour, with a dark halo so it
 * reads on an aerial picture (`TextMark`), sized in page px so it grows and shrinks with the plan
 * like the shapes do. The whole box of the words takes the click (wider on a touch screen).
 */
import { memo, type PointerEvent as ReactPointerEvent } from "react";

import { drawnSideLabels, edgeLengths, polygonArea } from "@/lib/takeoff/geometry";
import {
  DEFICIENCY_COLOR,
  LINEAR_ROLE_LABELS,
  type LinearRole,
  type PagePoint,
  type PageScale,
  type TakeoffObject,
} from "@/lib/takeoff/model";
import { TEXT_HALO, TEXT_HALO_EM, textBox, textSize } from "@/lib/takeoff/text";
import { DEFAULT_VIEW_FLAGS, objectVisible, type ViewFlags } from "./view-prefs";

import {
  COUNT_LETTERS,
  LEFT_OUT_COLOR,
  LINEAR_ROLE_COLORS,
  centroid,
  feetInches,
  fmtSqFt,
  lengthLabel,
  netAreaSqFt,
  polylineLengthPx,
  polylineMidpoint,
  rectPoints,
  rectSizeLabel,
} from "./shapes";
import { TOUCH_HIT_PX } from "./touch";
import type { SnapKind } from "./plan-lines";
import { isScaleLineDrawn, scaleOrigin, scaleOriginLabel } from "./sheet-scale";

const pts = (p: readonly PagePoint[]) => p.map(([x, y]) => `${x},${y}`).join(" ");

/**
 * The unit normal of the segment under a polyline's midpoint, pointing "up" on the page (so a
 * label along a level line sits above it and along a plumb line sits to its left). [0, -1] for
 * a degenerate line.
 */
function polylineNormalAt(points: readonly PagePoint[]): [number, number] {
  if (points.length < 2) return [0, -1];
  const total = polylineLengthPx(points);
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (acc + len >= total / 2 || i === points.length - 1) {
      if (len === 0) return [0, -1];
      const nx = -(by - ay) / len;
      const ny = (bx - ax) / len;
      // Prefer the side that is up (negative y) or, for a plumb line, left.
      return ny < 0 || (ny === 0 && nx < 0) ? [nx, ny] : [-nx, -ny];
    }
    acc += len;
  }
  return [0, -1];
}
const ringPath = (p: readonly PagePoint[]) =>
  p.length ? `M${p.map(([x, y]) => `${x},${y}`).join("L")}Z` : "";

/** A label that stays legible over any drawing: dark text with a white halo. */
export function SvgLabel(props: {
  x: number;
  y: number;
  zoom: number;
  children: string;
  size?: number;
  color?: string;
  anchor?: "start" | "middle" | "end";
  bold?: boolean;
}) {
  const size = (props.size ?? 12) / props.zoom;
  const anchor = props.anchor ?? "middle";
  // A solid pill behind the text (owner, Sep 30: labels were hard to read over the plan's own
  // line work). Its width is estimated from the text (no measuring in SVG); a little generous.
  const w = props.children.length * size * 0.58 + size * 0.9;
  const h = size * 1.35;
  const left =
    anchor === "start"
      ? props.x - size * 0.45
      : anchor === "end"
        ? props.x - w + size * 0.45
        : props.x - w / 2;
  return (
    <g style={{ pointerEvents: "none", userSelect: "none" }}>
      <rect
        x={left}
        y={props.y - h / 2}
        width={w}
        height={h}
        rx={h / 3}
        fill="#ffffff"
        fillOpacity={0.92}
        stroke={props.color ?? "#111827"}
        strokeOpacity={0.25}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <text
        x={props.x}
        y={props.y}
        fontSize={size}
        textAnchor={anchor}
        dominantBaseline="middle"
        fill={props.color ?? "#111827"}
        fontWeight={props.bold ? 600 : 500}
      >
        {props.children}
      </text>
    </g>
  );
}

/**
 * Words on the plan: bold, in `color`, with a dark halo, from `at` (the left middle of the
 * words) at `size` page px. With `onPointerDown` the box of the words takes the press (grown to
 * a finger's height on a touch screen: `minHit` page px); `selected` draws a dashed box round it.
 */
export function TextMark(props: {
  at: PagePoint;
  text: string;
  size: number;
  color: string;
  zoom: number;
  selected?: boolean;
  /** The words take presses (Select mode). */
  interactive?: boolean;
  onPointerDown?: (e: ReactPointerEvent<SVGElement>) => void;
  /** The hit box's least height in page px (a finger's on a touch screen). */
  minHit?: number;
  opacity?: number;
}) {
  const { at, text, size, color, zoom } = props;
  const box = textBox(at, text, size);
  const pad = Math.max(size * 0.15, 4 / zoom);
  const hitH = Math.max(box.h + 2 * pad, props.minHit ?? 0);
  const hitW = box.w + 2 * pad;
  return (
    <g opacity={props.opacity} data-text-mark>
      {props.onPointerDown && (
        <rect
          x={box.x - pad}
          y={at[1] - hitH / 2}
          width={hitW}
          height={hitH}
          fill="transparent"
          stroke="none"
          data-text-hit
          style={{
            pointerEvents: props.interactive ? "auto" : "none",
            cursor: props.interactive ? (props.selected ? "move" : "pointer") : undefined,
          }}
          onPointerDown={props.onPointerDown}
        >
          {props.interactive && props.selected && <title>Click again to change the words</title>}
        </rect>
      )}
      {props.selected && (
        <rect
          x={box.x - pad}
          y={box.y - pad}
          width={hitW}
          height={box.h + 2 * pad}
          rx={pad}
          fill="none"
          stroke="#ffffff"
          strokeWidth={3}
          vectorEffect="non-scaling-stroke"
          style={{ pointerEvents: "none" }}
        />
      )}
      {props.selected && (
        <rect
          x={box.x - pad}
          y={box.y - pad}
          width={hitW}
          height={box.h + 2 * pad}
          rx={pad}
          fill="none"
          stroke="#111827"
          strokeWidth={1.5}
          strokeDasharray="5 3"
          vectorEffect="non-scaling-stroke"
          style={{ pointerEvents: "none" }}
        />
      )}
      <text
        x={at[0]}
        y={at[1]}
        fontSize={size}
        fontWeight={700}
        dominantBaseline="middle"
        textAnchor="start"
        fill={color}
        stroke={TEXT_HALO}
        strokeWidth={size * TEXT_HALO_EM}
        strokeLinejoin="round"
        paintOrder="stroke"
        style={{ pointerEvents: "none", userSelect: "none", whiteSpace: "pre" }}
      >
        {text}
      </text>
    </g>
  );
}

export interface ObjectsLayerProps {
  objects: readonly TakeoffObject[];
  fpp: number | null;
  zoom: number;
  selectedId: string | null;
  /** Objects take clicks only in Select mode. */
  interactive: boolean;
  /** Pressing an area's inside or a line: select it (drag moves it once selected). */
  onObjectDown: (id: string, e: ReactPointerEvent<SVGElement>) => void;
  /** Pressing a corner handle or a penetration pin: drag that one point. */
  onVertexDown: (id: string, index: number, e: ReactPointerEvent<SVGElement>) => void;
  /** The View menu's flags (everything shown when absent). */
  view?: ViewFlags;
  /** Deficiency number by object id (the pin shows it). */
  deficiencyNumbers?: ReadonlyMap<string, number> | undefined;
  /** A coarse pointer: a TOUCH_HIT_PX hit circle round every handle and pin (owner, Nov 3). */
  touch?: boolean;
}

/** The small camera on a deficiency pin that has pictures (lucide's Camera, 24-unit box). */
function CameraBadge(props: { x: number; y: number; zoom: number }) {
  const r = 5.5 / props.zoom;
  const s = (r * 1.5) / 24;
  return (
    <g style={{ pointerEvents: "none" }}>
      <circle
        cx={props.x}
        cy={props.y}
        r={r}
        fill="#ffffff"
        stroke="#111827"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <g
        transform={`translate(${props.x - 12 * s}, ${props.y - 12 * s}) scale(${s})`}
        fill="none"
        stroke="#111827"
        strokeWidth={2.4}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
        <circle cx="12" cy="13" r="3" />
      </g>
    </g>
  );
}

export const ObjectsLayer = memo(function ObjectsLayer(props: ObjectsLayerProps) {
  const { zoom, fpp } = props;
  const view = props.view ?? DEFAULT_VIEW_FLAGS;
  const pe = props.interactive ? "auto" : "none";
  /** The invisible hit circle's radius on a touch screen (page units), else null. */
  const hit = props.touch && props.interactive ? TOUCH_HIT_PX / zoom : null;
  const shown = props.objects.filter((o) => objectVisible(view, o.id, props.selectedId));
  // Labels are drawn in a second pass, above every shape, so a later outline never crosses an
  // earlier label (owner, Sep 30: "it appears below the lines sometimes"). Side lengths show on
  // the selected area only; the others keep just their name and size, which is far less clutter
  // when areas nest or lines run along an area's sides.
  const labels = shown.map((o) => {
    if (!view.labels) return null;
    const color = o.color ?? "#2563eb";
    const sel = o.id === props.selectedId;
    if (o.kind === "area") {
      const cut = o.attrs.cutouts ?? [];
      const [cx, cy] = centroid(o.points);
      const area = netAreaSqFt(o.points, cut, fpp);
      const lens = edgeLengths(o.points);
      const sideLabels = drawnSideLabels(o.points);
      return (
        <g key={o.id}>
          {sel &&
            o.points.map((p, i) => {
              const q = o.points[(i + 1) % o.points.length]!;
              // "A · 100 ft": the side label matches the Objects tab and the bid's Sections
              // screen (A–D from the longest side on a four-sided outline, else 1..N).
              return (
                <SvgLabel key={i} x={(p[0] + q[0]) / 2} y={(p[1] + q[1]) / 2} zoom={zoom} size={11}>
                  {`${sideLabels[i]} · ${lengthLabel(lens[i]!, fpp)}`}
                </SvgLabel>
              );
            })}
          <SvgLabel x={cx} y={cy - 9 / zoom} zoom={zoom} bold color={color}>
            {o.attrs.name}
          </SvgLabel>
          <SvgLabel x={cx} y={cy + 9 / zoom} zoom={zoom}>
            {area === null ? "no scale" : fmtSqFt(area)}
          </SvgLabel>
        </g>
      );
    }
    if (o.kind === "linear") {
      // The label sits to one side of the line (its normal at the midpoint), clear of the line
      // itself and of an area side it may run along.
      const [mx, my] = polylineMidpoint(o.points);
      const [nx, ny] = polylineNormalAt(o.points);
      const off = 14 / zoom;
      return (
        <SvgLabel key={o.id} x={mx + nx * off} y={my + ny * off} zoom={zoom} bold color={color}>
          {`${o.attrs.name} · ${lengthLabel(polylineLengthPx(o.points), fpp)}`}
        </SvgLabel>
      );
    }
    // A text is its own words: no label. A count's pins carry their letter.
    return null;
  });
  return (
    <g>
      {shown.map((o) => {
        const color = o.color ?? "#2563eb";
        const sel = o.id === props.selectedId;
        const sw = sel ? 3.5 : 2;
        // The View menu: fills off → no fill (the area still takes clicks); lines off → no
        // outline, and no stroke on a line, unless the object is selected.
        const outline = view.lines || sel;
        const down = (e: ReactPointerEvent<SVGElement>) => props.onObjectDown(o.id, e);
        if (o.kind === "area") {
          const cut = o.attrs.cutouts ?? [];
          return (
            <g key={o.id}>
              <path
                d={[ringPath(o.points), ...cut.map(ringPath)].join(" ")}
                fill={color}
                fillOpacity={view.fills ? (sel ? 0.3 : 0.18) : 0}
                fillRule="evenodd"
                stroke={outline ? color : "none"}
                strokeWidth={sw}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
                style={{
                  pointerEvents: pe,
                  cursor: props.interactive ? (sel ? "move" : "pointer") : undefined,
                }}
                onPointerDown={down}
              />
              {outline &&
                cut.map((c, i) => (
                  <polygon
                    key={i}
                    points={pts(c)}
                    fill="none"
                    stroke={color}
                    strokeWidth={1.5}
                    strokeDasharray="6 4"
                    vectorEffect="non-scaling-stroke"
                    style={{ pointerEvents: "none" }}
                  />
                ))}
            </g>
          );
        }
        if (o.kind === "linear") {
          if (!outline) return null;
          return (
            <g key={o.id}>
              {/* A wide transparent twin makes a thin line easy to click. */}
              <polyline
                points={pts(o.points)}
                fill="none"
                stroke="transparent"
                strokeWidth={12}
                vectorEffect="non-scaling-stroke"
                style={{
                  pointerEvents: pe,
                  cursor: props.interactive ? (sel ? "move" : "pointer") : undefined,
                }}
                onPointerDown={down}
              />
              <polyline
                points={pts(o.points)}
                fill="none"
                stroke={color}
                strokeWidth={sel ? 4.5 : 3}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                style={{ pointerEvents: "none" }}
              />
            </g>
          );
        }
        if (o.kind === "text") {
          const at = o.points[0];
          if (!at) return null;
          return (
            <TextMark
              key={o.id}
              at={at}
              text={o.attrs.text}
              size={textSize(o.attrs)}
              color={o.color ?? "#facc15"}
              zoom={zoom}
              selected={sel}
              interactive={props.interactive}
              onPointerDown={down}
              minHit={hit !== null ? hit * 2 : 0}
            />
          );
        }
        const deficiency = o.attrs.role === "deficiency";
        const number = deficiency ? props.deficiencyNumbers?.get(o.id) : undefined;
        const glyph = deficiency
          ? number !== undefined
            ? String(number)
            : COUNT_LETTERS.deficiency
          : (COUNT_LETTERS[o.attrs.role] ?? COUNT_LETTERS.other);
        const pinColor = deficiency ? DEFICIENCY_COLOR : color;
        const hasPhotos = deficiency && (o.attrs.photos?.length ?? 0) > 0;
        const r = (sel ? 9 : 8) / zoom;
        return (
          <g key={o.id}>
            {o.points.map(([x, y], i) => (
              <g key={i}>
                {hit !== null && (
                  <circle
                    cx={x}
                    cy={y}
                    r={hit}
                    fill="transparent"
                    stroke="none"
                    data-touch-hit
                    style={{ cursor: "move" }}
                    onPointerDown={(e) => props.onVertexDown(o.id, i, e)}
                  />
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={r}
                  fill={pinColor}
                  fillOpacity={deficiency ? 1 : 0.85}
                  stroke={sel ? "#111827" : "#ffffff"}
                  strokeWidth={sel ? 2 : 1.5}
                  vectorEffect="non-scaling-stroke"
                  style={{
                    pointerEvents: pe,
                    cursor: props.interactive
                      ? deficiency && sel
                        ? "pointer"
                        : "move"
                      : undefined,
                  }}
                  onPointerDown={(e) => props.onVertexDown(o.id, i, e)}
                >
                  {deficiency && <title>{`Deficiency ${number ?? ""} · ${o.attrs.name}`}</title>}
                </circle>
                <text
                  x={x}
                  y={y}
                  fontSize={(glyph.length > 1 ? 8.5 : 10) / zoom}
                  fill="#ffffff"
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontWeight={700}
                  style={{ pointerEvents: "none", userSelect: "none" }}
                >
                  {glyph}
                </text>
                {hasPhotos && <CameraBadge x={x + r * 0.8} y={y - r * 0.8} zoom={zoom} />}
              </g>
            ))}
          </g>
        );
      })}
      {labels}
      {props.interactive &&
        shown
          // Corner handles for outlines and lines; a pin drags itself, a text by its words.
          .filter((o) => o.id === props.selectedId && o.kind !== "count" && o.kind !== "text")
          .map((o) =>
            o.points.map(([x, y], i) => (
              <g key={`${o.id}-${i}`}>
                {hit !== null && (
                  <circle
                    cx={x}
                    cy={y}
                    r={hit}
                    fill="transparent"
                    stroke="none"
                    data-touch-hit
                    style={{ cursor: "move" }}
                    onPointerDown={(e) => props.onVertexDown(o.id, i, e)}
                  />
                )}
                <rect
                  x={x - 5 / zoom}
                  y={y - 5 / zoom}
                  width={10 / zoom}
                  height={10 / zoom}
                  fill="#ffffff"
                  stroke={o.color ?? "#2563eb"}
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                  style={{ cursor: "move" }}
                  onPointerDown={(e) => props.onVertexDown(o.id, i, e)}
                />
              </g>
            )),
          )}
    </g>
  );
});

/**
 * The target at the live end of the line being drawn: where the next corner lands (after snap
 * and the square-corner / level / plumb lock), which can sit a little off the mouse itself. A ring with four
 * ticks, sized on screen so it reads the same at any zoom.
 */
export function TargetMarker(props: { at: PagePoint; zoom: number; color: string }) {
  const [x, y] = props.at;
  const z = props.zoom;
  const r = 7 / z;
  const tick = 5 / z;
  const stroke = {
    stroke: props.color,
    strokeWidth: 1.5,
    vectorEffect: "non-scaling-stroke" as const,
  };
  return (
    <g style={{ pointerEvents: "none" }}>
      <circle cx={x} cy={y} r={r} fill="none" {...stroke} />
      <line x1={x - r - tick} y1={y} x2={x - r + tick / 2} y2={y} {...stroke} />
      <line x1={x + r - tick / 2} y1={y} x2={x + r + tick} y2={y} {...stroke} />
      <line x1={x} y1={y - r - tick} x2={x} y2={y - r + tick / 2} {...stroke} />
      <line x1={x} y1={y + r - tick / 2} x2={x} y2={y + r + tick} {...stroke} />
      <circle cx={x} cy={y} r={1.5 / z} fill={props.color} stroke="none" />
    </g>
  );
}

/** Snap marker colours: own objects magenta, the plan's own lines teal. */
const SNAP_COLORS: Record<SnapKind, string> = {
  object: "#d946ef",
  plan: "#0d9488",
  planLine: "#0d9488",
};

/**
 * The small square shown where the cursor has snapped: magenta on another object's corner or
 * the scale line's end, teal on a plan point (a line end or crossing), and a teal diamond on a
 * point along a plan line.
 */
export function SnapMarker(props: { at: PagePoint; zoom: number; kind?: SnapKind }) {
  const kind = props.kind ?? "object";
  const h = 6 / props.zoom;
  const [x, y] = props.at;
  const common = {
    fill: "none",
    stroke: SNAP_COLORS[kind],
    strokeWidth: 2,
    vectorEffect: "non-scaling-stroke" as const,
    style: { pointerEvents: "none" as const },
  };
  if (kind === "planLine")
    return (
      <polygon points={`${x},${y - h} ${x + h},${y} ${x},${y + h} ${x - h},${y}`} {...common} />
    );
  return <rect x={x - h} y={y - h} width={2 * h} height={2 * h} {...common} />;
}

/**
 * "Edge from this area": the area's sides, thick and clickable, each in its own role's colour
 * with "A · 50.3 ft · Parapet wall" beside it (outside the outline, clear of the area's own
 * side labels); left-out sides grey and dashed ("left out"). Clicking a side cycles its role.
 */
export function EdgePicker(props: {
  points: readonly PagePoint[];
  /** Per side: its role, or null when left out. */
  roles: ReadonlyArray<LinearRole | null>;
  fpp: number | null;
  zoom: number;
  onCycle: (side: number) => void;
}) {
  const { points, zoom, fpp } = props;
  const n = points.length;
  const sideLabels = drawnSideLabels(points);
  const lens = edgeLengths(points);
  // The outline's winding (shoelace sign) tells which side of each edge is outside.
  let twice = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = points[i]!;
    const [x2, y2] = points[(i + 1) % n]!;
    twice += x1 * y2 - x2 * y1;
  }
  const out = twice > 0 ? -1 : 1;
  return (
    <g>
      {props.roles.map((role, i) => {
        const p = points[i]!;
        const q = points[(i + 1) % n]!;
        const color = role ? LINEAR_ROLE_COLORS[role] : LEFT_OUT_COLOR;
        const mx = (p[0] + q[0]) / 2;
        const my = (p[1] + q[1]) / 2;
        // The label sits just outside the side, along its outward normal.
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const nx = (out * -(q[1] - p[1])) / len;
        const ny = (out * (q[0] - p[0])) / len;
        const sideways = Math.abs(nx) > Math.abs(ny);
        const off = (sideways ? 10 : 14) / zoom;
        const text = `${sideLabels[i]} · ${lengthLabel(lens[i]!, fpp)} · ${
          role ? LINEAR_ROLE_LABELS[role] : "left out"
        }`;
        return (
          <g key={i}>
            <line
              x1={p[0]}
              y1={p[1]}
              x2={q[0]}
              y2={q[1]}
              stroke={color}
              strokeWidth={role ? 6 : 3}
              strokeDasharray={role ? undefined : "6 5"}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              style={{ pointerEvents: "none" }}
            />
            {/* A wide transparent twin makes the side easy to click. */}
            <line
              x1={p[0]}
              y1={p[1]}
              x2={q[0]}
              y2={q[1]}
              stroke="transparent"
              strokeWidth={18}
              vectorEffect="non-scaling-stroke"
              style={{ pointerEvents: "stroke", cursor: "pointer" }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                props.onCycle(i);
              }}
            >
              <title>Click to cycle this side: the current role ↔ left out</title>
            </line>
            <SvgLabel
              x={mx + nx * off}
              y={my + ny * off}
              zoom={zoom}
              size={12}
              anchor={sideways ? (nx > 0 ? "start" : "end") : "middle"}
              color={color}
              bold={!!role}
            >
              {text}
            </SvgLabel>
          </g>
        );
      })}
    </g>
  );
}

/**
 * The page's calibration line with its real length (and the sheet note it was read from).
 * Nothing for a scale set from the aerial imagery (owner, Oct 27: the line across the middle of
 * the picture was in the way); the viewer shows that one as a corner chip instead.
 */
export function ScaleLine(props: { scale: PageScale; zoom: number }) {
  if (!isScaleLineDrawn(props.scale)) return null;
  const { ax, ay, bx, by, feet } = props.scale;
  const origin = scaleOrigin(props.scale);
  const z = props.zoom;
  const len = Math.hypot(bx - ax, by - ay) || 1;
  // Short end ticks perpendicular to the line.
  const nx = (-(by - ay) / len) * (7 / z);
  const ny = ((bx - ax) / len) * (7 / z);
  return (
    <g style={{ pointerEvents: "none" }}>
      <line
        x1={ax}
        y1={ay}
        x2={bx}
        y2={by}
        stroke="#ea580c"
        strokeWidth={2}
        strokeDasharray="8 5"
        vectorEffect="non-scaling-stroke"
      />
      {[
        [ax, ay],
        [bx, by],
      ].map(([x, y], i) => (
        <line
          key={i}
          x1={x! - nx}
          y1={y! - ny}
          x2={x! + nx}
          y2={y! + ny}
          stroke="#ea580c"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <SvgLabel x={(ax + bx) / 2} y={(ay + by) / 2 - 12 / z} zoom={z} color="#c2410c" bold>
        {origin?.source === "sheet" ? scaleOriginLabel(origin.note) : `Scale ${feetInches(feet)}`}
      </SvgLabel>
    </g>
  );
}

/** A measuring line (Dimension tool) or the scale line being picked. */
export function MeasureLine(props: {
  a: PagePoint;
  b: PagePoint;
  zoom: number;
  label: string;
  color?: string;
}) {
  const { a, b, zoom } = props;
  const color = props.color ?? "#0f766e";
  return (
    <g style={{ pointerEvents: "none" }}>
      <line
        x1={a[0]}
        y1={a[1]}
        x2={b[0]}
        y2={b[1]}
        stroke={color}
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
      {[a, b].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3.5 / zoom} fill={color} />
      ))}
      <SvgLabel
        x={(a[0] + b[0]) / 2}
        y={(a[1] + b[1]) / 2 - 12 / zoom}
        zoom={zoom}
        color={color}
        bold
      >
        {props.label}
      </SvgLabel>
    </g>
  );
}

/** The shape being drawn: placed points, the rubber band to the cursor, running numbers. */
export function DraftShape(props: {
  points: readonly PagePoint[];
  cursor: PagePoint | null;
  closed: boolean;
  zoom: number;
  fpp: number | null;
  color: string;
  /** Highlight the first point (hovering it closes the area). */
  nearFirst: boolean;
}) {
  const { points, cursor, zoom, fpp, color } = props;
  const all = cursor ? [...points, cursor] : [...points];
  const last = points[points.length - 1];
  const seg = last && cursor ? Math.hypot(cursor[0] - last[0], cursor[1] - last[1]) : null;
  const areaPx = props.closed && all.length >= 3 ? polygonArea(all) : null;
  const lines: string[] = [];
  if (seg !== null) lines.push(lengthLabel(seg, fpp));
  if (!props.closed && points.length >= 2 && cursor)
    lines.push(`total ${lengthLabel(polylineLengthPx(all), fpp)}`);
  if (areaPx !== null)
    lines.push(fpp === null ? `${Math.round(areaPx)} px²` : fmtSqFt(areaPx * fpp * fpp));
  return (
    <g style={{ pointerEvents: "none" }}>
      {props.closed && all.length >= 3 && (
        <polygon points={pts(all)} fill={color} fillOpacity={0.12} stroke="none" />
      )}
      <polyline
        points={pts(all)}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeDasharray="6 4"
        vectorEffect="non-scaling-stroke"
      />
      {points.map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r={(i === 0 && props.nearFirst ? 7 : 4) / zoom}
          fill={i === 0 && props.nearFirst ? "#facc15" : "#ffffff"}
          stroke={color}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {cursor && <TargetMarker at={cursor} zoom={zoom} color={color} />}
      {cursor &&
        lines.map((t, i) => (
          <SvgLabel
            key={i}
            x={cursor[0] + 14 / zoom}
            y={cursor[1] + (18 + i * 15) / zoom}
            zoom={zoom}
            anchor="start"
            bold={i === 0}
          >
            {t}
          </SvgLabel>
        ))}
    </g>
  );
}

/**
 * "Duplicate and stamp": the copy that follows the cursor, drawn like the shape in progress
 * (dashed outline, light fill for an area, its cut-outs dashed too; a count as its pin) at half
 * opacity, with the target on its reference point and "copy" and its size beside it.
 */
export function GhostShape(props: {
  object: TakeoffObject;
  /** The reference point (on the cursor, or where the snap moved it). */
  at: PagePoint;
  zoom: number;
  fpp: number | null;
  color: string;
}) {
  const { object: o, at, zoom, fpp, color } = props;
  const dash = {
    stroke: color,
    strokeWidth: 2,
    strokeDasharray: "6 4",
    vectorEffect: "non-scaling-stroke" as const,
  };
  let size: string | null = null;
  if (o.kind === "area") {
    const area = netAreaSqFt(o.points, o.attrs.cutouts, fpp);
    size = area === null ? null : fmtSqFt(area);
  } else if (o.kind === "linear") size = lengthLabel(polylineLengthPx(o.points), fpp);
  return (
    <g style={{ pointerEvents: "none" }}>
      <g opacity={0.5}>
        {o.kind === "area" && (
          <>
            <path
              d={[ringPath(o.points), ...(o.attrs.cutouts ?? []).map(ringPath)].join(" ")}
              fill={color}
              fillOpacity={0.12}
              fillRule="evenodd"
              {...dash}
            />
            {(o.attrs.cutouts ?? []).map((c, i) => (
              <polygon key={i} points={pts(c)} fill="none" {...dash} strokeWidth={1.5} />
            ))}
          </>
        )}
        {o.kind === "linear" && <polyline points={pts(o.points)} fill="none" {...dash} />}
        {o.kind === "text" && o.points[0] && (
          <TextMark
            at={o.points[0]}
            text={o.attrs.text}
            size={textSize(o.attrs)}
            color={color}
            zoom={zoom}
          />
        )}
        {o.kind === "count" &&
          o.points.map(([x, y], i) => (
            <g key={i}>
              <circle
                cx={x}
                cy={y}
                r={8 / zoom}
                fill={color}
                fillOpacity={0.85}
                stroke="#ffffff"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={x}
                y={y}
                fontSize={10 / zoom}
                fill="#ffffff"
                textAnchor="middle"
                dominantBaseline="central"
                fontWeight={700}
                style={{ userSelect: "none" }}
              >
                {COUNT_LETTERS[o.attrs.role] ?? COUNT_LETTERS.other}
              </text>
            </g>
          ))}
      </g>
      {o.kind !== "count" && o.kind !== "text" && (
        <TargetMarker at={at} zoom={zoom} color={color} />
      )}
      <SvgLabel
        x={at[0] + 14 / zoom}
        y={at[1] + 18 / zoom}
        zoom={zoom}
        anchor="start"
        bold
        color={color}
      >
        {size ? `copy · ${size}` : "copy"}
      </SvgLabel>
    </g>
  );
}

/**
 * The rectangle being dragged out (press one corner, release on the opposite one), drawn like
 * the shape in progress: width × height at the release corner, then the area (area / cut-out)
 * or the perimeter (linear).
 */
export function RectPreview(props: {
  a: PagePoint;
  b: PagePoint;
  /** Fill it (area / cut-out) or draw only the outline (linear). */
  filled: boolean;
  zoom: number;
  fpp: number | null;
  color: string;
}) {
  const { a, b, zoom, fpp, color } = props;
  const rect = rectPoints(a, b);
  const w = Math.abs(b[0] - a[0]);
  const h = Math.abs(b[1] - a[1]);
  const lines = [rectSizeLabel(a, b, fpp)];
  if (props.filled)
    lines.push(fpp === null ? `${Math.round(w * h)} px²` : fmtSqFt(w * h * fpp * fpp));
  else lines.push(`total ${lengthLabel(2 * (w + h), fpp)}`);
  return (
    <g style={{ pointerEvents: "none" }}>
      <polygon
        points={pts(rect)}
        fill={props.filled ? color : "none"}
        fillOpacity={0.12}
        stroke={color}
        strokeWidth={2}
        strokeDasharray="6 4"
        vectorEffect="non-scaling-stroke"
      />
      {rect.map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r={4 / zoom}
          fill="#ffffff"
          stroke={color}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {lines.map((t, i) => (
        <SvgLabel
          key={i}
          x={b[0] + 14 / zoom}
          y={b[1] + (18 + i * 15) / zoom}
          zoom={zoom}
          anchor="start"
          bold={i === 0}
        >
          {t}
        </SvgLabel>
      ))}
    </g>
  );
}
