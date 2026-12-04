/**
 * The legacy Roof Sections screen (frmRoofSection — controls, captions, handlers and
 * VerifyFields messages extracted from the licensed install's Estimator.exe IL; geometry from
 * DataAccess.dll RoofSection — docs/legacy-money-parity.md §16).
 *
 * All money lives in the engine (bid-builder.ts + estimate.ts); this component binds the form
 * to BidSectionInput[] and shows the engine's per-section Man Hours / Labor Cost.
 */

import { useEffect, useState } from "react";
import { toast } from "sonner";

import type { EngineAdminData } from "@/lib/engine/adapters";
import { attachedWithLabel, attachedWithOptions } from "@/lib/engine/adapters";
import { CHECK_PULL, legacyLapOptions } from "@/lib/engine/lap-options";
import type { Attachment } from "@/lib/engine/estimate";
import {
  COMPLEXITY_LABELS,
  TAB_OPTIONS_BY_SYSTEM,
  perimeterEnhancementCalculator,
  resolveSectionSheetLabel,
  resolveSectionSystem,
  roofSystemHasComplexity,
  sectionComplexityFactor,
  sectionLayers,
  sheetSizeSqFt,
  type BidSectionInput,
} from "@/lib/engine/bid-builder";
import { offeredMils, sectionMilChoices } from "@/lib/bid-mils";
import { nearestSheetLabel, offeredSheetLabels } from "@/lib/bid-sheets";
import {
  clearCustomOnUpstreamChange,
  derivedSpacing,
  nearestDesignTable,
  offeredDesignTables,
  pullTestAdvice,
} from "@/lib/section-chain";
import { membraneColors, snapMembraneColor } from "@/lib/membrane-colors";
import {
  ARP_SIZE_OPTIONS,
  EDGE_SIDES,
  TERMINATION_OPTIONS,
  availableCorners,
  defaultEdges,
  edgeArpLength,
  edgePerimLength,
  edgeTermLength,
  resolveSectionZones,
  type EdgeInput,
  type PerimCorners,
} from "@/lib/engine/edges";
import {
  DESIGN_TABLE_OPTIONS,
  LEGACY_ROOF_SYSTEM_IDS,
  universalFastenerSpacing,
  type MechFastenerRow,
} from "@/lib/engine/fastener-spacing";
import { fastenerLookupKey } from "@/lib/engine/duro-bond-tpo";
import { SectionCalcDialog } from "@/components/section-calc-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const usd = (v: number) =>
  "$" + v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n0 = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 0 });
const n2 = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** What changed, for the "Custom spacing … was cleared because <what> changed" toast. */
const UPSTREAM_WORDS: Record<string, string> = {
  roofSystem: "the roof system",
  attachment: "the attachment",
  duroBondTpo: "the attachment",
  thickness: "the membrane mil",
  designTable: "the design table",
  fieldLap: "the lap",
  pullTest: "the pull test",
};

const ATTACHMENT_LABEL: Record<Attachment, string> = {
  mechanical: "Mechanically Attached",
  adhered: "Fully Adhered",
};

function Num(props: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  step?: string;
  className?: string;
  invalid?: boolean;
  disabled?: boolean;
  onBlur?: () => void;
}) {
  return <NumberField {...props} className={`h-8 ${props.className ?? ""}`} />;
}

function Check(props: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <label
      htmlFor={props.id}
      className={`flex items-center gap-1.5 text-xs ${props.disabled ? "opacity-50" : ""} ${props.className ?? ""}`}
    >
      <input
        id={props.id}
        type="checkbox"
        className="h-3.5 w-3.5"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      {props.label}
    </label>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

function Pick(props: {
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <Select value={props.value} onValueChange={props.onChange} disabled={props.disabled ?? false}>
      <SelectTrigger className={`h-8 ${props.className ?? ""}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {props.options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export interface SectionsScreenProps {
  sections: BidSectionInput[];
  onChange: (next: BidSectionInput[]) => void;
  selected: number;
  onSelect: (i: number) => void;
  admin: EngineAdminData;
  /** Bid-level Roof System / Attached With / adhesive — the defaults a section may override. */
  bidDefaults: {
    roofSystem: string;
    attachment: Attachment;
    membraneAdhesiveName: string;
    /** Duro-Bond TPO as the bid's Attached With (Dec 4, 2026). */
    duroBondTpo?: boolean;
  };
  colorOptions: string[];
  fastenerLookup: MechFastenerRow[] | undefined;
  /**
   * Sections whose field / perimeter / corner o.c. were typed by hand ("Custom spacing"), by id;
   * every other section's o.c. is derived from the pull-test lookup (owner, Oct 26;
   * src/lib/section-chain.ts). Lives beside the sections, not in the engine's section type.
   */
  customSpacing: Record<string, true>;
  onCustomSpacing: (next: Record<string, true>) => void;
  /** Legacy "Standard Size Sheet Discount" checkbox mirrors the estimate-level flag. */
  stdSizeDiscount: boolean;
  onStdSizeDiscount: (v: boolean) => void;
  /** Bid-level AdjustLabor % (what every section inherits unless it overrides). */
  bidAdjustLaborPct: number;
  crewRate: number;
  /** Engine readouts: per-section Man Hours (1:1 with sections) and the bottom-bar totals. */
  totals: {
    sectionHours: number[];
    /** The same hours at 100 % (before AdjustLabor) — the Labor popup's reference. */
    sectionBaseHours?: number[];
    setupHours: number;
    inspectionHours: number;
    roofSqFt: number;
    membraneSqFt: number;
  } | null;
  newSection: () => BidSectionInput;
  onGoUnderlayment: (sectionId: string) => void;
  onGoTearOff: () => void;
}

export function SectionsScreen(p: SectionsScreenProps) {
  const { sections, onChange, admin } = p;
  const i = Math.min(p.selected, sections.length - 1);
  const s = sections[i];
  const [tab, setTab] = useState("A");
  const [showSummary, setShowSummary] = useState(false);
  const [showEnh, setShowEnh] = useState(false);
  const [showLabor, setShowLabor] = useState(false);
  const [calc, setCalc] = useState({ height: 0, lesser: 0 });

  const systemOptions = [...new Set(Object.keys(admin.labor).map((k) => k.split("|")[0]!))];
  const attachmentsFor = (rs: string): Attachment[] => {
    const out: Attachment[] = [];
    for (const k of Object.keys(admin.labor)) {
      const [sys, att] = k.split("|");
      if (sys !== rs) continue;
      if (att === "mechanical") out.push("mechanical");
      else if (att === "adhesive" || att === "adhered") out.push("adhered");
    }
    return out.length ? out : ["mechanical"];
  };

  const upd = (patch: Partial<BidSectionInput>) =>
    onChange(sections.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  // Legacy LoadLapSpacings selection: the saved FieldLap when it is still listed, else the first
  // entry; "Check Pull" stores 0. Re-run whenever a lookup key or the list changes.
  const lapSync = s ? legacyLapOptions(s, p) : null;
  const lapSyncKey = s
    ? `${s.id}|${s.fieldLap}|${lapSync!.checkPull ? "cp" : lapSync!.options.join(",")}`
    : "";
  // The pull test is typed into a draft and committed when the box is left (legacy txt Leave):
  // committing every keystroke ("4", "42", "425") emptied the lap list mid-typing, flipped the
  // tab spacing to "Check Pull" and left the fastener spacing stale (owner report, Sep 24).
  const [pullDraft, setPullDraft] = useState<number | null>(null);
  useEffect(() => setPullDraft(null), [s?.id]);

  // Legacy pull-test autofill (§1) — the chain the owner asked for (Oct 26: "when the pull test,
  // design table, field roll width, etc are updated they update each other"). A change to any
  // lookup key first moves a design table the lookup has no rows for (system + mil) to the
  // nearest offered one, then re-derives the field / perim / corner o.c. from MechFastenerLookup
  // (the lap follows through the LoadLapSpacings effect below). A section on "Custom spacing"
  // keeps its typed o.c. for edits downstream of the lookup; an upstream edit clears the switch
  // and re-derives, with a toast saying why (src/lib/section-chain.ts).
  const updWithSpacing = (patch: Partial<BidSectionInput>) => {
    if (!s) return;
    const fix: Partial<BidSectionInput> = { ...patch };
    const next = { ...s, ...fix };
    const sys = resolveSectionSystem(p.bidDefaults, next);
    // Duro-Bond TPO reads Duro-Bond's plates per 4×8 (Dec 4, 2026; engine/duro-bond-tpo.ts).
    const key = fastenerLookupKey(sys, next.thickness);
    const rsId = key.rsId;
    const lookup = p.fastenerLookup;
    if (lookup?.length && rsId && sys.attachment === "mechanical") {
      const table = next.designTable ?? 60;
      const offered = offeredDesignTables(lookup, rsId, key.thickness);
      if (offered.length && !offered.includes(table))
        next.designTable = fix.designTable = nearestDesignTable(offered, table);
    }
    // Only keys whose value moved count (the pickers re-send the system with the attachment).
    const changedKeys = (Object.keys(patch) as (keyof BidSectionInput)[]).filter(
      (k) => patch[k] !== s[k],
    );
    const cleared = clearCustomOnUpstreamChange(p.customSpacing, s.id, changedKeys);
    if (cleared.cleared) {
      p.onCustomSpacing(cleared.customSpacing);
      const what = changedKeys.map((k) => UPSTREAM_WORDS[k]).find(Boolean) ?? "a lookup key";
      toast.info(
        `Custom spacing on ${s.name || `Section ${i + 1}`} was cleared because ${what} changed; spacing re-derived.`,
      );
    } else if (p.customSpacing[s.id]) {
      upd(fix);
      return;
    }
    upd({ ...fix, ...derivedSpacing(lookup, next, sys) });
  };
  /** The "Custom spacing" switch: on = type your own o.c.; off = back to the lookup's. */
  const setCustomSpacing = (on: boolean) => {
    if (!s) return;
    const nextMap = { ...p.customSpacing };
    if (on) nextMap[s.id] = true;
    else delete nextMap[s.id];
    p.onCustomSpacing(nextMap);
    if (!on) upd(derivedSpacing(p.fastenerLookup, s, resolveSectionSystem(p.bidDefaults, s)));
  };

  // Legacy LoadLapSpacings selection: keep the saved FieldLap while it is still listed, else the
  // first entry; "Check Pull" stores 0. A lap the list forces on the section re-derives the
  // fastener spacing too, so the o.c. never lags the lap it belongs to.
  useEffect(() => {
    if (!s || !lapSync || lapSync.raw.length === 0) return;
    if (lapSync.checkPull) {
      if (s.fieldLap !== 0) updWithSpacing({ fieldLap: 0 });
      return;
    }
    if (!lapSync.options.includes(s.fieldLap)) updWithSpacing({ fieldLap: lapSync.options[0]! });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lapSyncKey]);

  if (!s) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          No roof sections yet — the bid total starts at $0. Add the first section to begin.
        </p>
        <Button
          size="sm"
          onClick={() => {
            onChange([...sections, p.newSection()]);
            p.onSelect(sections.length);
          }}
        >
          + New Section
        </Button>
      </div>
    );
  }

  const sys = resolveSectionSystem(p.bidDefaults, s);
  const laborTable = admin.labor[sys.comboKey];
  const sheetLabels = Object.keys(laborTable?.sheetSizeMultiByLabel ?? {});
  const sheetLabel = resolveSectionSheetLabel(s, sheetLabels);
  const sheetMulti = laborTable?.sheetSizeMultiByLabel[sheetLabel] ?? 1;
  const hasComplexity = roofSystemHasComplexity(sys.roofSystem);
  // Legacy UpdatePreview: the Complexity combo is enabled (and the sheet combo disabled) only
  // while the sheet multiplier is exactly 1.0; otherwise the sheet size is what varies labor.
  const complexityEnabled = hasComplexity && sheetMulti === 1;
  const complexityFactor = sectionComplexityFactor(
    sys.rsId,
    s.complexity,
    sheetMulti,
    laborTable?.complexityFactors,
  );
  const isQuickBid = s.isQuickBid !== false;
  const edges = s.edges?.length ? s.edges : defaultEdges(s.length, s.width);
  // A section drawn in Takeoff keeps its measured outline: its sides are the drawn edges
  // ("1".."N" or A–D for a four-sided outline), and Length / Width are the equivalent rectangle
  // the layout maths use — re-measure in Takeoff to change them (docs/planswift-research.md §4.5).
  const measured = !!s.measured;
  const sideNames: string[] = measured ? edges.map((e) => e.side) : [...EDGE_SIDES];
  const tabValue = sideNames.includes(tab) ? tab : (sideNames[0] ?? "A");
  const bySide = (side: string) => edges.find((e) => e.side === side);
  const sideLength = (side: string) => (side === "A" || side === "C" ? s.length : s.width);
  const corners: PerimCorners = s.perimCorners ?? [false, false, false, false];
  const cornerAvail = availableCorners(edges);
  const zones = resolveSectionZones({ ...s, edges });
  const area = s.length * s.width;
  const adjust = s.adjustLaborPct ?? p.bidAdjustLaborPct;
  const hours = p.totals?.sectionHours[i] ?? 0;
  const baseHours = p.totals?.sectionBaseHours?.[i] ?? 0;
  const tabOptions = TAB_OPTIONS_BY_SYSTEM[sys.roofSystem];
  // Legacy frmRoofSection.LoadLapSpacings (see legacyLapOptions): tab spacings for sheets, roll
  // widths for rolls, filtered by the pull test under a mechanical attachment.
  const lap = legacyLapOptions(s, p);
  // Duro-Tuff on a mechanical perimeter: the legacy Advanced form's DT custom group applies.
  const isTuffMech = sys.rsId === 3 && sys.attachment === "mechanical";
  const tuffRollWidths = Object.keys(admin.rollGoodWidthMulti?.[3] ?? {})
    .map(Number)
    .filter((w) => w > 0)
    .sort((a, b) => a - b);

  const setEdges = (next: EdgeInput[], extra: Partial<BidSectionInput> = {}) =>
    upd({ edges: next, ...extra });
  const setEdge = (side: string, patch: Partial<EdgeInput>, extra: Partial<BidSectionInput> = {}) =>
    setEdges(
      edges.map((e) => (e.side === side ? { ...e, ...patch } : e)),
      extra,
    );

  /** Length / Width edits re-run the legacy side lengths (A/C = Length, B/D = Width). */
  const setDims = (patch: { length?: number; width?: number }) => {
    const length = patch.length ?? s.length;
    const width = patch.width ?? s.width;
    const next = edges.map((e) => {
      const oldLen = e.lengthFt;
      const newLen = e.side === "A" || e.side === "C" ? length : width;
      if (oldLen === newLen) return e;
      const ne: EdgeInput = { ...e, lengthFt: newLen };
      // Runs that were still "the whole side" follow the new side length.
      if (e.perimLengthFt !== undefined && e.perimLengthFt === oldLen) ne.perimLengthFt = newLen;
      if (e.termLengthFt !== undefined && e.termLengthFt === oldLen) ne.termLengthFt = newLen;
      if (e.arpLengthFt !== undefined && e.arpLengthFt === oldLen) ne.arpLengthFt = newLen;
      if (e.blockingFt > 0 && e.blockingFt === Math.round(oldLen))
        ne.blockingFt = Math.round(newLen);
      return ne;
    });
    setEdges(next, { length, width });
  };

  /** Legacy cbSideXIsPerim_CheckedChanged: perimeter run = side length; corners auto-mark. */
  const setPerimeter = (side: string, checked: boolean) => {
    const idx = EDGE_SIDES.indexOf(side as (typeof EDGE_SIDES)[number]);
    const nextEdges = edges.map((e) =>
      e.side === side
        ? checked
          ? { ...e, isPerimeter: true, perimLengthFt: e.lengthFt }
          : { ...e, isPerimeter: false, perimLengthFt: 0, hasTallWall: false }
        : e,
    );
    const nc: PerimCorners = [...corners];
    if (idx >= 0) {
      const perim = (j: number) => nextEdges.find((e) => e.side === EDGE_SIDES[j])?.isPerimeter;
      const cA = idx; // corner between this side and the next
      const cB = (idx + 3) % 4; // corner between the previous side and this one
      if (checked) {
        if (perim((idx + 1) % 4)) nc[cA] = true;
        if (perim((idx + 3) % 4)) nc[cB] = true;
      } else {
        nc[cA] = false;
        nc[cB] = false;
      }
    }
    setEdges(nextEdges, { perimCorners: nc });
  };

  const setCorner = (c: number, v: boolean) => {
    const nc: PerimCorners = [...corners];
    nc[c] = v;
    upd({ perimCorners: nc });
  };

  const setQuickBid = (quick: boolean) => {
    if (quick) {
      upd({ isQuickBid: true });
      return;
    }
    // Legacy optQuick_CheckedChanged: the perimeter edge options are cleared and hidden.
    const nextEdges = edges.map((e) => ({
      ...e,
      isPerimeter: false,
      perimLengthFt: 0,
      hasTallWall: false,
    }));
    setEdges(nextEdges, { isQuickBid: false, perimCorners: [false, false, false, false] });
  };

  // Membrane mil guard: the section's own system + attachment decides the offered mils.
  const milChoice = sectionMilChoices(
    offeredMils(admin, sys.roofSystem, sys.attachment),
    s.thickness,
  );

  // ── Legacy VerifyFields (non-blocking hints; the legacy form refuses to save on any) ──
  const problems: string[] = [];
  if (!(s.width > 0)) problems.push("Width");
  if (!(s.length > 0)) problems.push("Length");
  if (!sheetLabel) problems.push("Sheet Size");
  if (!s.deckType) problems.push("Deck Type");
  if (!laborTable) problems.push("Undefined Attachment Method");
  const perimCount = (a: string, b: string) =>
    (bySide(a)?.isPerimeter ? 1 : 0) + (bySide(b)?.isPerimeter ? 1 : 0);
  if (
    sys.rsId === 1 &&
    (s.width < perimCount("A", "C") * s.enhancementWidthFt ||
      s.length < perimCount("B", "D") * s.enhancementWidthFt)
  ) {
    problems.push(
      "Perim Enhancement is greater than Roof Dimension — increase the size of the Roof Section, or decrease the Enhancement Width",
    );
  }
  if (lap.raw.length > 0 && !lap.checkPull && !lap.options.includes(s.fieldLap))
    problems.push("Lap Spacing — select a Tab Spacing");
  if (
    sys.rsId === 1 &&
    sys.attachment === "mechanical" &&
    (s.pullTest ?? 0) > 0 &&
    s.pullTest! < 140
  ) {
    problems.push("Pull Test is < 140 — Custom Enhancement may be necessary for this Roof Section");
  }
  if (sheetLabel && sheetSizeSqFt(sheetLabel) > area && sheetLabels.length > 1) {
    problems.push(
      "The average sheet size you have selected is larger than the roof section you have specified",
    );
  }
  const anyPerim = edges.some((e) => e.isPerimeter);
  if (anyPerim) {
    if (!(s.enhancementWidthFt > 0)) problems.push("Perimeter Enhancement Width is less than 0");
    else if (sys.rsId === 3) {
      if (s.enhancementWidthFt < 5) problems.push("Perimeter Enhancement Width < 5");
    } else if (sys.rsId !== 2 && s.enhancementWidthFt < 12) {
      problems.push("Perimeter Enhancement Width < 12");
    }
  }
  for (const e of edges) {
    const len = e.lengthFt;
    if (e.arpSizeIn > 0) {
      const a = edgeArpLength(e);
      if (!(a > 0)) problems.push(`ARP Side ${e.side} Length`);
      else if (a > len) problems.push(`ARP Side ${e.side} Length > Than Side Length`);
    }
    if (e.blockingFt < 0) problems.push(`Wood Side ${e.side} Length`);
    if (e.termination && e.termination !== "No Termination" && !(edgeTermLength(e) > 0))
      problems.push(`Termination Side ${e.side} Length`);
    if (e.isPerimeter) {
      const pl = edgePerimLength(e);
      if (!(pl > 0) || pl > len) problems.push(`Perimeter Side ${e.side} Length`);
    }
  }
  if (!isQuickBid && area > 3000) {
    problems.push(
      "Durolast does not manufacture sheets with a square footage greater than 3,000 s.f.",
    );
  }
  const sheetSf = sheetLabel ? sheetSizeSqFt(sheetLabel) : 0;
  const bigSheetNote =
    sheetSf >= 2500 && sheetSf <= 3000
      ? `Any sheets ordered between 2500 and 3000 square feet have length and width limitations. Please verify that this sheet does not exceed ${sheetLabel} and that Duro-Last will manufacture it in the dimensions you have entered.`
      : null;

  // Calculated spacing label (legacy lblCalcedSpacing). When the lookup finds nothing — and
  // whenever the lap pick reads "Check Pull" — the line says why and what fixes it (the lb the
  // lookup needs, or a lap that works at the entered pull test) instead of the bare error.
  const isCustom = !!p.customSpacing[s.id];
  const lookupKey = fastenerLookupKey(sys, s.thickness);
  const lookupRsId = sys.attachment === "mechanical" ? lookupKey.rsId : 0;
  let calcedSpacing: { text: string; ok: boolean } | null = null;
  if (lookupRsId && p.fastenerLookup?.length && ((s.pullTest ?? 0) > 0 || lap.checkPull)) {
    const res = universalFastenerSpacing(p.fastenerLookup, {
      roofSystemId: lookupRsId,
      thickness: lookupKey.thickness,
      designTable: s.designTable ?? 60,
      tabSpacings: [s.fieldLap],
      pullTest: s.pullTest ?? 0,
      columnOffset: 0,
    });
    // Duro-Bond's lookup columns are induction plates PER 4×8 BOARD (legacy "6 per 4x8"), not
    // inches on centre.
    calcedSpacing = res.ok
      ? { ok: true, text: sys.duroBond ? `${res.inches} per 4x8` : `${res.inches}" oc` }
      : {
          ok: false,
          text: pullTestAdvice(p.fastenerLookup, {
            roofSystemId: lookupRsId,
            thickness: lookupKey.thickness,
            designTable: s.designTable ?? 60,
            lap: lap.checkPull ? 0 : s.fieldLap,
            pullTest: s.pullTest ?? 0,
            laps: lap.raw,
          }).message,
        };
  }

  const sideRow = (side: string) => {
    const e = bySide(side);
    if (!e) return null;
    const len = e.lengthFt;
    const idx = EDGE_SIDES.indexOf(side as (typeof EDGE_SIDES)[number]);
    const hasTerm = e.termination !== "" && e.termination !== "No Termination";
    return (
      <div className="space-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-medium">
            Side {side}: {n2(len)}′
          </span>
          {isQuickBid && (
            <>
              <Check
                id={`perim-${s.id}-${side}`}
                checked={e.isPerimeter}
                onChange={(v) => setPerimeter(side, v)}
                label="Is Perimeter Edge"
              />
              <div className="flex items-center gap-1">
                <span className="text-muted-foreground">Perim length</span>
                <Num
                  className="w-[84px]"
                  step="0.01"
                  disabled={!e.isPerimeter}
                  invalid={e.isPerimeter && !(edgePerimLength(e) > 0 && edgePerimLength(e) <= len)}
                  value={e.isPerimeter ? edgePerimLength(e) : 0}
                  onChange={(v) => setEdge(side, { perimLengthFt: Math.round(v * 100) / 100 })}
                />
              </div>
              <Check
                id={`tall-${s.id}-${side}`}
                checked={e.hasTallWall ?? false}
                disabled={!e.isPerimeter}
                onChange={(v) => setEdge(side, { hasTallWall: v })}
                label="w/ Wall > 2ft"
              />
            </>
          )}
        </div>
        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
          <Field label="Termination">
            <Pick
              value={e.termination || "No Termination"}
              options={TERMINATION_OPTIONS}
              onChange={(v) => setEdge(side, { termination: v })}
            />
          </Field>
          <Field label="Length">
            <Num
              className="w-[84px]"
              step="0.01"
              disabled={!hasTerm}
              invalid={hasTerm && !(edgeTermLength(e) > 0)}
              value={hasTerm ? edgeTermLength(e) : 0}
              onChange={(v) => setEdge(side, { termLengthFt: v })}
            />
          </Field>
          <Field label="ARP">
            <Pick
              value={e.arpSizeIn === 0 ? "None" : `${e.arpSizeIn}"`}
              options={ARP_SIZE_OPTIONS.map((a) => (a === 0 ? "None" : `${a}"`))}
              onChange={(v) =>
                setEdge(side, { arpSizeIn: v === "None" ? 0 : Number(v.slice(0, -1)) })
              }
            />
          </Field>
          <Field label="Length">
            <Num
              className="w-[84px]"
              step="0.01"
              disabled={e.arpSizeIn === 0}
              invalid={e.arpSizeIn > 0 && !(edgeArpLength(e) > 0 && edgeArpLength(e) <= len)}
              value={e.arpSizeIn > 0 ? edgeArpLength(e) : 0}
              onChange={(v) => setEdge(side, { arpLengthFt: v })}
            />
          </Field>
          <Check
            id={`wood-${s.id}-${side}`}
            checked={e.blockingFt > 0}
            onChange={(v) => setEdge(side, { blockingFt: v ? Math.round(len) : 0 })}
            label="Use Wood Blocking"
            className="pb-2"
          />
          <Field label="Length">
            <Num
              className="w-[84px]"
              step="1"
              disabled={!(e.blockingFt > 0)}
              value={e.blockingFt}
              onChange={(v) => setEdge(side, { blockingFt: v })}
            />
          </Field>
        </div>
        {idx >= 0 && !isQuickBid && (
          <p className="text-[11px] text-muted-foreground">
            Perimeter edge options are unavailable when entering D/L roof sheets.
          </p>
        )}
      </div>
    );
  };

  /** Legacy UpdatePreview side caption: "A: 100', 2" Drip Edge, 100 Blocking, ARP: 12"". */
  const sideCaption = (side: string) => {
    const e = bySide(side);
    if (!e) return `${side}: ${n2(sideLength(side))}′`;
    const parts = [`${side}: ${n2(e.lengthFt)}′`];
    if (e.termination && e.termination !== "No Termination") parts.push(e.termination);
    if (e.blockingFt > 0) parts.push(`${n2(e.blockingFt)} Blocking`);
    if (e.arpSizeIn > 0) parts.push(`ARP: ${e.arpSizeIn}"`);
    return parts.join(", ");
  };
  const perimCaption = (side: string) => {
    const e = bySide(side);
    return e?.isPerimeter ? `${n2(edgePerimLength(e))}′ Perim` : null;
  };
  const cornerBox = (c: number, cls: string) =>
    cornerAvail[c] ? (
      <input
        type="checkbox"
        title={`Corner ${c + 1} (${EDGE_SIDES[c]}/${EDGE_SIDES[(c + 1) % 4]})`}
        className={`absolute h-3.5 w-3.5 ${cls}`}
        checked={corners[c]}
        onChange={(e) => setCorner(c, e.target.checked)}
      />
    ) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {sections.length} roof {sections.length === 1 ? "section" : "sections"}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowSummary(true)}>
            Summary
          </Button>
          <SectionCalcDialog
            section={s}
            admin={admin}
            roofSystem={sys.roofSystem}
            attachment={sys.attachment}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const copy: BidSectionInput = JSON.parse(JSON.stringify(s));
              copy.id = `s${Date.now().toString(36)}`;
              copy.name = `${s.name} (copy)`;
              onChange([...sections, copy]);
              p.onSelect(sections.length);
            }}
          >
            Copy
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onChange(sections.filter((_, j) => j !== i));
              p.onSelect(Math.max(0, Math.min(i, sections.length - 2)));
            }}
          >
            Remove
          </Button>
          <Button
            size="sm"
            onClick={() => {
              onChange([...sections, p.newSection()]);
              p.onSelect(sections.length);
            }}
          >
            + New Section
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* ── Left: the legacy entry form ── */}
        <div className="min-w-0 space-y-3 rounded-md border p-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Custom Name">
              <Input
                className="h-8 w-[200px] font-medium"
                value={s.name}
                onChange={(e) => upd({ name: e.target.value })}
              />
            </Field>
            <Field label={measured ? "Length (ft, layout)" : "Length (ft)"}>
              <Num
                className="w-[96px]"
                step="0.01"
                invalid={!(s.length > 0)}
                value={s.length}
                disabled={measured}
                onChange={(v) => setDims({ length: v })}
              />
            </Field>
            <Field label={measured ? "Width (ft, layout)" : "Width (ft)"}>
              <Num
                className="w-[96px]"
                step="0.01"
                invalid={!(s.width > 0)}
                value={s.width}
                disabled={measured}
                onChange={(v) => setDims({ width: v })}
              />
            </Field>
            {measured && s.measured && (
              <p className="basis-full text-xs text-muted-foreground">
                Measured in Takeoff: {n0(s.measured.areaSqFt)} sq ft, {n0(s.measured.perimeterFt)}{" "}
                ft around, {edges.length} sides. Length × Width is the rectangle of the same area
                and perimeter (the sheet and roll layout); the edges below are the drawn sides.
                Re-measure in Takeoff to change the shape.
              </p>
            )}
            <Field label="Deck Type">
              <Pick
                className="w-[150px]"
                value={s.deckType}
                options={admin.deckOrder}
                onChange={(v) => upd({ deckType: v })}
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <Field label="Roof System">
              <Pick
                className="w-[170px]"
                value={sys.roofSystem}
                options={
                  systemOptions.includes(sys.roofSystem)
                    ? systemOptions
                    : [sys.roofSystem, ...systemOptions]
                }
                onChange={(v) => {
                  const atts = attachmentsFor(v);
                  const att = atts.includes(sys.attachment) ? sys.attachment : atts[0]!;
                  // A new system starts on its own fasteners: Duro-Bond TPO is picked again under
                  // Attached With (Dec 4, 2026).
                  const patch: Partial<BidSectionInput> = {
                    roofSystem: v,
                    attachment: att,
                    duroBondTpo: false,
                  };
                  const tabs = TAB_OPTIONS_BY_SYSTEM[v];
                  if (tabs && !tabs.includes(s.fieldLap)) patch.fieldLap = tabs[1] ?? tabs[0]!;
                  // Thickness must exist on the new system (TPO 45/60/80 — default 60).
                  const nlt = admin.labor[`${v}|${att === "adhered" ? "adhesive" : "mechanical"}`];
                  const mils = Object.keys(nlt?.thicknessLaborByMil ?? {})
                    .map(Number)
                    .filter((n) => n > 0);
                  if (mils.length && !mils.includes(s.thickness))
                    patch.thickness = mils.includes(60) ? 60 : mils[0]!;
                  // And a colour the new system offers (EPDM: Black or White, Black by default).
                  const color = snapMembraneColor(v, s.color, p.colorOptions);
                  if (color !== s.color) patch.color = color;
                  // And a sheet size the new combo offers (owner, Oct 26; lib/bid-sheets.ts);
                  // the lap follows the sheet through the LoadLapSpacings effect above.
                  if (s.isQuickBid !== false) {
                    const label = nearestSheetLabel(
                      offeredSheetLabels(admin, v, att),
                      s.sheetSizeLabel,
                    );
                    if (label !== s.sheetSizeLabel) patch.sheetSizeLabel = label;
                  }
                  updWithSpacing(patch);
                }}
              />
            </Field>
            <Field label="Attached With">
              {(() => {
                // Legacy frmRoofSection.LoadAttachmentSystem (0x94348): the system's fasteners
                // entry + the adhesives with coverage rows for it (Duro-Bond: fasteners only).
                const opts = attachedWithOptions(admin, sys.roofSystem, "roof");
                const cur = attachedWithLabel(
                  opts,
                  sys.attachment,
                  sys.adhesiveName,
                  sys.duroBondTpo,
                );
                return (
                  <Pick
                    className="w-[220px]"
                    value={cur}
                    options={
                      opts.some((o) => o.label === cur)
                        ? opts.map((o) => o.label)
                        : [cur, ...opts.map((o) => o.label)]
                    }
                    onChange={(v) => {
                      const o = opts.find((x) => x.label === v);
                      if (!o) return;
                      // The new combo's sheets (owner, Oct 26; lib/bid-sheets.ts): a sheet it
                      // does not offer moves to the nearest; the lap follows the sheet through
                      // the LoadLapSpacings effect above.
                      const label =
                        s.isQuickBid !== false
                          ? nearestSheetLabel(
                              offeredSheetLabels(admin, sys.roofSystem, o.attachment),
                              s.sheetSizeLabel,
                            )
                          : s.sheetSizeLabel;
                      updWithSpacing({
                        roofSystem: sys.roofSystem,
                        attachment: o.attachment,
                        // Duro-Bond TPO or not, said on the section so a bid default never
                        // decides it for a section picked here (Dec 4, 2026).
                        duroBondTpo: o.duroBondTpo === true,
                        ...(o.attachment === "adhered"
                          ? { membraneAdhesiveName: o.adhesiveName }
                          : {}),
                        ...(label !== s.sheetSizeLabel ? { sheetSizeLabel: label } : {}),
                      });
                    }}
                  />
                );
              })()}
            </Field>
            <Field label="Type (mil)">
              <Pick
                className={milChoice.notOffered ? "w-[150px] border-destructive" : "w-[90px]"}
                value={milChoice.value}
                // The combo's thickness table (Duro-Last 40/50/60, Duro-Tech TPO 45/60/80 …); the
                // legacy trio when the combo carries none. A saved thickness the system does not
                // offer stays listed as "50 (not offered)" — it would price at $0.
                options={milChoice.options}
                onChange={(v) => {
                  const m = parseInt(v, 10);
                  if (Number.isFinite(m) && m > 0 && m !== s.thickness)
                    updWithSpacing({ thickness: m });
                }}
              />
            </Field>
            <Field label="Color">
              <Pick
                className="w-[120px]"
                value={s.color}
                // The section's own system's colours (owner, Oct 22: EPDM is Black or White).
                options={(() => {
                  const colors = membraneColors(sys.roofSystem, p.colorOptions);
                  return colors.includes(s.color) ? colors : [s.color, ...colors];
                })()}
                onChange={(v) => upd({ color: v })}
              />
            </Field>
            {milChoice.notOffered && (
              <p className="basis-full text-xs text-destructive">
                {s.thickness} mil is not offered for {sys.roofSystem} — pick one
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <Field label="Pull Test (lbs)">
              {/* The arrows move by 25 lbs (owner, Oct 13); any number can still be typed. */}
              <Num
                className="w-[100px]"
                step="25"
                value={pullDraft ?? s.pullTest ?? 0}
                invalid={sys.rsId === 1 && (s.pullTest ?? 0) > 0 && s.pullTest! < 140}
                onChange={setPullDraft}
                onBlur={() => {
                  if (pullDraft === null) return;
                  if (pullDraft !== (s.pullTest ?? 0)) updWithSpacing({ pullTest: pullDraft });
                  setPullDraft(null);
                }}
              />
            </Field>
            <Field label="Design Table (psf)">
              <Pick
                className="w-[100px]"
                value={String(s.designTable ?? 60)}
                // The tables the lookup has rows for (system + mil) under a mechanical
                // attachment — an adhered section's table is not used by the lookup, so it keeps
                // the full list. A saved table that is not listed stays, so the box is never
                // blank (the chain moves it on the next lookup-key edit).
                options={(() => {
                  const offered = lookupRsId
                    ? offeredDesignTables(p.fastenerLookup, lookupRsId, lookupKey.thickness)
                    : DESIGN_TABLE_OPTIONS;
                  const cur = s.designTable ?? 60;
                  return (offered.includes(cur) ? offered : [cur, ...offered]).map(String);
                })()}
                onChange={(v) => updWithSpacing({ designTable: Number(v) })}
              />
            </Field>
            <Field label={lap.isRollWidth ? "Field Roll Width (in)" : "Field Tab Spacing (in)"}>
              {lap.raw.length ? (
                <Pick
                  className="w-[100px]"
                  value={lap.checkPull ? CHECK_PULL : String(s.fieldLap)}
                  options={
                    lap.checkPull
                      ? [CHECK_PULL]
                      : [
                          ...(lap.options.includes(s.fieldLap) ? [] : [String(s.fieldLap)]),
                          ...lap.options.map(String),
                        ]
                  }
                  onChange={(v) => updWithSpacing({ fieldLap: v === CHECK_PULL ? 0 : Number(v) })}
                />
              ) : (
                <Num
                  className="w-[100px]"
                  value={s.fieldLap}
                  onChange={(v) => updWithSpacing({ fieldLap: v })}
                />
              )}
            </Field>
            {sys.attachment === "mechanical" && (
              <>
                <Field label={sys.duroBond ? "Plates per 4×8" : "Fastener OC (in)"}>
                  <Num
                    className="w-[100px]"
                    value={s.fastenerOc}
                    disabled={!isCustom}
                    onChange={(v) => upd({ fastenerOc: v })}
                  />
                </Field>
                <div className="pb-1">
                  <label className="flex items-center gap-2 text-xs">
                    <Switch
                      checked={isCustom}
                      onCheckedChange={setCustomSpacing}
                      aria-label="Custom spacing"
                    />
                    Custom spacing
                  </label>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Field, perimeter and corner spacing come from the pull-test lookup; turn this on
                    to type your own.
                  </p>
                </div>
              </>
            )}
            {calcedSpacing && (
              <p
                className={`pb-2 text-xs ${calcedSpacing.ok ? "text-muted-foreground" : "text-destructive"}`}
              >
                Calc&apos;d spacing: {calcedSpacing.text}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <Field label="Avg. Sheet Size">
              <Pick
                className="w-[130px]"
                value={sheetLabel || "—"}
                options={sheetLabels.length ? sheetLabels : [sheetLabel || "—"]}
                disabled={complexityEnabled || !isQuickBid}
                onChange={(v) => upd({ sheetSizeLabel: v })}
              />
            </Field>
            <Field label="Complexity">
              <Pick
                className="w-[130px]"
                value={hasComplexity ? COMPLEXITY_LABELS[s.complexity ?? 2]! : "None"}
                options={hasComplexity ? COMPLEXITY_LABELS : ["None"]}
                disabled={!complexityEnabled}
                onChange={(v) => {
                  const id = COMPLEXITY_LABELS.indexOf(v as (typeof COMPLEXITY_LABELS)[number]);
                  if (id >= 0) upd({ complexity: id });
                }}
              />
            </Field>
            {hasComplexity && (
              <p className="pb-2 text-xs text-muted-foreground">factor ×{complexityFactor}</p>
            )}
            <Check
              id={`std-${s.id}`}
              checked={p.stdSizeDiscount}
              onChange={p.onStdSizeDiscount}
              label="Standard Size Sheet Discount"
              className="pb-2"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-1.5">
              <input
                type="radio"
                name={`qb-${s.id}`}
                checked={isQuickBid}
                onChange={() => setQuickBid(true)}
              />
              Quick Bid
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="radio"
                name={`qb-${s.id}`}
                checked={!isQuickBid}
                onChange={() => setQuickBid(false)}
              />
              Enter D/L Roof Sheets
            </label>
          </div>
          {!isQuickBid && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
              When entering individual D/L roof sheets no automatic calculation is performed for
              necessary waste or overlap. You will have to figure these factors into your Duro-Last
              sheet sizes. The average sheet size is derived from the section area ({sheetLabel}).
            </p>
          )}
          {bigSheetNote && <p className="text-xs text-muted-foreground">{bigSheetNote}</p>}

          {/* Legacy link labels: Perimeter & Enhancement / Labor / Setup / Inspection */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-2 text-xs">
            <button
              type="button"
              className="font-medium text-primary underline"
              onClick={() => setShowEnh(true)}
            >
              Perimeter &amp; Enhancement: {s.enhancementWidthFt}′ ({zones.perimLengthFt}′ perim,{" "}
              {zones.cornerLengthFt}′ corner)
            </button>
            <button
              type="button"
              className="font-medium text-primary underline"
              onClick={() => setShowLabor(true)}
            >
              Labor: {n2(hours)} hours ({100 + adjust}%
              {s.adjustLaborPct !== undefined ? ", section override" : ""})
            </button>
            <span>Setup: {n2(p.totals?.setupHours ?? 0)} h</span>
            <span>Inspection: {n2(p.totals?.inspectionHours ?? 0)} h</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span>
              Man Hours: <b className="tabular-nums">{n2(hours)}</b>
            </span>
            <span>
              Labor Cost: <b className="tabular-nums">{usd(hours * p.crewRate)}</b>
            </span>
            <span>
              Roof Sq Ft: <b className="tabular-nums">{n0(area)}</b>
            </span>
            <span className="text-muted-foreground">
              Underlayment:{" "}
              <button
                type="button"
                className="text-primary underline"
                onClick={() => p.onGoUnderlayment(s.id)}
              >
                {sectionLayers(s).length} layer{sectionLayers(s).length === 1 ? "" : "s"}
              </button>
              {" · "}Tear-off:{" "}
              <button type="button" className="text-primary underline" onClick={p.onGoTearOff}>
                {s.tearOff ? s.tearOffType || "on" : "off"}
              </button>
            </span>
          </div>
          <Field label="Notes">
            <Input
              className="h-8"
              value={s.notes ?? ""}
              placeholder="Optional notes for this section…"
              onChange={(e) => upd({ notes: e.target.value })}
            />
          </Field>
          {problems.length > 0 && (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs text-destructive">
              <p className="font-medium">The following field(s) have invalid values:</p>
              <ul className="list-disc pl-4">
                {problems.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* ── Right: Edge Options + preview + summary list ── */}
        <div className="space-y-3">
          <div className="rounded-md border p-3">
            <p className="mb-2 text-xs font-semibold">Edge Options</p>
            <Tabs value={tabValue} onValueChange={setTab}>
              <TabsList className="h-8 flex-wrap">
                {sideNames.map((side) => (
                  <TabsTrigger key={side} value={side} className="h-7 px-3 text-xs">
                    Side {side}
                  </TabsTrigger>
                ))}
              </TabsList>
              {sideNames.map((side) => (
                <TabsContent key={side} value={side} className="mt-2">
                  {sideRow(side)}
                </TabsContent>
              ))}
            </Tabs>
          </div>

          {/* Legacy pnlView preview: rectangle, side captions, "n' Perim" labels, corner boxes */}
          {measured ? (
            <div className="rounded-md border p-3 text-[11px]">
              <p className="mb-1 text-xs font-semibold">Drawn sides</p>
              <ul className="space-y-0.5">
                {edges.map((e, i) => (
                  <li key={e.side}>
                    {sideCaption(e.side)}
                    {perimCaption(e.side) ? ` — ${perimCaption(e.side)}` : ""}
                    {corners[i] && cornerAvail[i] ? " — corner enhanced" : ""}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-muted-foreground">
                Corners were marked in Takeoff on outside corners between two perimeter sides.
              </p>
            </div>
          ) : (
            <div className="rounded-md border p-3">
              <div className="grid grid-cols-[minmax(0,1fr)] gap-1 text-[11px]">
                <p className="text-center">{sideCaption("A")}</p>
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
                  <p className="max-w-[90px] text-right">{sideCaption("D")}</p>
                  <div className="relative mx-auto h-36 w-full max-w-[220px] border-2 border-foreground/60 bg-muted/30">
                    {cornerBox(3, "left-0.5 top-0.5")}
                    {cornerBox(0, "right-0.5 top-0.5")}
                    {cornerBox(1, "bottom-0.5 right-0.5")}
                    {cornerBox(2, "bottom-0.5 left-0.5")}
                    {perimCaption("A") && (
                      <span className="absolute inset-x-0 top-1 text-center text-[10px] text-primary">
                        {perimCaption("A")}
                      </span>
                    )}
                    {perimCaption("C") && (
                      <span className="absolute inset-x-0 bottom-1 text-center text-[10px] text-primary">
                        {perimCaption("C")}
                      </span>
                    )}
                    {perimCaption("D") && (
                      <span
                        className="absolute inset-y-0 left-1 flex items-center text-[10px] text-primary"
                        style={{ writingMode: "vertical-rl" }}
                      >
                        {perimCaption("D")}
                      </span>
                    )}
                    {perimCaption("B") && (
                      <span
                        className="absolute inset-y-0 right-1 flex items-center text-[10px] text-primary"
                        style={{ writingMode: "vertical-rl" }}
                      >
                        {perimCaption("B")}
                      </span>
                    )}
                    <span className="absolute inset-0 flex items-center justify-center text-[10px] text-muted-foreground">
                      {laborTable ? `${n0(area)} sf (fill)` : "No Membrane"}
                    </span>
                  </div>
                  <p className="max-w-[90px]">{sideCaption("B")}</p>
                </div>
                <p className="text-center">{sideCaption("C")}</p>
                {cornerAvail.some(Boolean) && (
                  <p className="text-center text-[10px] text-muted-foreground">
                    Tick a corner box to enhance that corner (both adjacent sides are perimeter
                    edges).
                  </p>
                )}
              </div>
            </div>
          )}

          {/* lvSummary: Section | L | W | System | Attach | Deck Type | Color | Lap */}
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Section</TableHead>
                  <TableHead className="text-right">L</TableHead>
                  <TableHead className="text-right">W</TableHead>
                  <TableHead>System</TableHead>
                  <TableHead>Attach</TableHead>
                  <TableHead>Deck Type</TableHead>
                  <TableHead>Color</TableHead>
                  <TableHead className="text-right">Lap</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sections.map((s2, i2) => {
                  const sys2 = resolveSectionSystem(p.bidDefaults, s2);
                  const milBad = !offeredMils(admin, sys2.roofSystem, sys2.attachment).includes(
                    s2.thickness,
                  );
                  return (
                    <TableRow
                      key={s2.id}
                      onClick={() => p.onSelect(i2)}
                      className={i2 === i ? "cursor-pointer bg-muted/60" : "cursor-pointer"}
                    >
                      <TableCell className="whitespace-nowrap font-medium">
                        {s2.name}
                        {milBad && (
                          <span className="block text-[11px] font-normal text-destructive">
                            {s2.thickness} mil is not offered for {sys2.roofSystem} — pick one
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{n2(s2.length)}</TableCell>
                      <TableCell className="text-right tabular-nums">{n2(s2.width)}</TableCell>
                      <TableCell className="whitespace-nowrap">{sys2.roofSystem}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {sys2.attachment === "adhered" ? "Adhered" : "Mechanical"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{s2.deckType}</TableCell>
                      <TableCell>{s2.color}</TableCell>
                      <TableCell className="text-right tabular-nums">{s2.fieldLap}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>

      {/* Legacy bottom bar: Setup / Inspection / Roof SqFt / Membrane SqFt */}
      <div className="flex flex-wrap gap-x-6 gap-y-1 border-t pt-3 text-xs">
        <span>
          Setup time: <b className="tabular-nums">{n2(p.totals?.setupHours ?? 0)} h</b>
        </span>
        <span>
          Inspection time: <b className="tabular-nums">{n2(p.totals?.inspectionHours ?? 0)} h</b>
        </span>
        <span>
          Roof sq ft: <b className="tabular-nums">{n0(p.totals?.roofSqFt ?? 0)}</b>
        </span>
        <span>
          Membrane sq ft: <b className="tabular-nums">{n0(p.totals?.membraneSqFt ?? 0)}</b>
        </span>
      </div>

      {/* Perimeter & Enhancement (frmRoofSectionAdv: width + calculator + custom zone OC / laps) */}
      <Dialog open={showEnh} onOpenChange={setShowEnh}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Perimeter &amp; Enhancement — {s.name}</DialogTitle>
            <DialogDescription>
              Perimeter enhancement width and the custom perimeter / corner fastening.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Perim Enhancement Width (ft)">
                <Num
                  className="w-[110px]"
                  value={s.enhancementWidthFt}
                  onChange={(v) => upd({ enhancementWidthFt: v })}
                />
              </Field>
              {/* Derived from the pull-test lookup unless the section's "Custom spacing" is on. */}
              {sys.attachment === "mechanical" && (
                <>
                  <Field label="Perim OC (in)">
                    <Num
                      className="w-[90px]"
                      value={s.perimFastenerOc}
                      disabled={!isCustom}
                      onChange={(v) => upd({ perimFastenerOc: v })}
                    />
                  </Field>
                  <Field label="Corner OC (in)">
                    <Num
                      className="w-[90px]"
                      value={s.cornerFastenerOc}
                      disabled={!isCustom}
                      onChange={(v) => upd({ cornerFastenerOc: v })}
                    />
                  </Field>
                </>
              )}
            </div>
            {isTuffMech && (
              /* Legacy frmRoofSectionAdv "Duro-Tuff Options" (grpDTCustomSettings): Use Custom
                 Spacings → NumCustomRows(0/1) of the FIXED 30" outer / 60" inner rows, per-tier
                 perimeter / corner fastener spacing, field roll width and field spacing. */
              <div className="rounded-md border p-2">
                <label className="mb-2 flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={!!s.tuffCustom}
                    onChange={(e) => {
                      if (!e.target.checked) {
                        const nx = { ...s };
                        delete nx.tuffCustom;
                        onChange(sections.map((x, j) => (j === i ? nx : x)));
                        return;
                      }
                      // Seeded the way the legacy form loads: the BA-default rows (1 outer, 2
                      // inner) and the section's current spacings.
                      upd({
                        tuffCustom: {
                          rows: [1, 2],
                          perimOc: [s.perimFastenerOc, s.perimFastenerOc],
                          cornerOc: [s.cornerFastenerOc, s.cornerFastenerOc],
                        },
                      });
                    }}
                  />
                  Duro-Tuff Options — Use Custom Spacings
                </label>
                {s.tuffCustom && (
                  <div className="space-y-2">
                    {([0, 1] as const).map((t) => (
                      <div key={t} className="flex flex-wrap items-end gap-3">
                        <Field label={t === 0 ? 'Outer rows @ 30"' : 'Inner rows @ 60"'}>
                          <Num
                            className="w-[80px]"
                            value={s.tuffCustom!.rows[t]}
                            onChange={(v) => {
                              const rows = [...s.tuffCustom!.rows] as [number, number];
                              rows[t] = Math.max(0, Math.round(v));
                              upd({ tuffCustom: { ...s.tuffCustom!, rows } });
                            }}
                          />
                        </Field>
                        <Field label="Perim fastener OC (in)">
                          <Num
                            className="w-[90px]"
                            value={s.tuffCustom!.perimOc[t]}
                            onChange={(v) => {
                              const perimOc = [...s.tuffCustom!.perimOc] as [number, number];
                              perimOc[t] = v;
                              upd({ tuffCustom: { ...s.tuffCustom!, perimOc } });
                            }}
                          />
                        </Field>
                        <Field label="Corner fastener OC (in)">
                          <Num
                            className="w-[90px]"
                            value={s.tuffCustom!.cornerOc[t]}
                            onChange={(v) => {
                              const cornerOc = [...s.tuffCustom!.cornerOc] as [number, number];
                              cornerOc[t] = v;
                              upd({ tuffCustom: { ...s.tuffCustom!, cornerOc } });
                            }}
                          />
                        </Field>
                      </div>
                    ))}
                    <div className="flex flex-wrap items-end gap-3">
                      <Field label="Field roll width (in)">
                        <Pick
                          className="w-[100px]"
                          value={
                            s.tuffCustom.fieldLapIn !== undefined
                              ? String(s.tuffCustom.fieldLapIn)
                              : "—"
                          }
                          options={["—", ...tuffRollWidths.map(String)]}
                          onChange={(v) => {
                            const nx = { ...s.tuffCustom! };
                            if (v === "—") delete nx.fieldLapIn;
                            else nx.fieldLapIn = Number(v);
                            upd({ tuffCustom: nx });
                          }}
                        />
                      </Field>
                      <Field label="Field fastener OC (in)">
                        <Num
                          className="w-[90px]"
                          value={s.tuffCustom.fieldOc ?? s.fastenerOc}
                          onChange={(v) => upd({ tuffCustom: { ...s.tuffCustom!, fieldOc: v } })}
                        />
                      </Field>
                    </div>
                    <p className="text-muted-foreground">
                      Row widths are fixed at 30&quot; outer / 60&quot; inner as in the legacy form.
                      Each tier bills its rows along the perimeter at its own tab and spacing rates;
                      the field bills what is left of the membrane.
                    </p>
                  </div>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-end gap-3">
              {!isTuffMech && (
                <>
                  <Field label="Perim lap (in)">
                    <Pick
                      className="w-[100px]"
                      value={
                        s.perimLap !== undefined && s.perimLap !== -1 ? String(s.perimLap) : "—"
                      }
                      options={["—", ...(tabOptions ?? []).map(String)]}
                      onChange={(v) => upd({ perimLap: v === "—" ? -1 : Number(v) })}
                    />
                  </Field>
                  <Field label="Corner lap (in)">
                    <Pick
                      className="w-[100px]"
                      value={
                        s.cornerLap !== undefined && s.cornerLap !== -1 ? String(s.cornerLap) : "—"
                      }
                      options={["—", ...(tabOptions ?? []).map(String)]}
                      onChange={(v) => upd({ cornerLap: v === "—" ? -1 : Number(v) })}
                    />
                  </Field>
                </>
              )}
              {!s.edges?.length && (
                <>
                  <Field label="Perim len (ft, manual)">
                    <Num
                      className="w-[100px]"
                      value={s.perimLengthFt}
                      onChange={(v) => upd({ perimLengthFt: v })}
                    />
                  </Field>
                  <Field label="Corner len (ft, manual)">
                    <Num
                      className="w-[100px]"
                      value={s.cornerLengthFt}
                      onChange={(v) => upd({ cornerLengthFt: v })}
                    />
                  </Field>
                </>
              )}
            </div>
            <p className="text-muted-foreground">
              Zone laps price the perimeter / corner membrane share at that tab tier on non-roll
              sheets (legacy default “—” leaves the share unpriced).
            </p>
            <div className="rounded-md border p-2">
              <p className="mb-1 font-medium">Perimeter width calculator</p>
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Building height (ft)">
                  <Num
                    className="w-[100px]"
                    value={calc.height}
                    onChange={(v) => setCalc((c) => ({ ...c, height: v }))}
                  />
                </Field>
                <Field label="Lesser roof dimension (ft)">
                  <Num
                    className="w-[100px]"
                    value={calc.lesser}
                    onChange={(v) => setCalc((c) => ({ ...c, lesser: v }))}
                  />
                </Field>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    upd({
                      enhancementWidthFt: perimeterEnhancementCalculator(calc.height, calc.lesser),
                    })
                  }
                >
                  Calculate → {perimeterEnhancementCalculator(calc.height, calc.lesser)}′
                </Button>
              </div>
              <p className="mt-1 text-muted-foreground">
                Lesser of 40% of the building height and 10% of the lesser roof dimension, rounded
                up, never below 5 ft.
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Labor link: per-section AdjustLabor — legacy frmLaborPopUp (docs §8.7): 100 % = the
          section's base hours; the user edits either the percent or the target hours and the
          stored value is Round(pct) − 100. */}
      <Dialog open={showLabor} onOpenChange={setShowLabor}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Roof Section Labor — {s.name}</DialogTitle>
            <DialogDescription>
              Base install labor is {n2(baseHours)} h = 100%. Enter a percent or the hours you want;
              the bid-level adjust ({100 + p.bidAdjustLaborPct}%) applies unless a section override
              is set.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-end gap-3 text-xs">
            <Field label="Percent (%)">
              <Input
                type="number"
                className="h-8 w-[110px]"
                step="1"
                min={0}
                value={100 + adjust}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  upd({
                    adjustLaborPct: Number.isFinite(v) ? Math.max(0, Math.round(v)) - 100 : 0,
                  });
                }}
              />
            </Field>
            <Field label="Hours">
              <Input
                type="number"
                className="h-8 w-[110px]"
                step="0.01"
                min={0}
                disabled={baseHours <= 0}
                value={n2(hours)}
                onChange={(e) => {
                  const h = Number(e.target.value);
                  if (!Number.isFinite(h) || baseHours <= 0) return;
                  // hours = base × pct / 100 ⇒ pct = hours / base × 100 (rounded like the popup).
                  upd({
                    adjustLaborPct:
                      Math.max(0, Math.round((Math.max(0, h) / baseHours) * 100)) - 100,
                  });
                }}
              />
            </Field>
            <Button
              size="sm"
              variant="outline"
              disabled={s.adjustLaborPct === undefined}
              onClick={() => {
                const nx = { ...s };
                delete nx.adjustLaborPct;
                onChange(sections.map((x, j) => (j === i ? nx : x)));
              }}
            >
              Use bid default
            </Button>
            <p className="w-full text-muted-foreground">
              Hours = base × percent / 100. Current: {n2(hours)} h = {usd(hours * p.crewRate)}.
            </p>
          </div>
        </DialogContent>
      </Dialog>

      {/* Legacy Roof Sections Summary grid (FrmRoofSectionsSummary.LoadSummary) */}
      <Dialog open={showSummary} onOpenChange={setShowSummary}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Roof Sections Summary</DialogTitle>
            <DialogDescription>Every section on this bid (legacy summary grid).</DialogDescription>
          </DialogHeader>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {[
                    "Section",
                    "Length",
                    "Width",
                    "System",
                    "Attachment",
                    "Deck Type",
                    "Color",
                    "Tab/RG Width",
                    "Terminations",
                    "Wood Blocking",
                    "Perim",
                    "ARPs",
                    "Labor (h)",
                    "Corner Area",
                    "Perim Area",
                    "Field Area",
                    "Total Area",
                  ].map((h) => (
                    <TableHead key={h} className="whitespace-nowrap text-xs">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sections.map((s2, i2) => {
                  const sys2 = resolveSectionSystem(p.bidDefaults, s2);
                  const e2 = s2.edges?.length ? s2.edges : defaultEdges(s2.length, s2.width);
                  const z2 = resolveSectionZones({ ...s2, edges: e2 });
                  const a2 = s2.length * s2.width;
                  const perimA = z2.perimLengthFt * s2.enhancementWidthFt;
                  const cornerA = z2.cornerLengthFt * s2.enhancementWidthFt;
                  const cell = (f: (e: EdgeInput) => string | null) =>
                    e2
                      .map((e) => {
                        const v = f(e);
                        return v ? `${e.side}:${v}` : null;
                      })
                      .filter(Boolean)
                      .join(" ");
                  return (
                    <TableRow key={s2.id} className="text-xs">
                      <TableCell className="whitespace-nowrap font-medium">{s2.name}</TableCell>
                      <TableCell className="text-right">{n2(s2.length)}</TableCell>
                      <TableCell className="text-right">{n2(s2.width)}</TableCell>
                      <TableCell className="whitespace-nowrap">{sys2.roofSystem}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {ATTACHMENT_LABEL[sys2.attachment]}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{s2.deckType}</TableCell>
                      <TableCell>{s2.color}</TableCell>
                      <TableCell className="text-right">{s2.fieldLap}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {cell((e) =>
                          e.termination && e.termination !== "No Termination"
                            ? `${e.termination} ${n2(edgeTermLength(e))}`
                            : null,
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {cell((e) => (e.blockingFt > 0 ? n2(e.blockingFt) : null))}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {cell((e) => (e.isPerimeter ? n2(edgePerimLength(e)) : null))}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {cell((e) =>
                          e.arpSizeIn > 0 ? `${e.arpSizeIn}" ${n2(edgeArpLength(e))}` : null,
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {n2(p.totals?.sectionHours[i2] ?? 0)}
                      </TableCell>
                      <TableCell className="text-right">{n0(cornerA)}</TableCell>
                      <TableCell className="text-right">{n0(perimA)}</TableCell>
                      <TableCell className="text-right">
                        {n0(Math.max(0, a2 - perimA - cornerA))}
                      </TableCell>
                      <TableCell className="text-right">{n0(a2)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
