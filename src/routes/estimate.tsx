import { Link, createFileRoute, useBlocker, useNavigate } from "@tanstack/react-router";
import { adhesivePriceGapText, adhesivePriceGaps } from "@/lib/adhesive-price-gaps";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Plus,
  Trash2,
  AlertTriangle,
  Save,
  Bell,
  BellRing,
  Download,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Link2,
  Lock,
  FileText,
} from "lucide-react";

import {
  getEngineAdminData,
  getAccessoryCatalog,
  getAccessoryLaborLookup,
  getNonDlCatalog,
  getMetalsCatalog,
  getFastenerLookup,
} from "@/lib/engine.functions";
import {
  getBid,
  listBidFolders,
  restoreBid,
  saveBid,
  setBidDueDate as setBidDueDateFn,
  setBidStatus as setBidStatusFn,
  getWarrantyData,
  getMarkupPresets,
} from "@/lib/bids.functions";
import {
  type BidHeader,
  bidHeaderOfRow,
  bidHeaderPatch,
  keptElsewhere,
  savedToastText,
} from "@/lib/bid-header-patch";
import { FOLDER_MAX, normalizeFolder, suggestFolder, UNFILED } from "@/lib/bids-folders";
import { bidFigures } from "@/lib/bid-figures";
import { getOpportunity, linkBid } from "@/lib/opportunities.functions";
import { sayOpportunityKept } from "@/lib/opportunity-move-toast";
import { UNTITLED_BID } from "@/lib/bid-name";
import { getSourceInspection, linkBidToInspection } from "@/lib/service-inspection.functions";
import { WorkChainLine } from "@/components/work-chain-line";
import { AuditHistory } from "@/components/audit-history";
import { BidCustomerContact } from "@/components/bid-customer-contact";
import { withLightTheme } from "@/lib/theme";
import {
  type BidInput,
  type BidSectionInput,
  type AccessoryLine,
  type NonDlLine,
  type ParapetInput,
  type CurbInput,
  type MetalLine,
  sectionLayers,
  effectiveLayerAttachment,
  resolveSectionSystem,
  fluteFillerPieces,
  TAB_OPTIONS_BY_SYSTEM,
  MAX_UNDERLAYMENT_LAYERS,
  type UnderlaymentLayer,
} from "@/lib/engine/bid-builder";
import { isDuroBondTpo } from "@/lib/engine/duro-bond-tpo";
import { computeEstimate, computeSectionInstallHours } from "@/lib/engine/estimate";
import { snapBidSheets, type SheetBidState } from "@/lib/bid-sheets";
import {
  offeredDesignTables,
  snapBidChain,
  snapNewSection,
  type ChainBidState,
} from "@/lib/section-chain";
import { nextLayerFromForm } from "@/lib/underlayment-layer";
import { membraneColors, snapMembraneColor } from "@/lib/membrane-colors";
import { warrantiesForSystem } from "@/lib/warranty-systems";
import { canonicalEstimator } from "@/lib/bids-list";
import {
  combinedHeader,
  combineSavedBids,
  combineWarningLines,
  type CombineInfo,
} from "@/lib/combine-bids";
import { getTakeoff, saveTakeoff, takeoffDoc } from "@/lib/takeoff.functions";
import { takeoffQuantities } from "@/lib/takeoff/model";
import { catalogSearchItems } from "@/lib/takeoff/material";
import { lockedToast } from "@/lib/takeoff/lock";
import {
  LINK_ATTEMPTS,
  linkFailedToast,
  linkRetryDelayMs,
  takeoffApplyReady,
} from "@/lib/takeoff/update-bid-ready";
import {
  applyTakeoffToBid,
  bidAccountFromTakeoff,
  bidSeedFromTakeoff,
} from "@/lib/takeoff/create-bid";
import { newBidFromSeed, parapetFromDefaults } from "@/lib/takeoff/seed-to-bid";
import {
  applyParapetDefaultsToWalls,
  applySectionDefaultsToSections,
  offeredMils,
  snapBidMils,
  snapParapetDefaults,
  snapParapetMils,
  type MilBidState,
} from "@/lib/bid-mils";
import { readPlanSwiftHandoff } from "@/lib/planswift/handoff";
import { parseEstimateSearch, type EstimateSearch } from "@/lib/estimate-search";
import { savedFromPlanSwiftSeed } from "@/lib/planswift/to-seed";
import { emptyPerDiemChart, normalizePerDiemChart } from "@/lib/per-diem-chart";
import { runEstimateWithChartPerDiem } from "@/lib/per-diem-from-chart";
import {
  acknowledgeAll,
  bidSanityWarnings,
  sanityFactsFromSaved,
  savedWithAcknowledged,
  unacknowledged,
  type SanityWarning,
} from "@/lib/bid-sanity";
import { BidNoticeList } from "@/components/bid-notice-list";
import { readDismissedNotices, restoreNotices, splitNotices } from "@/lib/bid-dismissed-notices";
import {
  BID_DRAFT_DELAY_MS,
  BID_DRAFT_VERSION,
  DRAFT_DISCARD,
  DRAFT_DISCARDED,
  DRAFT_RESTORE,
  DRAFT_RESTORED,
  DRAFT_TAKEN,
  claimNewSlot,
  draftKey,
  draftListWords,
  draftOffer,
  draftQueue,
  draftWords,
  mayWriteDraft,
  newDraftKey,
  readDraft,
  takeOverDraft,
  waitingNewDrafts,
  worthKeeping,
  type BidDraft,
  type BidDraftStore,
  type DraftGate,
  type DraftOffer,
  type DraftPresence,
} from "@/lib/bid-draft";
import { openDraftPresence, tabSlotStore } from "@/lib/bid-draft-presence";
import { openBidDraftStore } from "@/lib/bid-draft-store";
import { bidChangedSince, LOCK_BACK_UNSAVED, lockReturnAction } from "@/lib/bid-lock-return";
import { PerDiemChartEditor, PerDiemChartView } from "@/components/per-diem-chart";
import { LaborAdjustDialog } from "@/components/labor-adjust-dialog";
import { useMarkOthersUnused } from "@/components/bid-siblings-offer";
import { DELETED_BID_BANNER } from "@/lib/opportunity-bid-gone";
import { isBidDeletedMessage } from "@/lib/bid-stale-save";
import { LostReasonDialog } from "@/components/lost-reason-dialog";
import { tearOffLaborForSection } from "@/lib/engine/quantities";
import { buildOrderList, describeOrderQty, orderListTotal, type OrderLine } from "@/lib/order-list";
import {
  EXCEL_LOAD_FAILED,
  ORDER_COLUMNS,
  orderListHtml,
  orderListRows,
  orderMoney,
  toBuyCount,
} from "@/lib/order-list-export";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { addMovement, listMovements, listStock } from "@/lib/inventory.functions";
import { listPriceTargets } from "@/lib/admin-item-numbers.functions";
import {
  adhesiveOptionsForSystem,
  deriveAdhesiveSubstrate,
  normalizeAdminSnapshot,
} from "@/lib/engine/adapters";
import { buildReviewLedger } from "@/lib/engine/review-ledger";
import { EstimateReviewLedger } from "@/components/estimate-review-ledger";
import type { MarkupMode } from "@/lib/engine/money";
import { defaultEdges, resolveSectionZones, TERMINATION_OPTIONS } from "@/lib/engine/edges";
import { underlaymentLayerFasteners } from "@/lib/engine/underlayment-fasteners";
import { SectionsScreen } from "@/components/sections-screen";
import { AccessoriesScreens } from "@/components/accessories-screens";
import { CatalogPicker } from "@/components/catalog-picker";
import {
  activeFamily,
  adminForBid,
  composeAccessoryLines,
  computeFamilyResults,
  duroLastRefForBid,
  emptyOtherAccessories,
  EXTRA_FAMILIES,
  FAMILIES_MISSING_MESSAGE,
  FAMILY_LABEL,
  familyCaulkLine,
  familyReviewLines,
  inactiveFamilyNote,
  linesTotals,
  normalizeOtherAccessories,
  type AccessoryFamily,
  type AdminSnapshot,
  type OtherAccessoryLines,
} from "@/lib/accessory-families";
import { AccessorySummaryCard } from "@/components/accessory-summary-card";
import { MetalsScreens } from "@/components/metals-screens";
import { CurbsScreen } from "@/components/curbs-screen";
import { ParapetsScreen } from "@/components/parapets-screen";
import {
  applyLaborTemplate,
  laborTemplateDeltas,
  seedCurbAdjust,
  seedParapetAdjust,
  seedSectionAdjust,
} from "@/lib/engine/labor-template";
import { NonDlScreens } from "@/components/nondl-screens";
import { emptyNonDlState, normalizeNonDlState, type NonDlState } from "@/lib/engine/nondl";
import {
  emptyAccessoriesState,
  normalizeAccessoriesState,
  TERMINATION_ID_BY_LABEL,
  type AccessoriesState,
} from "@/lib/engine/accessories";
import { emptyMetalsState, normalizeMetalsState, type MetalsState } from "@/lib/engine/metals";
import {
  buildEstimateInputsWithMetalsPrices,
  markMetalsAfterUpdate,
  metalsMaterialLabel,
  metalsQtyNotices,
  metalsTypedCount,
  metalsZeroNotices,
  readMetalsTypedPrices,
  type MetalsTypedPrice,
} from "@/lib/metals-price-override";
import {
  BUILDING_TYPES,
  MAX_WIND_OPTIONS,
  buildBidInput,
  effectiveHighWind,
  emptyCustomer,
  markupTypeToMode,
  resolveBidComputeData,
  type CustomerInfo,
  type SavedBidState,
  type WarrantyData,
  type TakeoffInfo,
} from "@/lib/proposal-bid";
import { LEGACY_ROOF_SYSTEM_IDS, universalFastenerSpacing } from "@/lib/engine/fastener-spacing";
import { DESIGN_TABLE_OPTIONS } from "@/lib/engine/fastener-spacing";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { EngineAdminData } from "@/lib/engine/adapters";
import { adhesiveNamesForGroup } from "@/lib/accessory-adhesives";
import { attachedWithLabel, attachedWithOptions } from "@/lib/engine/adapters";
import {
  asBidStatus,
  BID_NO_DUE_HINT,
  BID_REMINDER_NOTE_MAX,
  BID_REMINDER_NOTE_PLACEHOLDER,
  BID_STATUSES,
  bidDueDateProblem,
  bidOfficeToday,
  bidRemindedLine,
  fromInspectionLine,
  fromOpportunityLine,
  STATUS_LABELS,
  type BidStatus,
  bidCustomerProblem,
} from "@/lib/bid-status";
import { useAuth } from "@/lib/auth-store";
import { useBidLock } from "@/lib/use-bid-lock";
import { LayerStack, TileGlyph } from "@/components/layer-stack";
import { UpdateBidDialog, type UpdateBidOptions } from "@/components/update-bid-dialog";
import { DocumentsPanel } from "@/components/documents/documents-panel";
import { CURRENT_FORMULAS_VERSION } from "@/lib/engine/version";
import { countNonDlOverrides, pinNonDlToRef } from "@/lib/engine/nondl";
import { listEstimatorNames } from "@/lib/auth.functions";
import { AccountPicker } from "@/components/crm/account-picker";
import { LinkedAccountChip } from "@/components/crm/linked-account-chip";
import { customerLabel } from "@/lib/takeoff/address-suggest";
import { SiteSelect } from "@/components/crm/site-select";
import { getAccount, saveAccount, type AccountHit } from "@/lib/crm.functions";
import {
  accountFromBid,
  applyProfileFill,
  blankFieldsOnly,
  profileDifferences,
  profileFill,
} from "@/lib/bid-account-link";
import { buildReviewRows, toCsv, type ReviewData } from "@/lib/review-export";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AutoTextarea } from "@/components/ui/auto-textarea";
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

/** /estimate search params: parsed in src/lib/estimate-search.ts (tested there). */
export type { EstimateSearch };

export const Route = createFileRoute("/estimate")({
  head: () => ({ meta: [{ title: "Estimator — JBK Portal" }] }),
  validateSearch: parseEstimateSearch,
  component: EstimatePage,
});

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
// No estimator value may go negative: the shared parser floors at 0. The legacy labor-adjust
// DELTAS (AdjustLabor % − 100) are the one field family where a negative is meaningful
// (−20 = 80% labor); numAdj floors those at −100 so hours can never invert.
const num = (v: string) => Math.max(0, (v.trim() === "" || v === "-" ? 0 : Number(v)) || 0);
const numAdj = (v: string) => Math.max(-100, (v.trim() === "" || v === "-" ? 0 : Number(v)) || 0);
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
/** Underlayment layer slots 0..4 (legacy's four "Add Layer" tabs plus the web's fifth, §22.40). */
const LAYER_SLOTS = Array.from({ length: MAX_UNDERLAYMENT_LAYERS }, (_, i) => i);
/** The stack visual draws the top layer first. */
const LAYER_SLOTS_TOP_DOWN = [...LAYER_SLOTS].reverse();
/** A picker's option list with the stored value kept visible even when it is no longer offered. */
/** JSON with object keys sorted at every level — equal data serialises equally whatever the key order. */
const stableJson = (v: unknown): string =>
  JSON.stringify(v, (_k, val) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(
          Object.keys(val as Record<string, unknown>)
            .sort()
            .map((k) => [k, (val as Record<string, unknown>)[k]]),
        )
      : val,
  );
const withCurrent = (options: string[], current: string): string[] =>
  current && !options.includes(current) ? [current, ...options] : options;
type UAttach = "mechanical" | "adhesive" | "none" | "durobond";
/** Underlayment "Attached With" labels (legacy frmUnderlayment.cbAttachedWith wording). */
const U_ATTACH_LABEL: Record<UAttach, string> = {
  mechanical: "Mechanically Fastened",
  adhesive: "Adhesive",
  none: "None",
  durobond: "Section Fastened w/ Durobond",
};
/**
 * Legacy frmUnderlayment.LoadAttachment (0xadd24, docs §10.4 / §22.28): a Duro-Bond section gets
 * ONLY "Section Fastened w/ Durobond" ("1+ Sections Use DuroBond" when several sections are
 * selected), pre-selected and disabled; every other system lists None / Mechanically Fastened /
 * the eligible adhesives.
 */
const uAttachOptions = (isDuroBond: boolean, multi = false): string[] =>
  isDuroBond
    ? [multi ? "1+ Sections Use DuroBond" : U_ATTACH_LABEL.durobond]
    : [U_ATTACH_LABEL.mechanical, U_ATTACH_LABEL.adhesive, U_ATTACH_LABEL.none];
const uAttachFromLabel = (label: string): UAttach =>
  (Object.keys(U_ATTACH_LABEL) as UAttach[]).find((k) => U_ATTACH_LABEL[k] === label) ??
  "mechanical";

let seq = 1;
const newSection = (defaults: Partial<BidSectionInput> = {}): BidSectionInput => ({
  id: `s${seq++}`,
  name: `Section ${seq - 1}`,
  // Blank dimensions: the estimator must key both (a 100×100 prefill was silently priced when
  // a section was forgotten).
  length: 0,
  width: 0,
  deckType: "Wood",
  thickness: 40,
  color: "White",
  // Legacy XML default section: sheetsizeid 4 ("1500 sf") with tab 60.
  fieldLap: 60,
  fastenerOc: 18,
  perimLengthFt: 0,
  cornerLengthFt: 0,
  enhancementWidthFt: 3,
  perimFastenerOc: 12,
  cornerFastenerOc: 6,
  underlaymentBoard: "",
  layers: [],
  sheetSizeLabel: "1500 sf",
  tearOff: false,
  tearOffType: "",
  toThicknessInches: 0,
  // Legacy XML section defaults: Pull Test 350 lbs, Design Table 60 psf.
  pullTest: 350,
  designTable: 60,
  // Legacy Edge Options: four sides (A/C = Length, B/D = Width), no corners, Quick Bid.
  // Complexity "Moderate" (index 2, as legacy; the Sep 22 "Medium" departure of docs §22.38 was
  // reversed by the owner on Oct 8, docs §22.56; only priced on systems with complexity factors).
  edges: defaultEdges(0, 0),
  perimCorners: [false, false, false, false],
  isQuickBid: true,
  complexity: 2,
  ...defaults,
});

let pseq = 1;
const newParapet = (defaults: Partial<ParapetInput> = {}): ParapetInput => ({
  id: `p${pseq++}`,
  name: `Parapet ${pseq - 1}`,
  // Legacy frmParapets.ResetFields defaults: Length 1, Pieces 1, Skirt 6", every other dim 0.
  // Height band is derived from Vertical (LookupParapetTimes) so it starts empty.
  lengthFt: 1,
  heightBand: "",
  deckType: "Wood",
  predrill: false,
  canted: false,
  // Legacy wall profile dims (in); girth = their sum.
  skirtInches: 6,
  cantInches: 0,
  verticalInches: 0,
  wallTopInches: 0,
  dropInches: 0,
  girthInches: 6,
  // Legacy Setup default "2. Wall Type" = 4 (Brick or Concrete, pre-drill) — docs §22.9.
  wallType: 4,
  // Legacy Pieces (membrane pieces wrapping the wall): AdjustedLength = length + 1 + pieces.
  pieces: 1,
  ...defaults,
});

let cseq = 1;
const newCurb = (defaults: Partial<CurbInput> = {}): CurbInput => ({
  id: `c${cseq++}`,
  name: `Curb ${cseq - 1}`,
  quantity: 1,
  // Legacy frmCurbs textbox defaults: A 1, B 1, C 12, Skirt (D) 6.
  widthIn: 1,
  lengthIn: 1,
  // One legacy style selection drives BOTH the wrap model and the labor type (docs §8.1):
  // default style 1 = Open.
  curbType: "Open",
  deckType: "Wood",
  styleId: 1,
  dimCIn: 12,
  dimDIn: 6,
  ...defaults,
});

const MARKUP_LABELS: Record<MarkupMode, string> = {
  0: "% of cost",
  1: "$ / man-day",
  2: "Gross profit %",
};

/** The legacy ribbon, modernized: one screen per step with Previous / Next. */
const STEPS = [
  { key: "setup", label: "Setup" },
  { key: "sections", label: "Sections" },
  { key: "underlayment", label: "Underlayment" },
  { key: "parapets", label: "Parapets" },
  { key: "curbs", label: "Curbs" },
  { key: "accessories", label: "Accessories" },
  { key: "metals", label: "Metals" },
  { key: "tearoff", label: "Tear-Off" },
  { key: "nondl", label: "Non-DL" },
  { key: "review", label: "Review" },
] as const;

function EstimatePage() {
  const getFn = useServerFn(getEngineAdminData);
  const getAccFn = useServerFn(getAccessoryCatalog);
  const getAccLaborFn = useServerFn(getAccessoryLaborLookup);
  const getNonDlFn = useServerFn(getNonDlCatalog);
  const getMetalsFn = useServerFn(getMetalsCatalog);
  const getFastenerLookupFn = useServerFn(getFastenerLookup);
  const getWarrantyFn = useServerFn(getWarrantyData);
  const getPresetsFn = useServerFn(getMarkupPresets);
  const getBidFn = useServerFn(getBid);
  const listEstimatorsFn = useServerFn(listEstimatorNames);
  const saveBidFn = useServerFn(saveBid);
  const statusSaveFn = useServerFn(setBidStatusFn);
  const dueDateSaveFn = useServerFn(setBidDueDateFn);
  // "Start a bid" from an opportunity (?opportunity=<id>): the first save links it back.
  const linkBidFn = useServerFn(linkBid);
  // "Create bid" from an inspection ticket (?inspection=<id>; owner, Nov 9): the first save links
  // the bid back to the ticket and records the inspection's outcome.
  const linkInspectionFn = useServerFn(linkBidToInspection);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const search = Route.useSearch();
  const {
    bid: bidParam,
    combine: combineParam,
    takeoff: takeoffParam,
    planswift: planswiftParam,
  } = search;
  // Gate every authed fetch on a live session: without one the server fns 401 (e.g. a mobile
  // browser whose token expired while backgrounded); AuthGate redirects to /login.
  const { session, profile, can } = useAuth();
  const authed = !!session;

  // Estimator roster (admin General → Estimators) for the Setup "Estimator's Name" dropdown.
  const { data: estimatorNames } = useQuery({
    queryKey: ["estimator-names"],
    queryFn: () => listEstimatorsFn(),
    enabled: authed,
  });
  // The folders in use, for the Setup › Bid Info "Folder" picker (owner, Oct 13).
  const listBidFoldersFn = useServerFn(listBidFolders);
  const { data: bidFolderNames } = useQuery({
    queryKey: ["bid-folders"],
    queryFn: () => listBidFoldersFn(),
    enabled: authed,
  });

  const { data: liveAdmin, isLoading } = useQuery({
    queryKey: ["engine-admin"],
    queryFn: () => getFn(),
    enabled: authed,
  });
  const { data: accCatalog } = useQuery({
    queryKey: ["accessory-catalog"],
    queryFn: () => getAccFn(),
    enabled: authed,
  });
  const { data: accLaborLookup } = useQuery({
    queryKey: ["accessory-labor-lookup"],
    queryFn: () => getAccLaborFn(),
    enabled: authed,
  });
  const { data: nonDlCatalog } = useQuery({
    queryKey: ["nondl-catalog"],
    queryFn: () => getNonDlFn(),
    enabled: authed,
  });
  const { data: metalsCatalog } = useQuery({
    queryKey: ["metals-catalog"],
    queryFn: () => getMetalsFn(),
    enabled: authed,
  });
  const { data: liveWarrantyData } = useQuery({
    queryKey: ["warranty-data"],
    queryFn: () => getWarrantyFn(),
    enabled: authed,
  });
  const { data: presets } = useQuery({
    queryKey: ["markup-presets"],
    queryFn: () => getPresetsFn(),
    enabled: authed,
  });
  const { data: fastenerLookup, isError: fastenerLookupFailed } = useQuery({
    queryKey: ["fastener-lookup"],
    queryFn: () => getFastenerLookupFn(),
    enabled: authed,
  });

  // Frozen pricing (legacy "Update Pricing & Labor"): a saved bid carries a snapshot of the admin
  // + warranty data, captured at first save. All compute/options below resolve through it — admin
  // changes never touch this bid until the estimator explicitly updates the snapshot.
  const [snapshot, setSnapshot] = useState<{
    admin: AdminSnapshot;
    warranty: WarrantyData | null;
    asOf: string;
  } | null>(null);
  const {
    admin,
    warranty: warrantyData,
    frozenAsOf,
  } = resolveBidComputeData(
    snapshot
      ? {
          adminSnapshot: snapshot.admin,
          ...(snapshot.warranty ? { warrantySnapshot: snapshot.warranty } : {}),
          pricingAsOf: snapshot.asOf,
        }
      : {},
    liveAdmin,
    liveWarrantyData,
  );

  // What the "Update Pricing & Labor" button compares the frozen snapshot against: the admin
  // data as last fetched (refreshed by the button itself so it disappears once applied).
  const [liveCheck, setLiveCheck] = useState<{
    admin: AdminSnapshot;
    warranty: WarrantyData | null;
  } | null>(null);

  // Legacy Home shows "Update Pricing & Labor" as a standing button; here it appears only while
  // the bid's frozen snapshot differs from the current admin pricing / labor / warranty data,
  // and goes away once applied (owner's request, §22.25).
  const pricingStale = useMemo(() => {
    if (!snapshot) return false;
    const liveA = liveCheck?.admin ?? liveAdmin;
    if (!liveA) return false;
    const liveW = liveCheck ? liveCheck.warranty : (liveWarrantyData ?? null);
    // Both sides through the same normaliser so an older snapshot's missing defaults don't
    // read as a pricing change, and a key-ORDER-insensitive serialisation: the saved snapshot
    // comes back from Postgres jsonb with its object keys re-sorted, so a plain
    // JSON.stringify compare flagged every reloaded bid as stale.
    return (
      stableJson(normalizeAdminSnapshot(snapshot.admin)) !==
        stableJson(normalizeAdminSnapshot(liveA)) ||
      stableJson(snapshot.warranty ?? null) !== stableJson(liveW ?? null)
    );
  }, [snapshot, liveCheck, liveAdmin, liveWarrantyData]);

  const [roofSystem, setRoofSystem] = useState("Duro-Last");
  const [attachment, setAttachment] = useState<"mechanical" | "adhered">("mechanical");
  const [membraneAdhesive, setMembraneAdhesive] = useState("Water Based Adhesive");
  // Duro-Bond TPO as the bid's Attached With (owner, Dec 4, 2026; engine/duro-bond-tpo.ts).
  const [duroBondTpo, setDuroBondTpo] = useState(false);
  /** Is a section (or, with {}, the bid) held by plates: Duro-Bond, or Duro-Bond TPO? */
  const sectionBond = (
    x: Pick<BidSectionInput, "roofSystem" | "attachment" | "duroBondTpo">,
  ): boolean =>
    resolveSectionSystem(
      { roofSystem, attachment, membraneAdhesiveName: membraneAdhesive, duroBondTpo },
      x,
    ).duroBond;
  // A bid starts with NO roof sections (the total starts at $0 — legacy "Existing Bids" opens
  // on Home with an empty section list); sections are added on the Sections step.
  const [sections, setSections] = useState<BidSectionInput[]>([]);
  // Sections whose fastener o.c. the estimator typed ("Custom spacing", by section id); every
  // other section's spacing follows the pull-test lookup (owner, Oct 26; lib/section-chain.ts).
  const [customSpacing, setCustomSpacing] = useState<Record<string, true>>({});
  const [accessories, setAccessories] = useState<AccessoryLine[]>([]);
  const [accessoriesCalc, setAccessoriesCalc] = useState<AccessoriesState>(() =>
    emptyAccessoriesState(),
  );
  // The Non-DL TPO and EPDM accessory groups (owner, Oct 26–27): the same calculated screens
  // with their own state and pricing ref, plus every group's Other accessories picks.
  const [accessoriesCalcTpo, setAccessoriesCalcTpo] = useState<AccessoriesState>(() =>
    emptyAccessoriesState(),
  );
  const [accessoriesCalcEpdm, setAccessoriesCalcEpdm] = useState<AccessoriesState>(() =>
    emptyAccessoriesState(),
  );
  const [otherAccessories, setOtherAccessories] = useState<OtherAccessoryLines>(() =>
    emptyOtherAccessories(),
  );
  // Each group folds under its label; the DL group starts minimized (owner: "minimized under a
  // label DL accessories").
  const [accGroupOpen, setAccGroupOpen] = useState<Record<AccessoryFamily, boolean>>({
    duroLast: false,
    nonDlTpo: false,
    epdm: false,
  });
  const [nonDlLines, setNonDlLines] = useState<NonDlLine[]>([]);
  const [metals, setMetals] = useState<MetalLine[]>([]);
  const [metalsCalc, setMetalsCalc] = useState<MetalsState>(() => emptyMetalsState());
  // Metals prices typed on this bid (owner, Nov 24; lib/metals-price-override.ts): kept on the
  // bid only, applied around the engine, never replaced by "Update pricing & labor".
  const [metalsTypedPrices, setMetalsTypedPrices] = useState<MetalsTypedPrice[]>([]);
  const [nonDlCalc, setNonDlCalc] = useState<NonDlState>(() => emptyNonDlState());
  const [parapets, setParapets] = useState<ParapetInput[]>([]);
  const [curbs, setCurbs] = useState<CurbInput[]>([]);
  const [customer, setCustomer] = useState<CustomerInfo>(emptyCustomer());
  const [markupMode, setMarkupMode] = useState<MarkupMode>(2);
  const [markup, setMarkup] = useState(35);
  const [laborRate, setLaborRate] = useState(50);
  // Legacy frmLaborTemplate txtHrsPerDay: hours per man-day is per estimate (admin default).
  const [hoursPerDay, setHoursPerDay] = useState<number | undefined>(undefined);
  const [extraShipping, setExtraShipping] = useState(0);
  // The legacy Review screen shows the ledger; the auxiliary knobs (warranty picker, labor
  // rate, templates…) sit behind this toggle instead of always-on forms.
  const [showPricingSettings, setShowPricingSettings] = useState(false);
  // A saved bid whose row has no usable data ({} / null): surface it loudly instead of quietly
  // showing a fresh default estimate under the saved name (the "smith elemetry" bug).
  const [loadedBidEmpty, setLoadedBidEmpty] = useState(false);
  // Per-tab edit lock (docs: bid_locks). Another tab — any user, or this account in a second
  // window — makes this view read-only; when the holder leaves, this tab takes over and
  // re-hydrates from the saved row so it never edits a stale copy.
  // Taken once the profile is known, so the holder is named (audit finding 4: taken on the
  // session alone, the first lock named the login's email).
  const lockHolderName = profile?.full_name?.trim() || session?.user.email || "Another user";
  // The bid this tab holds the edit lock on (the unsaved-draft question waits for it, so another
  // window's work in progress is never offered here; lib/bid-draft.ts).
  const [lockMineFor, setLockMineFor] = useState<string | null>(null);
  const bidLock = useBidLock({
    bidId: bidParam,
    enabled: authed && !!profile,
    holderName: lockHolderName,
    // The lock came back to this tab (lib/bid-lock-return.ts; owner, Nov 19). Unsaved changes
    // here are kept and said: until now the page was read again from the saved bid without a
    // word, and whatever was not saved went with it. With nothing unsaved the saved bid is read
    // again, and the page is replaced only when the bid really changed meanwhile.
    onAcquired: (firstTime) => {
      setLockMineFor(bidParam ?? null);
      const action = lockReturnAction(firstTime, dirtyRef.current);
      if (action === "nothing") return;
      if (action === "keep") {
        toast.warning(LOCK_BACK_UNSAVED, { duration: 30_000 });
        return;
      }
      void refetchBid().then((r) => {
        if (!r.data || !bidChangedSince(loadedUpdatedAt.current, r.data.updated_at)) return;
        hydratedFor.current = null;
        setLockBackStamp((n) => n + 1);
      });
    },
  });
  const readOnly = bidLock.readOnly;
  const ro = readOnly ? { inert: true } : {};
  const [commission, setCommission] = useState(3);
  const [taxExempt, setTaxExempt] = useState(false);
  const [prepayDiscount, setPrepayDiscount] = useState(false);
  const [stdSizeDiscount, setStdSizeDiscount] = useState(false);
  const [volumeDiscount, setVolumeDiscount] = useState(false);
  const [perDiem, setPerDiem] = useState(0);
  const [perDiemInMarkup, setPerDiemInMarkup] = useState(true);
  // The Setup per-diem chart's total joins the Per-Diem Charge (owner, Oct 7); default on.
  const [perDiemFromChart, setPerDiemFromChart] = useState(true);
  // Unusual numbers waved through on this bid (owner, Oct 7); the save asks about the rest.
  const [sanityAcknowledged, setSanityAcknowledged] = useState<string[]>([]);
  // The yellow notices dismissed on this bid, one at a time (owner, Nov 19;
  // lib/bid-dismissed-notices.ts). Kept on the bid and saved with its next Save.
  const [dismissedNotices, setDismissedNotices] = useState<string[]>([]);
  const [sanityPrompt, setSanityPrompt] = useState<{
    warnings: SanityWarning[];
    after?: (() => void) | undefined;
  } | null>(null);
  const [commissionInMarkup, setCommissionInMarkup] = useState(false);
  const [adjustLaborPct, setAdjustLaborPct] = useState(0);
  const [adjustSetupPct, setAdjustSetupPct] = useState(0);
  const [adjustInspectionPct, setAdjustInspectionPct] = useState(0);
  const [laborTemplateName, setLaborTemplateName] = useState("");
  // Legacy Estimate.FormulasVersion: new bids take the current version; a loaded bid keeps its
  // stamp until "Upgrade to Latest Formulas" (Update Bid Options).
  const [formulasVersion, setFormulasVersion] = useState<string>(CURRENT_FORMULAS_VERSION);
  const [updateOpen, setUpdateOpen] = useState(false);
  // Documents (owner, Oct 26): the CenterPoint-style document generator — proposals and letters
  // made from this bid. No automation: every document is a click, from the header's Documents
  // button, once the bid is saved (a document hangs off bids.id).
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const [warrantyName, setWarrantyName] = useState("");
  // Legacy Home > Defaults panel: material defaults for NEW roof sections.
  const [sectionDefaults, setSectionDefaults] = useState<
    NonNullable<SavedBidState["sectionDefaults"]>
  >({
    deckType: "Wood",
    thickness: 40,
    color: "White",
    sheetSizeLabel: "1500 sf",
    designTable: 60,
  });
  // Legacy Home "5. Parapets Material" / "2. Wall Type" / "4. Underlayment Attached With" defaults.
  const [parapetDefaults, setParapetDefaults] = useState<
    NonNullable<SavedBidState["parapetDefaults"]>
  >({ wallType: 4 });
  const [underlaymentAttachmentDefault, setUnderlaymentAttachmentDefault] = useState<
    "mechanical" | "adhesive" | "none" | "durobond"
  >("mechanical");
  // Legacy Home General Info: Building Type + Date Created (Estimate.StartDate, editable).
  const [buildingType, setBuildingType] = useState<string>("Commercial");
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  // Legacy per-estimate sales tax (null = the company settings; Tax Exempt zeroes it).
  const [salesTaxRate, setSalesTaxRate] = useState<number | null>(null);
  // Legacy frmULSqFtPopUp: per-bid underlayment $/sqft by board (0/absent = admin price).
  const [underlaymentPriceOverrides, setUnderlaymentPriceOverrides] = useState<
    Record<string, number>
  >({});
  const [taxMaterialOnly, setTaxMaterialOnly] = useState<boolean | null>(null);
  // Legacy Estimate.MaxWindExpected (the high-wind band picker on Home).
  const [maxWindExpected, setMaxWindExpected] = useState<number | undefined>(undefined);
  const [showLaborMarkup, setShowLaborMarkup] = useState(false);
  const [confirmApplySections, setConfirmApplySections] = useState(false);
  const [selSection, setSelSection] = useState(0);
  const [selParapet, setSelParapet] = useState(0);
  const [selCurb, setSelCurb] = useState(0);
  const [highWind, setHighWind] = useState(false);
  const [highWindTermYears, setHighWindTermYears] = useState(0);
  const [highWindBand, setHighWindBand] = useState("");

  const [presetName, setPresetName] = useState("");
  const applyPreset = (name: string) => {
    const p = presets?.find((x) => x.name === name);
    if (!p) return;
    setPresetName(name);
    setLaborRate(p.hourlyRate);
    setMarkup(p.markupAmount);
    const mode = markupTypeToMode(p.markupType);
    if (mode !== null) setMarkupMode(mode);
    setPerDiemInMarkup(p.includePerDiem);
    setCommissionInMarkup(p.includeCommission);
  };

  const [bidId, setBidId] = useState<string | undefined>(bidParam);
  const [bidName, setBidName] = useState("Untitled bid");
  // Set on a bid the Bid Combiner produced (legacy Description text); persisted until dismissed.
  const [combineInfo, setCombineInfo] = useState<CombineInfo | undefined>(undefined);
  // Set when this bid came from a Takeoff drawing; the notice lists what still needs placing.
  const [takeoffInfo, setTakeoffInfo] = useState<TakeoffInfo | undefined>(undefined);
  const [linkedTakeoffId, setLinkedTakeoffId] = useState<string | null>(null);
  // Where an imported bid came from (.bax or PlanSwift): kept through saves.
  const [importInfo, setImportInfo] = useState<SavedBidState["importInfo"]>(undefined);
  const [bidStatus, setBidStatus] = useState<BidStatus>("draft");
  // The day the bid was won (bids.won_on, on the row; owner, Oct 21: "a way to adjust the date
  // the bid was won to ensure the data appears correctly"): the Margin report counts the bid on
  // this day. Seeded from the row, or today's office day when the status is switched to Won
  // here; "" = none (only a won bid has one). Sent as wonOn; the server keeps the stored day
  // when none comes and clears it on any other status (bid-status.ts wonOnColumns).
  const [wonOnDay, setWonOnDay] = useState("");
  const [lostReason, setLostReason] = useState<string | null>(null);
  const [askLost, setAskLost] = useState(false);
  // When the bid must go out (bids.due_date, on the row — not in the data blob; owner, Oct 12):
  // required on the first save, changeable any time after, cleared only on a won / lost bid
  // (bid-status.ts bidDueDateProblem). "" = none.
  const [bidDueDate, setBidDueDate] = useState("");
  // The folder the bid is filed under (bids.folder, on the row; owner, Oct 13): a label the user
  // assigns on Setup › Bid Info — the customer's name is only suggested. "" = unfiled.
  const [bidFolder, setBidFolder] = useState("");
  // The estimator's own reminder (bids.reminder_on / reminder_note, on the row; owner, Oct 13:
  // "can we have users who set a bid set up a custom reminder on there as well on setup?"):
  // "" = none. The note rides with the date; clearing the date clears it. Sent on that day to
  // whoever started the bid, whatever its status (bids-notify.server.ts).
  const [bidReminderOn, setBidReminderOn] = useState("");
  const [bidReminderNote, setBidReminderNote] = useState("");
  // Set when a save was refused for want of a due date: the box is ringed until it is filled.
  const [dueDateMissing, setDueDateMissing] = useState(false);
  // Owner, Oct 26: a bid cannot be saved without a linked customer; set by handleSave, cleared
  // when one is picked (the Customer Name picker offers "Add … as a new customer").
  const [customerMissing, setCustomerMissing] = useState(false);
  // The reminder boxes sit behind the bell in the status strip (owner, Oct 26: the rail was
  // "very busy"); open on their own when the bid carries a reminder.
  const [reminderOpen, setReminderOpen] = useState(false);
  const dueDateRef = useRef<HTMLInputElement>(null);
  // Picking Lost asks why (the same dialog the Bids list uses); anything else clears the reason.
  // Unused (owner, Dec 1, 2026: "bid variations that werent necessarily lost but were selected")
  // is not a loss: it asks nothing and saves at once.
  const changeStatus = (v: string) => {
    const st = asBidStatus(v);
    if (st === "lost") {
      setAskLost(true);
      return;
    }
    // Switched to Won now: today is the won day until the user picks another (owner, Oct 21).
    const wonOn = st === "won" ? wonOnDay || bidOfficeToday() : "";
    if (st === "won" && !wonOnDay) setWonOnDay(wonOn);
    setBidStatus(st);
    setLostReason(null);
    void autoSaveStatus(st, null, wonOn);
  };
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(0);
  // Bid total panel starts minimized (just the grand total); the choice is remembered per browser.
  const [bidTotalOpen, setBidTotalOpen] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem("bidTotalOpen") === "1";
    } catch {
      return false;
    }
  });
  const toggleBidTotal = () =>
    setBidTotalOpen((o) => {
      try {
        localStorage.setItem("bidTotalOpen", o ? "0" : "1");
      } catch {
        /* storage unavailable — keep in-memory state only */
      }
      return !o;
    });

  // Underlayment step (legacy Underlayment/Insulation screen): section multi-select + the
  // pending layer being configured (board / attachment) before it's applied to the selection.
  const [uSel, setUSel] = useState<string[]>([]);
  const [uTab, setUTab] = useState(0); // 0..MAX_UNDERLAYMENT_LAYERS-1 → Layer 1..5
  const [uBoard, setUBoard] = useState("");
  // Selected insulation-type parent tile (legacy Select Insulation Type); null = follow uBoard.
  const [uGroup, setUGroup] = useState<number | null>(null);
  // Enhancement Options (legacy frmUnderlaymentAdv, docs §10.3): custom fastener densities
  // (per sq ft) + custom adhesive ribbon spacing; applied per section.
  const [uEnhOpen, setUEnhOpen] = useState(false);
  const [uEnhFasteners, setUEnhFasteners] = useState(false);
  const [uEnhField, setUEnhField] = useState(0.15625); // 5 per 4×8 board
  const [uEnhPerim, setUEnhPerim] = useState(0.15625);
  const [uEnhCorner, setUEnhCorner] = useState(0.15625);
  const [uEnhSpacing, setUEnhSpacing] = useState(0); // field ribbon spacing; 0 = default coverage
  const [uEnhSpacingPerim, setUEnhSpacingPerim] = useState(0); // perimeter/corner; 0 = same as field
  // Custom-quote flow (legacy NeedQuote entries — Flute Filler / Tapered/Other / ISO-Rigid
  // Quote, docs §10.5): the dialog mirrors the captured HandleFluteFiller form.
  const [uQuoteBoard, setUQuoteBoard] = useState<string | null>(null);
  const [qName, setQName] = useState("New Quote");
  const [qPieceMode, setQPieceMode] = useState(false);
  const [qLump, setQLump] = useState(0);
  const [qPieces, setQPieces] = useState(0);
  const [qCpp, setQCpp] = useState(0);
  const [qLabor, setQLabor] = useState(0);
  const [qLaborDays, setQLaborDays] = useState(false);
  // Legacy: the price link re-opens an existing quote PRE-FILLED (HandleGetQuote edit path →
  // frmULQuote.DoPopup "Edit Quote n"); frmQuoteDecision (§10.7) merges amounts; or start new.
  const [qMode, setQMode] = useState<"edit" | "merge" | "new">("edit");
  // frmFluteFillerCalc inputs (§10.7): piece length (ft), ridge-to-ridge (in), waste %.
  const [qFfLen, setQFfLen] = useState(8);
  const [qFfR2R, setQFfR2R] = useState(24);
  const [qFfPlus, setQFfPlus] = useState(0);
  // Adhered-layer quote containers over tapered surfaces (§10.7 QuoteAdhesiveUnits).
  const [uQAU, setUQAU] = useState(0);
  /** Fill the quote form from a saved quote (edit), or blank it (merge / new). */
  const fillQuoteForm = (q: UnderlaymentLayer["quote"] | undefined, name: string) => {
    setQName(name);
    setQPieceMode(!!q?.pieceMode);
    setQLump(q?.lumpSum ?? 0);
    setQPieces(q?.pieces ?? 0);
    setQCpp(q?.costPerPiece ?? 0);
    setQLabor(q?.laborAmount ?? 0);
    setQLaborDays(!!q?.laborInDays);
  };
  const openQuoteDialog = (board: string) => {
    // When the selection already carries this board's quote, open it pre-filled (legacy edit).
    const ex = existingQuoteFor(board);
    fillQuoteForm(ex, ex?.name ?? "New Quote");
    setQMode("edit");
    setUQuoteBoard(board);
  };
  /** The existing quote for this entry on the selected sections' current layer, if any. */
  const existingQuoteFor = (board: string) => {
    for (const s of sections) {
      if (!uSel.includes(s.id)) continue;
      const l = sectionLayers(s)[uTab];
      if (l?.quote && l.board === board) return l.quote;
    }
    return undefined;
  };
  /**
   * Legacy: selecting a layer (tab or the stack graphic) shows THAT layer's product — its price
   * per sq ft line, or its quote — so the picker follows the layer the user clicked.
   */
  const selectLayerTab = (n: number) => {
    setUTab(n);
    const first = sections.find((x) => uSel.includes(x.id)) ?? sections[0];
    const l = first ? sectionLayers(first)[n] : undefined;
    if (l?.board) {
      setUBoard(l.board);
      setUGroup(null);
    }
  };
  const [uAttach, setUAttach] = useState<"mechanical" | "adhesive" | "none" | "durobond">(
    "mechanical",
  );
  // Legacy frmUnderlayment.LoadAttachment (docs §22.28): a Duro-Bond selection forces "Section
  // Fastened w/ Durobond" whatever the picker last held — the hints and the applied layer follow it.
  const uAttachEffective: UAttach = (() => {
    const picked = sections.filter((x) => uSel.includes(x.id));
    // Duro-Bond TPO's boards are held by the plates too (Dec 4, 2026).
    const db = picked.length > 0 ? picked.some((x) => sectionBond(x)) : sectionBond({});
    return db ? "durobond" : uAttach;
  })();
  // Legacy Underlayment "Adjustable Labor for selected Roof Sections" link (AdjustUnderlaymentLabor).
  const [uLaborOpen, setULaborOpen] = useState(false);
  const [uLaborPct, setULaborPct] = useState(0);
  const [uAdh, setUAdh] = useState("");

  // Tear-Off step (legacy multi-select pattern): section selection + the pending options.
  const [toSel, setToSel] = useState<string[]>([]);
  const [toType, setToType] = useState("");
  const [toDepth, setToDepth] = useState(0);
  // Legacy frmTearoff.llbItemLabor: TO_Additional (whole percent) on the selected sections.
  const [toLaborOpen, setToLaborOpen] = useState(false);
  const [toLaborPct, setToLaborPct] = useState(0);

  // The building this bid was started from (or linked to): bids.building_id, a nullable spine
  // column. The estimator only stores the id; it never reads or edits the building.
  const [linkedBuildingId, setLinkedBuildingId] = useState<string | null>(null);

  // The customer profile this bid is linked to: bids.account_id / site_id (docs
  // service-module-design §11, "Linking a bid"). Picking a profile in Setup › Customer Name fills
  // the bid's client / job-site fields once; after that the bid's own fields are the source of
  // truth for the proposal. Nothing here reads or changes pricing.
  const [linkedAccountId, setLinkedAccountId] = useState<string | null>(null);
  useEffect(() => {
    if (linkedAccountId) setCustomerMissing(false);
  }, [linkedAccountId]);
  const [linkedSiteId, setLinkedSiteId] = useState<string | null>(null);
  // "Account · Site" from the pick, shown until the profile itself has loaded.
  const [linkedAccountLabel, setLinkedAccountLabel] = useState("");
  const getAccountFn = useServerFn(getAccount);
  const saveAccountFn = useServerFn(saveAccount);
  const linkedAccount = useQuery({
    // Same key as the Customers page, so both read one cached profile.
    queryKey: ["account", linkedAccountId],
    queryFn: () => getAccountFn({ data: { id: linkedAccountId! } }),
    enabled: authed && !!linkedAccountId,
    staleTime: 30_000,
  });
  const linkedDetail =
    linkedAccount.data && linkedAccount.data.account.id === linkedAccountId
      ? linkedAccount.data
      : null;
  const linkedSite =
    linkedDetail && linkedSiteId ? linkedDetail.sites.find((x) => x.id === linkedSiteId) : null;
  const linkedLabel = linkedDetail
    ? customerLabel(linkedDetail.account.name, linkedSite?.name, " · ")
    : linkedAccountLabel;
  // Cheap: nine trimmed string compares against the profile kept in the query cache.
  const profileDiffs = linkedDetail ? profileDifferences(customer, linkedDetail.account) : null;
  // Bumped by every pick / unlink / load, so a slow profile fetch never fills a stale pick.
  const pickSeq = useRef(0);
  // The link was changed in THIS editor session (a pick or an Unlink) and not saved yet. Only
  // then does a save send accountId / siteId; otherwise the columns are left as they are, so a
  // bid (un)linked on the Customers page is not undone by a save from a tab that still shows the
  // old link. Set by setLink(…, true) (pickAccount / unlinkAccount); cleared by setLink(…, false)
  // on load / new bid and by a successful save (handleSave).
  const linkDirty = useRef(false);
  // A loaded bid that arrived linked fills its blank fields once from the profile (the effect
  // after the unsaved-changes baseline); this holds that load's link and pickSeq until the fill
  // is done or superseded by a pick / unlink / another load.
  const loadFill = useRef<{
    seq: number;
    accountId: string;
    siteId: string | null;
    baselined: boolean;
  } | null>(null);
  const setLink = (
    accountId: string | null,
    siteId: string | null,
    label: string,
    changed: boolean,
  ) => {
    pickSeq.current++;
    loadFill.current = null;
    linkDirty.current = changed;
    setLinkedAccountId(accountId);
    setLinkedSiteId(accountId ? siteId : null);
    setLinkedAccountLabel(label);
    return pickSeq.current;
  };
  const unlinkAccount = () => void setLink(null, null, "", true);
  const pickAccount = async (hit: AccountHit | null) => {
    if (!hit) {
      unlinkAccount();
      return;
    }
    const seq = setLink(
      hit.account_id,
      hit.site_id,
      customerLabel(hit.account_name, hit.site_name, " · "),
      true,
    );
    try {
      const detail = await qc.fetchQuery({
        queryKey: ["account", hit.account_id],
        queryFn: () => getAccountFn({ data: { id: hit.account_id } }),
      });
      if (seq !== pickSeq.current) return; // picked again (or unlinked) meanwhile
      const site = hit.site_id ? (detail.sites.find((x) => x.id === hit.site_id) ?? null) : null;
      // The profile's fields replace the bid's (owner, Nov 3: the Client and Job Site tabs are
      // gone — the customer page holds that information, so a pick takes it as it is there).
      setCustomer((c) => applyProfileFill(c, profileFill(detail.account, site), true));
    } catch (e) {
      toast.error(
        `Linked, but the profile could not be read to fill the bid: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  };
  const [updatingProfile, setUpdatingProfile] = useState(false);
  const updateProfile = async () => {
    if (!linkedDetail) return;
    if (!customer.name.trim()) {
      toast.error("The customer name is blank; the profile needs a name.");
      return;
    }
    setUpdatingProfile(true);
    try {
      await saveAccountFn({ data: accountFromBid(customer, linkedDetail.account) });
      toast.success(`Profile updated: ${customer.name.trim()}`);
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      void qc.invalidateQueries({ queryKey: ["account-search"] });
      await qc.invalidateQueries({ queryKey: ["account", linkedDetail.account.id] });
    } catch (e) {
      toast.error(`Could not update the profile: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setUpdatingProfile(false);
    }
  };
  // The search lists customers only (owner, Oct 1); a customer with several sites picks the
  // bid's site here (one site comes with the pick). Optional, as before.
  const siteBox =
    linkedAccountId && linkedDetail && linkedDetail.sites.length > 0 ? (
      <SiteSelect
        accountId={linkedAccountId}
        value={linkedSiteId}
        className="h-8 text-xs"
        onChange={(s) =>
          void pickAccount({
            account_id: linkedDetail.account.id,
            account_name: linkedDetail.account.name,
            kind: linkedDetail.account.kind === "individual" ? "individual" : "company",
            site_id: s?.id ?? null,
            site_name: s?.name ?? null,
            site_address: "",
            site_count: linkedDetail.sites.length,
            contact_name: null,
            phone: null,
          })
        }
      />
    ) : null;
  const accountChip = linkedAccountId ? (
    <LinkedAccountChip
      accountId={linkedAccountId}
      label={linkedLabel}
      differences={profileDiffs}
      error={
        linkedAccount.error
          ? linkedAccount.error instanceof Error
            ? linkedAccount.error.message
            : String(linkedAccount.error)
          : null
      }
      canUpdate={can("customers") || can("service")}
      canOpen={can("customers")}
      updating={updatingProfile}
      deleted={!!linkedDetail?.account.deleted_at}
      onUnlink={unlinkAccount}
      onUpdateProfile={() => void updateProfile()}
    />
  ) : null;
  // Generic prefill of a NEW bid from URL values (see EstimateSearch), applied once.
  const prefillApplied = useRef(false);
  useEffect(() => {
    if (bidParam || prefillApplied.current) return;
    const p = search;
    const has =
      p.building ||
      p.pfName ||
      p.pfAddr ||
      p.pfCity ||
      p.pfOwner ||
      (p.pfW && p.pfL) ||
      p.pfAccount ||
      p.pfNotes;
    if (!has) return;
    prefillApplied.current = true;
    if (p.building) setLinkedBuildingId(p.building);
    if (p.pfName || p.pfAddr) setBidName(p.pfName || p.pfAddr || "Untitled bid");
    setCustomer((c) => ({
      ...c,
      name: p.pfOwner || p.pfName || c.name,
      ...(p.pfAddr ? { projectAddress: p.pfAddr } : {}),
      ...(p.pfAddr2 ? { projectAddress2: p.pfAddr2 } : {}),
      ...(p.pfCity ? { jobCity: p.pfCity } : {}),
      ...(p.pfState ? { jobState: p.pfState } : {}),
      ...(p.pfZip ? { jobZip: p.pfZip } : {}),
      ...(p.pfNotes ? { notes: p.pfNotes } : {}),
      ...(p.pfCity || p.pfState || p.pfZip
        ? {
            jobCityStZip: [p.pfCity, [p.pfState, p.pfZip].filter(Boolean).join(" ")]
              .filter((x) => x && x.trim())
              .join(", "),
          }
        : {}),
    }));
    // The customer profile (and site) to link, as a takeoff's customer is linked: blank client
    // fields are then filled from the profile (e.g. "Create bid" from an inspection ticket).
    if (p.pfAccount) linkFromTakeoff(p.pfAccount, p.pfOwner || p.pfName || "", p.pfSite ?? null);
    // One section with the given width × length — the engine prices it as any typed section.
    if (p.pfW && p.pfL) {
      setSections([newSection({ ...sectionDefaults, name: "Roof", width: p.pfW, length: p.pfL })]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, bidParam]);

  // Load a saved bid when arriving with ?bid=<id>, and hydrate the form once.
  const hydratedFor = useRef<string | null>(null);
  // Bumped when the lock came back and the saved bid had changed: the load effect below runs
  // again on the row already in hand.
  const [lockBackStamp, setLockBackStamp] = useState(0);
  const {
    data: loadedBid,
    error: loadBidError,
    isFetching: loadingBid,
    refetch: refetchBid,
  } = useQuery({
    queryKey: ["bid", bidParam],
    queryFn: () => getBidFn({ data: { id: bidParam! } }),
    enabled: authed && !!bidParam,
  });
  // A deleted bid opened here says so at once, with Restore (owner, Dec 2, 2026, of the audit's
  // dead ends: "8. go"). Before, it opened with no warning and was refused only at Save.
  const bidDeleted = !!loadedBid?.deleted_at && loadedBid.kind !== "trade";
  const restoreBidFn = useServerFn(restoreBid);
  const [restoringBid, setRestoringBid] = useState(false);
  const restoreDeletedBid = () => {
    if (!loadedBid || restoringBid) return;
    setRestoringBid(true);
    restoreBidFn({ data: { id: loadedBid.id } })
      .then(async () => {
        await refetchBid();
        void qc.invalidateQueries({ queryKey: ["bids"] });
        void qc.invalidateQueries({ queryKey: ["opportunities"] });
        void qc.invalidateQueries({ queryKey: ["opportunity"] });
        toast.success("Bid restored");
      })
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Could not restore"))
      .finally(() => setRestoringBid(false));
  };
  // A trade bid (Nov 16: painting, siding) is not this screen's. An old link to one, or an
  // address typed by hand, opens it on Trade Bids; nothing of it is loaded here.
  const loadedTradeId = loadedBid?.kind === "trade" ? loadedBid.id : null;
  useEffect(() => {
    if (loadedTradeId)
      void navigate({ to: "/trade-bids", search: { bid: loadedTradeId }, replace: true });
  }, [loadedTradeId, navigate]);
  // The opportunity this bid was started from (bids.opportunity_id; owner, Oct 12): "From
  // opportunity: <title>" under the Status select, linking back. Read under the opportunity's own
  // RLS (Estimate access reads them all).
  const getOppFn = useServerFn(getOpportunity);
  // The opportunity this tab linked on the first save (linkOpportunity), until the row says so.
  const [linkedOppId, setLinkedOppId] = useState<string | null>(null);
  // A bid marked Won: the project's other bids are offered as Unused (owner, Dec 2, 2026: "go
  // on 5 but show the bids that will be marked unused."). When the opportunity then follows
  // this bid, the "From opportunity" line shows it at once.
  const others = useMarkOthersUnused({
    onDone: (done) => {
      if (done.followed) setLinkedOppId(done.followed.id);
    },
  });
  const fromOpportunityId = loadedBid?.opportunity_id ?? linkedOppId;
  const fromOpportunity = useQuery({
    queryKey: ["opportunity", fromOpportunityId],
    queryFn: () => getOppFn({ data: { id: fromOpportunityId! } }),
    enabled: authed && !!fromOpportunityId,
  });
  // The inspection ticket this bid was started from (bids.from_job_id; owner, Nov 9): "From
  // inspection #6058 — Done, Nov 9" under the Status select, linking back to the ticket.
  const getInspectionFn = useServerFn(getSourceInspection);
  const [linkedInspectionId, setLinkedInspectionId] = useState<string | null>(null);
  const fromInspectionId = loadedBid?.from_job_id ?? linkedInspectionId;
  const fromInspection = useQuery({
    queryKey: ["service-source-inspection", fromInspectionId],
    queryFn: () => getInspectionFn({ data: { id: fromInspectionId! } }),
    enabled: authed && !!fromInspectionId,
  });
  // The saved bid could not be read (a timed-out or cancelled query while the database is
  // busy, an expired session…) or the id matches nothing this user may see. The form below is
  // the empty default estimate, NOT the bid — say so and offer a retry instead of showing a
  // blank "Untitled bid" that looks like the save was lost.
  const bidLoadFailed =
    !!bidParam &&
    !loadingBid &&
    hydratedFor.current !== bidParam &&
    (!!loadBidError || loadedBid === null);
  // Bumped when a saved bid finishes hydrating so the unsaved-changes baseline is captured
  // from the hydrated state (not the empty pre-load render).
  const [hydrationStamp, setHydrationStamp] = useState(0);
  // The bid whose saved content this render's state holds. A STATE on purpose (never the
  // `hydratedFor` ref): it turns to the bid's id in the same render that first carries the bid's
  // sections, so whatever waits on it never reads the page from before the load (takeoff audit,
  // Nov 10, finding 1).
  const [renderedBidId, setRenderedBidId] = useState<string | null>(null);
  // Bumped by every hydrate (a loaded bid, the Bid Combiner's result): the membrane-mil check
  // after the unsaved-changes baseline (see the effect below it).
  const [milCheckStamp, setMilCheckStamp] = useState(0);
  const milCheckDone = useRef(0);
  /**
   * Hydrate the form from a saved payload (a loaded bid, or the Bid Combiner's merged result).
   * `d.sections` must be an array. Also moves the new-section / parapet / curb id counters past
   * the ids already in use so an added item never collides with a loaded one.
   */
  const hydrateSaved = (
    d: Partial<SavedBidState> & { sections: BidSectionInput[] },
    meta: { createdAt?: string | undefined; updatedAt?: string | undefined },
  ) => {
    setRoofSystem(d.roofSystem ?? "Duro-Last");
    setAttachment(d.attachment ?? "mechanical");
    setMembraneAdhesive(d.membraneAdhesiveName ?? "Water Based Adhesive");
    setDuroBondTpo(d.duroBondTpo === true);
    setSections(d.sections.map((s) => ({ ...s, layers: sectionLayers(s) })));
    setCustomSpacing(d.customSpacing ?? {});
    setAccessories(Array.isArray(d.accessories) ? d.accessories : []);
    setAccessoriesCalc(normalizeAccessoriesState(d.accessoriesCalc));
    setAccessoriesCalcTpo(normalizeAccessoriesState(d.accessoriesCalcTpo));
    setAccessoriesCalcEpdm(normalizeAccessoriesState(d.accessoriesCalcEpdm));
    setOtherAccessories(normalizeOtherAccessories(d.otherAccessories));
    setNonDlLines(Array.isArray(d.nonDlLines) ? d.nonDlLines : []);
    setMetals(Array.isArray(d.metals) ? d.metals : []);
    setMetalsCalc(normalizeMetalsState(d.metalsCalc));
    setMetalsTypedPrices(readMetalsTypedPrices(d.metalsTypedPrices));
    setNonDlCalc(normalizeNonDlState(d.nonDlCalc));
    setParapets(Array.isArray(d.parapets) ? d.parapets : []);
    setCurbs(Array.isArray(d.curbs) ? d.curbs : []);
    setCustomer({ ...emptyCustomer(), ...(d.customer ?? {}) });
    setMarkupMode((d.markupMode ?? 2) as MarkupMode);
    setMarkup(d.markup ?? 35);
    setLaborRate(d.laborRate ?? 50);
    setHoursPerDay(d.hoursPerDay !== undefined && d.hoursPerDay > 0 ? d.hoursPerDay : undefined);
    setCommission(d.commission ?? 3);
    setTaxExempt(d.taxExempt ?? false);
    setPrepayDiscount(d.prepayDiscount ?? false);
    setStdSizeDiscount(d.stdSizeDiscount ?? false);
    setVolumeDiscount(d.volumeDiscount ?? false);
    setPerDiem(d.perDiem ?? 0);
    setPerDiemFromChart(d.perDiemFromChart ?? true);
    setSanityAcknowledged(Array.isArray(d.sanityAcknowledged) ? d.sanityAcknowledged : []);
    setDismissedNotices(readDismissedNotices(d.dismissedNotices));
    setExtraShipping(d.extraShipping ?? 0);
    setPerDiemInMarkup(d.perDiemInMarkup ?? true);
    setCommissionInMarkup(d.commissionInMarkup ?? false);
    setAdjustLaborPct(d.adjustLaborPct ?? 0);
    setAdjustSetupPct(d.adjustSetupPct ?? 0);
    setAdjustInspectionPct(d.adjustInspectionPct ?? 0);
    setLaborTemplateName(d.laborTemplateName ?? "");
    setFormulasVersion(d.formulasVersion ?? CURRENT_FORMULAS_VERSION);
    setWarrantyName(d.warrantyName ?? "");
    if (d.sectionDefaults) setSectionDefaults({ designTable: 60, ...d.sectionDefaults });
    setParapetDefaults(d.parapetDefaults ? { ...d.parapetDefaults } : { wallType: 4 });
    // Legacy frmUnderlayment.LoadAttachment lists the Duro-Bond options first on a Duro-Bond
    // bid, so "Section Fastened w/ Durobond" is the default there.
    const uDefault =
      d.underlaymentAttachmentDefault ??
      (d.roofSystem === "Duro-Bond" ||
      isDuroBondTpo(d.roofSystem ?? "", d.attachment ?? "mechanical", d.duroBondTpo)
        ? "durobond"
        : "mechanical");
    setUnderlaymentAttachmentDefault(uDefault);
    setUAttach(uDefault);
    setBuildingType(d.buildingType ?? "Commercial");
    setStartDate(d.startDate ?? (meta.createdAt ?? new Date().toISOString()).slice(0, 10));
    setSalesTaxRate(d.salesTaxRate ?? null);
    setUnderlaymentPriceOverrides(d.underlaymentPriceOverrides ?? {});
    setTaxMaterialOnly(d.taxMaterialOnly ?? null);
    setMaxWindExpected(d.maxWindExpected);
    setHighWind(d.highWind ?? false);
    setHighWindTermYears(d.highWindTermYears ?? 0);
    setHighWindBand(d.highWindBand ?? "");
    setMilCheckStamp((n) => n + 1);
    setSnapshot(
      d.adminSnapshot
        ? {
            admin: normalizeAdminSnapshot(d.adminSnapshot),
            warranty: d.warrantySnapshot ?? null,
            asOf: d.pricingAsOf ?? meta.updatedAt ?? new Date().toISOString(),
          }
        : null,
    );
    setCombineInfo(d.combineInfo);
    setTakeoffInfo(d.takeoffInfo);
    setLinkedTakeoffId(d.takeoffInfo?.takeoffId ?? null);
    setImportInfo(d.importInfo);
    const bump = (ids: string[], prefix: string, cur: number) =>
      Math.max(
        cur,
        ...ids.map((id) => {
          const m = new RegExp(`^${prefix}(\\d+)$`).exec(id);
          return m ? Number(m[1]) + 1 : 0;
        }),
      );
    seq = bump(
      d.sections.map((x) => x.id),
      "s",
      seq,
    );
    pseq = bump(
      (d.parapets ?? []).map((x) => x.id),
      "p",
      pseq,
    );
    cseq = bump(
      (d.curbs ?? []).map((x) => x.id),
      "c",
      cseq,
    );
  };
  useEffect(() => {
    if (!loadedBid || hydratedFor.current === loadedBid.id) return;
    // A trade bid (Nov 16) is never loaded into the roofing estimator: see the redirect below.
    if (loadedBid.kind === "trade") return;
    const d = loadedBid.data as unknown as Partial<SavedBidState> | null;
    setLoadedBidEmpty(!(d && Array.isArray(d.sections)));
    if (d && Array.isArray(d.sections)) {
      hydrateSaved(d as Partial<SavedBidState> & { sections: BidSectionInput[] }, {
        createdAt: (loadedBid as { created_at?: string }).created_at,
        updatedAt: loadedBid.updated_at,
      });
      setLinkedBuildingId(loadedBid.building_id ?? null);
    }
    // The row as this tab loaded it: a later save sends it so a stale copy never overwrites
    // another save (owner, Oct 6, Towneplace).
    loadedUpdatedAt.current = loadedBid.updated_at ?? null;
    // The profile link is on the row, not in `data`: read it even for an empty payload. As
    // loaded it is not a change (linkDirty off); its profile fills the bid's blanks once.
    const seq = setLink(loadedBid.account_id ?? null, loadedBid.site_id ?? null, "", false);
    if (loadedBid.account_id)
      loadFill.current = {
        seq,
        accountId: loadedBid.account_id,
        siteId: loadedBid.site_id ?? null,
        baselined: false,
      };
    setBidId(loadedBid.id);
    setBidName(loadedBid.name);
    setBidStatus(asBidStatus(loadedBid.status));
    setLostReason(loadedBid.lost_reason ?? null);
    setWonOnDay(loadedBid.won_on ?? "");
    setBidDueDate(loadedBid.due_date ?? "");
    setBidFolder(loadedBid.folder ?? "");
    setBidReminderOn(loadedBid.reminder_on ?? "");
    setBidReminderNote(loadedBid.reminder_note ?? "");
    setReminderOpen(!!loadedBid.reminder_on);
    loadedHeader.current = bidHeaderOfRow(loadedBid);
    setDueDateMissing(false);
    hydratedFor.current = loadedBid.id;
    setRenderedBidId(loadedBid.id);
    setHydrationStamp((n) => n + 1);
  }, [loadedBid, lockBackStamp]);

  // Bid Combiner (legacy BidAdvantage.BidCombiner, docs §22.41): ?combine=<id>,<id>,… loads the
  // source bids and merges them into THIS (new, unsaved) bid on top of the fresh defaults.
  const combineIds = useMemo(
    () =>
      (combineParam ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    [combineParam],
  );
  const { data: combineSources, error: combineError } = useQuery({
    queryKey: ["combine", combineParam],
    queryFn: () => Promise.all(combineIds.map((id) => getBidFn({ data: { id } }))),
    enabled: authed && !bidParam && combineIds.length >= 2,
  });
  const combinedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!combineSources || !combineParam || combinedFor.current === combineParam) return;
    combinedFor.current = combineParam;
    const sources = combineSources
      .filter((b): b is NonNullable<typeof b> => !!b)
      .map((b) => ({
        id: b.id,
        name: b.name,
        saved: (b.data ?? {}) as Partial<SavedBidState>,
        accountId: b.account_id,
        siteId: b.site_id,
        dueDate: b.due_date,
      }));
    if (sources.length < 2) {
      toast.error("Could not load two or more bids to combine.");
      return;
    }
    try {
      const { saved: merged } = combineSavedBids(sources, saved);
      hydrateSaved(merged, {});
      setBidId(undefined);
      // The customer the sources share, picked as a change of this session (so the first save
      // sends it), and the earliest of their due dates (owner, Nov 6, audit finding 5); sources
      // of different customers leave both for Setup to fill.
      const header = combinedHeader(sources);
      if (header.accountId) linkFromTakeoff(header.accountId, "", header.siteId);
      else setLink(null, null, "", false); // a new bid; link it from Setup › Customer Name
      // Named after the bids it came from, e.g. "Summit + Knox County Fiscal Court".
      setBidName(sources.map((b) => b.name.trim() || "Untitled").join(" + "));
      setBidStatus("draft");
      setLostReason(null);
      setBidDueDate(header.dueDate ?? "");
      setBidReminderOn("");
      setBidReminderNote("");
      // No hydration stamp on purpose: the combined bid stays "unsaved" until it is saved.
      toast.success(`Combined ${sources.length} bids — review the steps in the notice, then save.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not combine these bids.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- combine once per ?combine value
  }, [combineSources, combineParam]);
  useEffect(() => {
    if (combineError)
      toast.error(
        combineError instanceof Error ? combineError.message : "Could not load the bids.",
      );
  }, [combineError]);

  // Create bid from Takeoff (docs/planswift-research.md §4.6): ?takeoff=<id> loads the drawing,
  // measures it, and seeds THIS new bid — the material answers as the defaults, one section per
  // drawn area (the measured outline), parapets, curbs and sized pipe stacks. Whatever the
  // drawing cannot place by itself is listed in the notice with its numbers.
  const getTakeoffFn = useServerFn(getTakeoff);
  const saveTakeoffFn = useServerFn(saveTakeoff);
  // The factories a takeoff / PlanSwift seed builds its items with: a seeded wall also takes the
  // labor template's parapet adjust, like "Add parapet" (the bid's parapet material defaults are
  // applied by the seed step itself — `parapetFromDefaults`).
  const seedFactories = () => ({
    newSection,
    newParapet: (d: Partial<ParapetInput>) =>
      newParapet({ adjustLaborPct: seedParapetAdjust(templateDeltas), ...d }),
    newCurb,
  });
  const { data: takeoffRow, error: takeoffError } = useQuery({
    queryKey: ["takeoff-seed", takeoffParam],
    queryFn: () => getTakeoffFn({ data: { id: takeoffParam! } }),
    enabled: authed && !!takeoffParam,
  });
  const takeoffSeededFor = useRef<string | null>(null);
  // Set when a NEW bid was just seeded from a takeoff (read once by the load check).
  const freshFromTakeoff = useRef(false);
  // A takeoff (an "Edit a copy" copy) that updated THIS saved bid: saving the bid links it, which
  // locks it (src/lib/takeoff/lock.ts) — it built what is saved now.
  const takeoffToLock = useRef<{ takeoffId: string; bidId: string } | null>(null);
  // The takeoff remembers the bid it built (best effort; the bid already links back), which locks
  // it; the user is told once. A takeoff with no customer takes this bid's (server side).
  const lockTakeoff = (
    takeoffId: string,
    builtBidId: string,
    builtBidName: string,
    attempt = 1,
  ) => {
    takeoffToLock.current = null;
    void saveTakeoffFn({ data: { id: takeoffId, bid_id: builtBidId } })
      .then((t) => {
        toast.info(lockedToast(builtBidName));
        if (t.inherited_account_id)
          toast.info("The takeoff is now linked to this bid's customer too.");
        void qc.invalidateQueries({ queryKey: ["takeoffs"] });
        void qc.invalidateQueries({ queryKey: ["takeoff", takeoffId] });
        void qc.invalidateQueries({ queryKey: ["takeoff-lock", takeoffId] });
      })
      .catch((e: unknown) => {
        // Tried again by itself, then said out loud and kept for the next save of this bid
        // (takeoff audit, Nov 10, finding 6: it used to fail without a word).
        if (attempt < LINK_ATTEMPTS) {
          window.setTimeout(
            () => lockTakeoff(takeoffId, builtBidId, builtBidName, attempt + 1),
            linkRetryDelayMs(attempt),
          );
          return;
        }
        takeoffToLock.current = { takeoffId, bidId: builtBidId };
        toast.error(linkFailedToast(builtBidName, e instanceof Error ? e.message : String(e)), {
          duration: 20000,
        });
      });
  };
  // The takeoff's customer onto a bid that has none (owner, Sep 30): linked as a change of this
  // session (so the save sends it), and the bid's BLANK client fields filled from the profile.
  // (The PlanSwift import links a customer the same way, with the site picked in its dialog.)
  const linkFromTakeoff = (accountId: string, label: string, siteId: string | null = null) => {
    const seq = setLink(accountId, siteId, label, true);
    void qc
      .fetchQuery({
        queryKey: ["account", accountId],
        queryFn: () => getAccountFn({ data: { id: accountId } }),
      })
      .then((detail) => {
        if (seq !== pickSeq.current) return;
        const site = siteId ? (detail.sites.find((x) => x.id === siteId) ?? null) : null;
        const fill = profileFill(detail.account, site);
        setCustomer((c) => applyProfileFill(c, blankFieldsOnly(c, fill), false));
      })
      .catch(() => {});
  };
  useEffect(() => {
    if (!takeoffParam || takeoffRow === undefined) return;
    // With ?bid= too, the takeoff UPDATES that saved bid (owner, Sep 24): wait until the bid is
    // hydrated, then replace only what the drawing owns and keep everything else.
    const updating = !!bidParam;
    if (!takeoffApplyReady({ bidParam, renderedBidId })) return;
    const seedKey = `${bidParam ?? ""}|${takeoffParam}`;
    if (takeoffSeededFor.current === seedKey) return;
    takeoffSeededFor.current = seedKey;
    if (!takeoffRow) {
      toast.error("No takeoff with this id is visible to you.");
      return;
    }
    try {
      const doc = takeoffDoc(takeoffRow);
      const q = takeoffQuantities(doc.pages, doc.objects);
      // A linear's material (lib/takeoff/material.ts) is re-priced from the live price list —
      // the same catalogs the pickers above read; the takeoff's snapshot (with a notice) when a
      // catalog has not loaded or the item is gone.
      const catalogsLoaded = !!(
        liveAdmin &&
        accCatalog &&
        accLaborLookup &&
        metalsCatalog &&
        nonDlCatalog
      );
      const seed = bidSeedFromTakeoff(doc.setup, q, {
        takeoffName: takeoffRow.name,
        accountId: takeoffRow.account_id,
        catalog: catalogsLoaded
          ? catalogSearchItems({
              admin: liveAdmin,
              accessories: accCatalog,
              accessoryLabor: accLaborLookup,
              metals: metalsCatalog,
              nonDl: nonDlCatalog,
            })
          : null,
      });
      const takeoffCustomer = takeoffRow.account?.name ?? "";
      if (updating) {
        const r = applyTakeoffToBid(
          {
            sections,
            parapets,
            curbs,
            pipeStacks: accessoriesCalc.pipeStacks,
            drains: accessoriesCalc.drains,
            roofSystem,
            otherAccessories,
            metals,
            nonDlLines,
            notes: customer.notes,
            parapetDefaults,
            sectionDefaults,
          },
          seed,
          seedFactories(),
        );
        setSections(r.sections.map((x) => ({ ...x, layers: sectionLayers(x) })));
        setParapets(r.parapets);
        setCurbs(r.curbs);
        setAccessoriesCalc((prev) => ({ ...prev, pipeStacks: r.pipeStacks, drains: r.drains }));
        // The linears' material lines (Other Accessories by group, metals, Non-DL).
        setOtherAccessories(r.otherAccessories);
        setMetals(r.metals);
        setNonDlLines(r.nonDlLines);
        // The takeoff Setup's notes, carried once into the bid's notes.
        if (r.notes !== customer.notes) setCustomer((c) => ({ ...c, notes: r.notes }));
        setTakeoffInfo({
          takeoffId: takeoffRow.id,
          takeoffName: takeoffRow.name,
          createdAt: new Date().toISOString(),
          summary: `Updated from the takeoff on ${new Date().toLocaleString()}: ${
            r.changes.length ? r.changes.join(" ") : "nothing in the drawing changed."
          } ${seed.summary}`,
          unmapped: seed.unmapped,
        });
        setLinkedTakeoffId(takeoffRow.id);
        takeoffToLock.current =
          takeoffRow.bid_id || !bidParam ? null : { takeoffId: takeoffRow.id, bidId: bidParam };
        const inherit = bidAccountFromTakeoff(linkedAccountId, takeoffRow.account_id);
        if (inherit) linkFromTakeoff(inherit, takeoffCustomer);
        toast.success(
          `Quantities updated from the takeoff (${r.changes.length} change${r.changes.length === 1 ? "" : "s"}).${
            inherit
              ? ` Linked to the takeoff's customer${takeoffCustomer ? ` “${takeoffCustomer}”` : ""}.`
              : ""
          } Review the notice, then save.`,
        );
        // Drop ?takeoff= so a reload shows the saved bid as it is, not a second update.
        void navigate({ to: "/estimate", search: { bid: bidParam }, replace: true });
        return;
      }
      const info: TakeoffInfo = {
        takeoffId: takeoffRow.id,
        takeoffName: takeoffRow.name,
        createdAt: new Date().toISOString(),
        summary: seed.summary,
        unmapped: seed.unmapped,
      };
      const merged: SavedBidState = {
        ...newBidFromSeed({ ...saved, sectionDefaults }, seed, seedFactories()),
        takeoffInfo: info,
      };
      hydrateSaved(merged, {});
      // The sections are minutes old and nobody typed their spacing: the load check below sets
      // it from the fastener lookup without its "re-derived … (was 18")" notice.
      freshFromTakeoff.current = true;
      setBidId(undefined);
      // A bid made from a takeoff starts linked to the takeoff's customer, if it has one.
      if (seed.accountId) linkFromTakeoff(seed.accountId, takeoffCustomer);
      else setLink(null, null, "", false);
      setBidName(takeoffRow.name.trim() || "Untitled bid");
      setBidStatus("draft");
      setLostReason(null);
      setBidDueDate("");
      setBidReminderOn("");
      setBidReminderNote("");
      if (takeoffRow.building_id) setLinkedBuildingId(takeoffRow.building_id);
      // Unsaved on purpose, like a combined bid: nothing exists until the estimator saves.
      toast.success(
        `Bid started from the takeoff: ${q.sections.length} section${q.sections.length === 1 ? "" : "s"} measured. Read the notice for what still needs placing, then save.`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start a bid from this takeoff.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once per ?takeoff (and ?bid) value
  }, [takeoffRow, takeoffParam, bidParam, hydrationStamp, renderedBidId]);
  useEffect(() => {
    if (takeoffError)
      toast.error(
        takeoffError instanceof Error ? takeoffError.message : "Could not load the takeoff.",
      );
  }, [takeoffError]);

  // PlanSwift import (src/lib/planswift): ?planswift=<id> — the Bids page's import dialog left
  // the seed in this tab's storage. It starts a NEW bid exactly like ?takeoff= does (read through
  // a query so, like the takeoff row, it lands after the new-bid defaults have been applied).
  const { data: planswiftHandoff } = useQuery({
    queryKey: ["planswift-handoff", planswiftParam],
    queryFn: () => {
      let storage: Storage | null = null;
      try {
        storage = typeof window === "undefined" ? null : window.sessionStorage;
      } catch {
        // Blocked storage: read as "not in this tab" (the effect below says so).
      }
      return readPlanSwiftHandoff(storage, planswiftParam!);
    },
    enabled: !!planswiftParam && !bidParam,
    staleTime: Infinity,
  });
  const planswiftSeededFor = useRef<string | null>(null);
  const loadedUpdatedAt = useRef<string | null>(null);
  // The row's header as this tab loaded (or last saved) it: a save sends only what changed
  // here, so a filing change made elsewhere meanwhile is kept (lib/bid-header-patch.ts).
  const loadedHeader = useRef<BidHeader | null>(null);
  useEffect(() => {
    if (!planswiftParam || bidParam || planswiftHandoff === undefined) return;
    if (planswiftSeededFor.current === planswiftParam) return;
    planswiftSeededFor.current = planswiftParam;
    if (!planswiftHandoff) {
      toast.error(
        "This PlanSwift import is no longer in this browser tab — import the file again from the Bids page.",
      );
      return;
    }
    try {
      const { seed, account, bidName: name } = planswiftHandoff;
      // The catalog this new bid prices from, when it is loaded: a quantity the import put on a
      // Non-DL catalog row stays on it only while that row is still there; otherwise it becomes
      // a line with no price and a note (Dec 2, 2026; lib/planswift/nondl-catalog.ts).
      const merged = savedFromPlanSwiftSeed(
        { ...saved, sectionDefaults },
        seed,
        seedFactories(),
        liveAdmin?.nonDl,
      );
      hydrateSaved(merged, {});
      setBidId(undefined);
      if (account) linkFromTakeoff(account.id, account.label, account.siteId);
      else setLink(null, null, "", false);
      setBidName(name.trim() || "Untitled bid");
      setBidStatus("draft");
      setLostReason(null);
      setBidDueDate("");
      setBidReminderOn("");
      setBidReminderNote("");
      // Unsaved on purpose, like a bid from a takeoff: nothing exists until the estimator saves.
      toast.success(
        `Bid started from PlanSwift: ${seed.sections.length} section${seed.sections.length === 1 ? "" : "s"}. Read the notice for what still needs placing, then save.`,
      );
    } catch (e) {
      toast.error(
        `Could not start a bid from the PlanSwift import: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once per ?planswift value
  }, [planswiftHandoff, planswiftParam, bidParam]);

  // NEW bids start from the seeded admin default (legacy Labor & Markup Options "Default":
  // $45/hr, 35% gross profit) instead of hardcoded fallbacks; saved bids keep their own values.
  const appliedDefaultPreset = useRef(false);
  // New bids default "Estimator's Name" to the signed-in user (a loaded bid keeps its own).
  useEffect(() => {
    if (bidParam) return;
    const me = (profile?.full_name ?? "").trim() || (profile?.email ?? "").trim();
    if (!me) return;
    setCustomer((c) => (c.estimatorName ? c : { ...c, estimatorName: me }));
  }, [profile, bidParam]);

  // NEW bids start on the admin default labor template (legacy Estimate ctor seeds its adjusts
  // from oRefTemplates' default); saved bids keep whatever was written when they were built.
  const appliedDefaultTemplate = useRef(false);
  useEffect(() => {
    if (appliedDefaultTemplate.current || bidParam || !admin?.laborTemplates) return;
    appliedDefaultTemplate.current = true;
    const def = admin.laborTemplates.defaultName;
    if (def) applyTemplate(def);
    // applyTemplate closes over state; the ref guard makes this run once per new bid.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, bidParam]);

  useEffect(() => {
    if (appliedDefaultPreset.current || bidParam || !presets?.length) return;
    const def = presets.find((x) => x.isDefault) ?? presets[0];
    if (def) applyPreset(def.name);
    appliedDefaultPreset.current = true;
    // applyPreset is recreated each render; the ref guard makes this effectively run-once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presets, bidParam]);

  const parapetWallStats = useMemo(() => {
    let vert = 0;
    let total = 0;
    for (const p of parapets) {
      const hasDims =
        p.skirtInches !== undefined ||
        p.cantInches !== undefined ||
        p.verticalInches !== undefined ||
        p.wallTopInches !== undefined ||
        p.dropInches !== undefined;
      if (hasDims) {
        vert += (p.lengthFt * (p.verticalInches ?? 0)) / 12;
        total +=
          (p.lengthFt *
            ((p.verticalInches ?? 0) +
              (p.dropInches ?? 0) +
              (p.cantInches ?? 0) +
              (p.wallTopInches ?? 0))) /
          12;
      } else {
        total += (p.lengthFt * p.girthInches) / 12;
      }
    }
    return { vert, total };
  }, [parapets]);

  const systemOptions = useMemo(() => {
    if (!admin) return [];
    return [...new Set(Object.keys(admin.labor).map((k) => k.split("|")[0]!))];
  }, [admin]);

  /** Attachments the admin labor combos offer for a roof system (parapets may differ from the roof). */
  const attachmentsForSystem = (rs: string): Array<"mechanical" | "adhered"> => {
    const out: Array<"mechanical" | "adhered"> = [];
    for (const k of Object.keys(admin?.labor ?? {})) {
      const [sys, att] = k.split("|");
      if (sys !== rs) continue;
      if (att === "mechanical") out.push("mechanical");
      else if (att === "adhesive" || att === "adhered") out.push("adhered");
    }
    return out.length ? out : ["mechanical"];
  };
  const comboKey = `${roofSystem}|${attachment === "adhered" ? "adhesive" : "mechanical"}`;
  const laborTable = admin?.labor[comboKey];
  const colorOptions = useMemo(() => {
    if (!admin) return ["White"];
    const set = new Set<string>();
    for (const byTier of Object.values(admin.priceMatrix)) {
      for (const byColor of Object.values(byTier ?? {})) {
        for (const c of Object.keys(byColor)) set.add(c);
      }
    }
    return set.size ? [...set] : ["White"];
  }, [admin]);
  const sheetSizeOptions = laborTable ? Object.keys(laborTable.sheetSizeMultiByLabel) : ["1500 sf"];
  const boardOptions = Object.keys(admin?.underlaymentPrices ?? {});
  const adhesiveOptions = admin?.adhesiveTimes?.adhesives ?? [];
  // The bid system's warranties only (owner, Oct 22: the EPDM 25 / 30 year ones are EPDM's).
  const warrantyOptions = [
    "None",
    ...warrantiesForSystem(warrantyData?.warranties ?? [], roofSystem).map((w) => w.name),
  ];
  // The system's colours (owner, Oct 22: EPDM is Black or White, Black by default).
  const systemColors = membraneColors(roofSystem, colorOptions);
  const laborTemplateOptions = ["None", ...(admin?.laborTemplates?.names ?? [])];
  /** The estimate's hours per man-day: its own value, else the admin default. */
  const effectiveHoursPerDay =
    hoursPerDay !== undefined && hoursPerDay > 0 ? hoursPerDay : (admin?.settings.hoursPerDay ?? 9);
  // The selected template's percent adjustments (legacy Template fields). They are WRITTEN into
  // the items on selection (frmHome.updateTemplate) and seed new items (RoofSection / Parapet /
  // Curb ctors) — the engine never composes them at compute time (docs §20.3).
  const templateDeltas = useMemo(
    () => laborTemplateDeltas(admin, laborTemplateName),
    [admin, laborTemplateName],
  );
  /** Legacy frmHome.updateTemplate: select a template and write it into every item. */
  const applyTemplate = (name: string) => {
    setLaborTemplateName(name);
    const d = laborTemplateDeltas(admin, name);
    const w = applyLaborTemplate({ sections, parapets, curbs, accessoriesCalc }, d);
    setAdjustLaborPct(w.adjustLaborPct);
    setAdjustSetupPct(w.adjustSetupPct);
    setAdjustInspectionPct(w.adjustInspectionPct);
    setSections(w.sections);
    setParapets(w.parapets);
    setCurbs(w.curbs);
    setAccessoriesCalc(w.accessoriesCalc);
  };

  // ── Membrane mil guard (owner, Sep 30): a bid never carries a mil its roof system does not
  // offer — the engine prices a missing thickness at $0 with no warning (src/lib/bid-mils.ts).
  const milState = (over: Partial<MilBidState> = {}): MilBidState => ({
    roofSystem,
    attachment,
    membraneAdhesiveName: membraneAdhesive,
    sections,
    parapets,
    sectionDefaults,
    parapetDefaults,
    ...over,
  });
  /** Write `after`'s corrected mils (by section / wall id) over whatever the state holds now. */
  const applyMilFix = (before: MilBidState, after: MilBidState) => {
    if (after.sections !== before.sections) {
      const mil = new Map(after.sections.map((s) => [s.id, s.thickness]));
      setSections((prev) =>
        prev.map((s) => {
          const m = mil.get(s.id);
          return m !== undefined && m !== s.thickness ? { ...s, thickness: m } : s;
        }),
      );
    }
    if (after.parapets && after.parapets !== before.parapets) {
      const mil = new Map(after.parapets.map((p) => [p.id, p.thicknessMil]));
      setParapets((prev) =>
        prev.map((p) => {
          const m = mil.get(p.id);
          return m !== undefined && m !== p.thicknessMil ? { ...p, thicknessMil: m } : p;
        }),
      );
    }
    const sd = after.sectionDefaults;
    if (sd && sd !== before.sectionDefaults)
      setSectionDefaults((p) => ({ ...p, thickness: sd.thickness }));
    const pdMil = after.parapetDefaults?.thicknessMil;
    if (after.parapetDefaults !== before.parapetDefaults && pdMil !== undefined)
      setParapetDefaults((p) => ({ ...p, thicknessMil: pdMil }));
  };
  const warnMilChanges = (title: string, changes: string[]) =>
    toast.warning(title, {
      description: (
        <ul className="list-disc space-y-0.5 pl-4">
          {changes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      ),
      duration: 15000,
    });
  /** Setup "5. Parapets Material" system / attachment change: the default mil follows (c). */
  const setParapetDefaultsSnapped = (nx: NonNullable<SavedBidState["parapetDefaults"]>) => {
    if (!admin) {
      setParapetDefaults(nx);
      return;
    }
    const r = snapParapetDefaults(
      nx,
      { roofSystem, attachment, membraneAdhesiveName: membraneAdhesive },
      sectionDefaults.thickness,
      admin,
    );
    setParapetDefaults(r.parapetDefaults);
    if (r.change) toast.info(r.change);
  };
  /** Snap the mils after a bid-level material change (sections / walls that follow the bid). */
  const snapMilsFor = (over: Partial<MilBidState>) => {
    if (!admin) return;
    const before = milState(over);
    const r = snapBidMils(before, admin);
    if (!r.changes.length) return;
    applyMilFix(before, r.state);
    warnMilChanges("Membrane mil adjusted to the new roof system", r.changes);
  };

  // ── Sheet size / lap guard (owner, Oct 26): a section never carries a sheet size or lap its
  // system + attachment does not offer — legacy reloads those lists on the attachment picker and
  // reselects; the web used to keep a mechanical 2000 sf / 60" set-up on an adhered bid, where
  // the engine warned per section and billed the install labor at ×1 (src/lib/bid-sheets.ts).
  /** Write `after`'s corrected sheets and laps (by section id) over the state as it is now. */
  const applySheetFix = (before: SheetBidState, after: SheetBidState) => {
    if (after.sections !== before.sections) {
      const by = new Map(after.sections.map((s) => [s.id, s]));
      setSections((prev) =>
        prev.map((s) => {
          const n = by.get(s.id);
          return n && (n.sheetSizeLabel !== s.sheetSizeLabel || n.fieldLap !== s.fieldLap)
            ? { ...s, sheetSizeLabel: n.sheetSizeLabel, fieldLap: n.fieldLap }
            : s;
        }),
      );
    }
    const sd = after.sectionDefaults;
    if (sd && sd !== before.sectionDefaults)
      setSectionDefaults((p) => ({ ...p, sheetSizeLabel: sd.sheetSizeLabel }));
  };
  const snapSheetsFor = (over: Partial<MilBidState>) => {
    if (!admin) return;
    const before = milState(over);
    const r = snapBidSheets(before, admin, fastenerLookup);
    if (!r.changes.length) return;
    applySheetFix(before, r.state);
    warnMilChanges("Sheet size / lap adjusted to the new attachment", r.changes);
  };

  // ── The pull-test chain (owner, Oct 26: "when the pull test, design table, field roll width,
  // etc are updated they update each other"): every section's design table, lap and derived
  // fastener spacing, and the Setup default design table, follow the fastener lookup — Bid
  // Advantage's LoadLapSpacings rule for the whole bid at once (src/lib/section-chain.ts).
  const chainState = (over: Partial<ChainBidState> = {}): ChainBidState => ({
    ...milState(over),
    customSpacing,
    // Duro-Bond TPO reads plates per 4×8 (Dec 4, 2026): the chain must know the bid's choice.
    ...(duroBondTpo ? { duroBondTpo: true } : {}),
    ...over,
  });
  /** Write `after`'s design tables, laps and spacings (by section id) over the state as it is now. */
  const applyChainFix = (before: ChainBidState, after: ChainBidState) => {
    if (after.sections !== before.sections) {
      const by = new Map(after.sections.map((s) => [s.id, s]));
      setSections((prev) =>
        prev.map((s) => {
          const n = by.get(s.id);
          if (!n) return s;
          const patch: Partial<BidSectionInput> = {};
          if (n.designTable !== undefined && n.designTable !== s.designTable)
            patch.designTable = n.designTable;
          if (n.fieldLap !== s.fieldLap) patch.fieldLap = n.fieldLap;
          if (n.fastenerOc !== s.fastenerOc) patch.fastenerOc = n.fastenerOc;
          if (n.perimFastenerOc !== s.perimFastenerOc) patch.perimFastenerOc = n.perimFastenerOc;
          if (n.cornerFastenerOc !== s.cornerFastenerOc)
            patch.cornerFastenerOc = n.cornerFastenerOc;
          return Object.keys(patch).length ? { ...s, ...patch } : s;
        }),
      );
    }
    const sd = after.sectionDefaults;
    if (sd && sd !== before.sectionDefaults && sd.designTable !== undefined) {
      const designTable = sd.designTable;
      setSectionDefaults((p) => ({ ...p, designTable }));
    }
  };
  /**
   * Run the chain after a bid-level change, on top of the mil and sheet snaps the same change
   * makes (the design table depends on the mil, the lap on the sheet), reporting only its own
   * corrections.
   */
  const snapChainFor = (over: Partial<ChainBidState>) => {
    if (!admin || !fastenerLookup?.length) return;
    const before = chainState(over);
    const base = snapBidSheets(snapBidMils(before, admin).state, admin, fastenerLookup).state;
    const r = snapBidChain(base, admin, fastenerLookup);
    if (!r.changes.length) return;
    applyChainFix(base, r.state);
    warnMilChanges("Design table / lap / spacing re-derived from the fastener lookup", r.changes);
  };

  /**
   * Legacy frmHome.btnUpdate_Click (docs §22.39): the Update Bid Options dialog's OK. Material
   * pricing = replace the frozen snapshot with live admin data (custom underlayment quotes survive
   * unless reset; Non-DL overrides survive unless their box is ticked); labor template = re-apply
   * the template deltas over manual %s; latest formulas = re-stamp FormulasVersion.
   */
  const applyUpdateOptions = async (o: UpdateBidOptions) => {
    const done: string[] = [];
    let milFix: { before: MilBidState; after: MilBidState; changes: string[] } | null = null;
    let sheetFix: { before: MilBidState; after: MilBidState; changes: string[] } | null = null;
    let chainFix: { before: ChainBidState; after: ChainBidState; changes: string[] } | null = null;
    if (o.materialPricing) {
      const [a, w] = await Promise.all([getFn(), getWarrantyFn()]);
      // Legacy NDLCollectionBase.UpdateManagement: Non-DL rows are stored copies — an un-ticked
      // field keeps the figure the bid already had (pinned from the OLD snapshot before it is
      // replaced); a ticked field reads the CURRENT management value.
      const oldRef = admin?.nonDl;
      setNonDlCalc((prev) =>
        pinNonDlToRef(prev, oldRef, {
          unitPrice: o.ndlUnitPrice,
          unitLabor: o.ndlUnitLabor,
          laborRate: o.ndlLaborRate,
        }),
      );
      setSnapshot({ admin: a, warranty: w ?? null, asOf: new Date().toISOString() });
      setLiveCheck({ admin: a, warranty: w ?? null });
      done.push("pricing & labor");
      // The NEW pricing may not offer a mil the bid carries (a thickness dropped from a system's
      // table): snap to the nearest offered mil. Written at the end, over the labor template.
      const before = milState();
      const r = snapBidMils(before, a);
      if (r.changes.length) milFix = { before, after: r.state, changes: r.changes };
      // Likewise a sheet size or lap the new combos no longer offer (src/lib/bid-sheets.ts),
      // checked on the mil-snapped state (the lap list depends on the mil).
      const rs = snapBidSheets(r.state, a, fastenerLookup);
      if (rs.changes.length) sheetFix = { before: r.state, after: rs.state, changes: rs.changes };
      // And the pull-test chain over the result (src/lib/section-chain.ts).
      const chainBefore = { ...rs.state, customSpacing };
      const rc = snapBidChain(chainBefore, a, fastenerLookup);
      if (rc.changes.length)
        chainFix = { before: chainBefore, after: rc.state, changes: rc.changes };
      if (o.resetUnderlaymentQuotes) {
        setUnderlaymentPriceOverrides({});
        done.push("underlayment quotes reset");
      }
      const ndl = [
        o.ndlUnitLabor ? "labor/unit" : "",
        o.ndlLaborRate ? "labor rate" : "",
        o.ndlUnitPrice ? "price/unit" : "",
      ].filter(Boolean);
      if (ndl.length) done.push(`Non-DL ${ndl.join(", ")} to management defaults`);
    }
    if (o.laborTemplate) {
      // Legacy PreserveLaborTemplate(True): the management template is looked up by name; when
      // it no longer exists the estimate keeps its own settings.
      if (laborTemplateName && admin?.laborTemplates?.byName[laborTemplateName]) {
        applyTemplate(laborTemplateName);
        done.push(`labor template "${laborTemplateName}"`);
      } else {
        toast.warning(
          laborTemplateName
            ? `Template "${laborTemplateName}" is no longer in management — labor settings kept.`
            : "No labor template is selected on this bid — labor settings kept.",
        );
      }
    }
    if (o.latestFormulas && formulasVersion !== CURRENT_FORMULAS_VERSION) {
      setFormulasVersion(CURRENT_FORMULAS_VERSION);
      done.push(`formulas ${CURRENT_FORMULAS_VERSION}`);
    }
    if (milFix) {
      applyMilFix(milFix.before, milFix.after);
      done.push(
        `membrane mil on ${milFix.changes.length} item${milFix.changes.length === 1 ? "" : "s"}`,
      );
    }
    if (sheetFix) {
      applySheetFix(sheetFix.before, sheetFix.after);
      done.push(
        `sheet size / lap on ${sheetFix.changes.length} item${sheetFix.changes.length === 1 ? "" : "s"}`,
      );
      warnMilChanges(
        "The updated labor tables do not offer every sheet / lap this bid had:",
        sheetFix.changes,
      );
    }
    if (chainFix) {
      applyChainFix(chainFix.before, chainFix.after);
      done.push(
        `design table / lap / spacing on ${chainFix.changes.length} item${chainFix.changes.length === 1 ? "" : "s"}`,
      );
      warnMilChanges(
        "The fastener lookup re-derived the design table / lap / spacing on this bid:",
        chainFix.changes,
      );
    }
    // A metals price typed on this bid is not replaced (owner, Nov 24). One that is $0 at this
    // moment is flagged and says so in the bid's yellow notices from here on, until it is
    // dismissed or the price is no longer 0 (lib/metals-price-override.ts). A notice dismissed
    // after an earlier update shows again: this is a new update.
    // Only an update with Material Pricing ticked is a price update (owner, Nov 25): one with
    // only the labor template or the formulas ticked flags nothing and says nothing.
    const zeroNow = markMetalsAfterUpdate(metalsTypedPrices, o.materialPricing);
    const zeroNotes = o.materialPricing ? metalsZeroNotices(result?.metalsScreen, zeroNow) : [];
    setMetalsTypedPrices(zeroNow);
    if (zeroNotes.length) setDismissedNotices((prev) => restoreNotices(prev, zeroNotes));
    toast.success(`Bid updated (${done.join(", ")}) — totals recomputed. Save to keep it.`);
    for (const note of zeroNotes) toast.warning(note, { duration: 15_000 });
    if (milFix)
      warnMilChanges("The updated pricing does not offer every mil this bid had:", milFix.changes);
  };

  const saved: SavedBidState = {
    roofSystem,
    attachment,
    extraShipping,
    membraneAdhesiveName: membraneAdhesive,
    ...(duroBondTpo ? { duroBondTpo: true } : {}),
    sections,
    ...(Object.keys(customSpacing).length ? { customSpacing } : {}),
    accessories,
    accessoriesCalc,
    accessoriesCalcTpo,
    accessoriesCalcEpdm,
    otherAccessories,
    nonDlLines,
    metals,
    metalsCalc,
    nonDlCalc,
    parapets,
    curbs,
    // One spelling per estimator (bids-list.ts canonicalEstimator; audit finding 6): a legacy
    // "Brian" saves as the roster's "Brian Folden".
    customer: {
      ...customer,
      estimatorName: canonicalEstimator(customer.estimatorName, estimatorNames ?? []),
    },
    markupMode,
    markup,
    laborRate,
    ...(hoursPerDay !== undefined && hoursPerDay > 0 ? { hoursPerDay } : {}),
    commission,
    taxExempt,
    prepayDiscount,
    stdSizeDiscount,
    volumeDiscount,
    perDiem,
    perDiemInMarkup,
    perDiemFromChart,
    commissionInMarkup,
    adjustLaborPct,
    adjustSetupPct,
    adjustInspectionPct,
    laborTemplateName,
    formulasVersion,
    sectionDefaults,
    parapetDefaults,
    underlaymentAttachmentDefault,
    ...(Object.values(underlaymentPriceOverrides).some((v) => v > 0)
      ? { underlaymentPriceOverrides }
      : {}),
    buildingType,
    startDate,
    ...(salesTaxRate !== null ? { salesTaxRate } : {}),
    ...(taxMaterialOnly !== null ? { taxMaterialOnly } : {}),
    ...(maxWindExpected !== undefined ? { maxWindExpected } : {}),
    warrantyName,
    highWind,
    highWindTermYears,
    highWindBand,
    ...(combineInfo ? { combineInfo } : {}),
    ...(takeoffInfo ? { takeoffInfo } : {}),
    ...(importInfo ? { importInfo } : {}),
    ...(dismissedNotices.length ? { dismissedNotices } : {}),
    // Only when a price was typed, so a bid without one saves exactly what it saved before.
    ...(metalsTypedPrices.length ? { metalsTypedPrices } : {}),
    // LAST on purpose (Nov 10): "Save anyway" sends the list a render before `saved` carries it,
    // and the save's baseline adds it the same way (bid-sanity.ts savedWithAcknowledged), so the
    // two read alike and the bid is not left "Unsaved changes" by its own save.
    ...(sanityAcknowledged.length ? { sanityAcknowledged } : {}),
  };
  // Unsaved-changes tracking: the serialized bid vs the last saved / hydrated baseline. Every
  // custom row (Non-DL custom items, metals entries, accessory quantities, quote layers) lives
  // in `saved`, so nothing is lost on save; leaving the page with edits pending asks first.
  // The profile link, the name and the header (status, won / lost, due date, folder, reminder)
  // live on the row, not in `saved`; they count as edits all the same (owner, Nov 4: Next no
  // longer saves, so a renamed bid or a changed status must ask before the page is left).
  const tabHeader: BidHeader = {
    status: bidStatus,
    lostReason,
    wonOn: wonOnDay,
    dueDate: bidDueDate,
    folder: bidFolder,
    reminderOn: bidReminderOn,
    reminderNote: bidReminderNote,
  };
  // Two baselines, because the header can be saved on its own (autoSaveStatus / autoSaveDueDate
  // below) while the body still has edits pending.
  const bodyJsonOf = (name: string, body: SavedBidState = saved) =>
    `${JSON.stringify(body)}|${linkedAccountId ?? ""}|${linkedSiteId ?? ""}|${name.trim()}`;
  // The won day counts only while Won and the lost reason only while Lost (the save sends them
  // that way; a day left behind by an earlier Won is not a change).
  const headerJsonOf = (h: BidHeader) =>
    `${h.status}|${h.status === "lost" ? (h.lostReason ?? "") : ""}|${h.status === "won" ? h.wonOn : ""}|${h.dueDate}|${normalizeFolder(h.folder) ?? ""}|${h.reminderOn}|${h.reminderOn ? h.reminderNote.trim() : ""}`;
  const lastSavedBody = useRef<string | null>(null);
  const lastSavedHeader = useRef<BidHeader | null>(null);
  useEffect(() => {
    lastSavedBody.current = bodyJsonOf(bidName);
    lastSavedHeader.current = tabHeader;
    if (loadFill.current) loadFill.current.baselined = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- baseline only at mount / hydration
  }, [hydrationStamp]);
  // Owner, Nov 4: Status (with its lost reason and won day) and the due date save the moment
  // they change on a SAVED bid — the header alone, through the Bids list's own calls — so a
  // status or due date is never lost to an unsaved page. A new bid keeps them for its first Save.
  // The header baseline moves with them; the body's own edits stay pending. A refusal (a date
  // cleared on a draft, a bid gone) is said, and the change stays here for the next Save.
  const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
  // Bumped after a header save so the "Unsaved changes" marker is recomputed against the moved
  // baseline (the refs alone do not re-render).
  const [, setHeaderStamp] = useState(0);
  const headerSaved = (
    patch: Partial<BidHeader>,
    cols: Record<string, unknown>,
    updatedAt: string | null | undefined,
  ) => {
    if (updatedAt) loadedUpdatedAt.current = updatedAt;
    if (lastSavedHeader.current) lastSavedHeader.current = { ...lastSavedHeader.current, ...patch };
    if (loadedHeader.current) loadedHeader.current = { ...loadedHeader.current, ...patch };
    // The bid's own cached row carries the saved columns, so reopening it in this tab (within
    // the cache's life) shows what was saved, not the row as first loaded.
    if (bidId)
      qc.setQueryData(["bid", bidId], (old: Record<string, unknown> | undefined) =>
        old ? { ...old, ...cols, ...(updatedAt ? { updated_at: updatedAt } : {}) } : old,
      );
    setHeaderStamp((n) => n + 1);
    qc.invalidateQueries({ queryKey: ["bids"] });
    qc.invalidateQueries({ queryKey: ["my-work"] });
  };
  const autoSaveStatus = async (status: BidStatus, reason: string | null, wonOn: string) => {
    if (!bidId || readOnly) return;
    // Was it Won already? (This also runs when only the won day is typed over.)
    const wasWon = lastSavedHeader.current?.status === "won";
    try {
      const row = await statusSaveFn({
        data: {
          id: bidId,
          status,
          ...(status === "lost" ? { lostReason: reason } : {}),
          ...(status === "won" && wonOn ? { wonOn } : {}),
        },
      });
      const day = row.won_on ?? "";
      if (status === "won" && day !== wonOn) setWonOnDay(day);
      headerSaved(
        { status, lostReason: status === "lost" ? reason : null, wonOn: day },
        {
          status,
          lost_reason: status === "lost" ? reason : null,
          won_on: row.won_on ?? null,
          submitted_at: row.submitted_at ?? null,
        },
        row.updated_at,
      );
      toast.success(`Status saved: ${STATUS_LABELS[status]}`);
      sayOpportunityKept(row);
      // The chain line shows this bid's status, and the opportunity's the bid has just moved
      // (owner, Nov 13).
      void qc.invalidateQueries({ queryKey: ["work-chain"] });
      if (fromOpportunityId) {
        void qc.invalidateQueries({ queryKey: ["opportunity", fromOpportunityId] });
        void qc.invalidateQueries({ queryKey: ["opportunity-events", fromOpportunityId] });
      }
      // It became Won just now: the project's other bids are offered as Unused (owner, Dec 2,
      // 2026: "go on 5 but show the bids that will be marked unused.").
      if (status === "won" && !wasWon) others.offer(bidId);
    } catch (e) {
      toast.error(`The status is not saved yet (${errText(e)}) — Save the bid to keep it.`);
    }
  };
  // The due date and the won day are typed: wait until the typing stops (or the box is left),
  // and never save a half-typed year.
  const dayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const DAY_SAVE_MS = 900;
  const completeDay = (v: string) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "2000");
  const autoSaveDueDate = async (v: string) => {
    if (!bidId || readOnly || !completeDay(v)) return;
    const problem = bidDueDateProblem({
      isNew: false,
      dueDate: v || null,
      status: bidStatus,
      hadDueDate: !!lastSavedHeader.current?.dueDate,
    });
    if (problem) {
      toast.error(problem);
      return;
    }
    try {
      const row = await dueDateSaveFn({ data: { id: bidId, dueDate: v || null } });
      headerSaved(
        { dueDate: row.due_date ?? "" },
        { due_date: row.due_date ?? null },
        row.updated_at,
      );
      toast.success(v ? "Due date saved" : "Due date cleared");
    } catch (e) {
      toast.error(`The due date is not saved yet (${errText(e)}) — Save the bid to keep it.`);
    }
  };
  const dayTyped = (save: () => void) => {
    if (dayTimer.current) clearTimeout(dayTimer.current);
    dayTimer.current = setTimeout(save, DAY_SAVE_MS);
  };
  const dayLeft = (save: () => void) => {
    if (!dayTimer.current) return;
    clearTimeout(dayTimer.current);
    dayTimer.current = null;
    save();
  };
  // Membrane-mil check on load (owner, Sep 30): the bid's saved snapshot is the pricing in force;
  // a mil its system does not offer there (an imported bid, a bid saved before the guard) would
  // price at $0. Runs once per hydrate, after the baseline above, so a correction leaves the bid
  // unsaved ("Save to keep it"). Waits for the live admin data when the bid has no snapshot. A
  // read-only bid is not changed — the list is only shown.
  // The sheet / lap guard (lib/bid-sheets.ts) and the pull-test chain (lib/section-chain.ts) run
  // on the same pass, each on the previous one's result and each reported under its own title;
  // the chain waits for the fastener lookup (a failed fetch does not hold the check).
  useEffect(() => {
    if (milCheckStamp === 0 || milCheckDone.current === milCheckStamp || !admin) return;
    if (fastenerLookup === undefined && !fastenerLookupFailed) return;
    milCheckDone.current = milCheckStamp;
    const quietChain = freshFromTakeoff.current;
    freshFromTakeoff.current = false;
    const before = chainState();
    const r = snapBidMils(before, admin);
    const rs = snapBidSheets(r.state, admin, fastenerLookup);
    const rc = snapBidChain(rs.state, admin, fastenerLookup);
    if (!r.changes.length && !rs.changes.length && !rc.changes.length) return;
    if (readOnly) {
      if (r.changes.length)
        warnMilChanges("This bid has a membrane mil its roof system does not offer:", r.changes);
      if (rs.changes.length)
        warnMilChanges("This bid has a sheet size / lap its system does not offer:", rs.changes);
      if (rc.changes.length)
        warnMilChanges(
          "This bid's design table / lap / spacing do not follow the fastener lookup:",
          rc.changes,
        );
      return;
    }
    if (r.changes.length) {
      applyMilFix(before, r.state);
      warnMilChanges(
        "This bid had a membrane mil its roof system does not offer — corrected (save to keep it):",
        r.changes,
      );
    }
    if (rs.changes.length) {
      applySheetFix(r.state, rs.state);
      warnMilChanges(
        "This bid had a sheet size / lap its system does not offer — corrected (save to keep it):",
        rs.changes,
      );
    }
    if (rc.changes.length) {
      applyChainFix(rs.state, rc.state);
      if (!quietChain)
        warnMilChanges(
          "Design table / lap / spacing re-derived from the fastener lookup (save to keep it):",
          rc.changes,
        );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per hydrate, on that state
  }, [milCheckStamp, admin, fastenerLookup, fastenerLookupFailed]);
  // A bid loaded already linked (from the Customers page) fills its BLANK client fields — and
  // blank job-site fields when a site is linked — from the profile once it has loaded: no
  // prompt, typed text is never replaced. Once per load (loadFill), so a field cleared by hand
  // later is not refilled. Not a link change (linkDirty stays off), but the bid turns unsaved
  // like any field edit: it waits for the baseline above to take the hydrated state first
  // (`baselined`). Waits while read-only; taking over the lock re-hydrates anyway.
  useEffect(() => {
    const target = loadFill.current;
    if (!target || !target.baselined || target.seq !== pickSeq.current || readOnly) return;
    if (!linkedDetail || linkedDetail.account.id !== target.accountId) return;
    loadFill.current = null;
    const site = target.siteId
      ? (linkedDetail.sites.find((x) => x.id === target.siteId) ?? null)
      : null;
    const fill = profileFill(linkedDetail.account, site);
    setCustomer((c) => applyProfileFill(c, blankFieldsOnly(c, fill), false));
  }, [linkedDetail, readOnly, hydrationStamp]);
  const dirty =
    lastSavedBody.current !== null &&
    lastSavedHeader.current !== null &&
    (bodyJsonOf(bidName) !== lastSavedBody.current ||
      headerJsonOf(tabHeader) !== headerJsonOf(lastSavedHeader.current));
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  // ── The unsaved work, kept in the browser and offered back (owner, Nov 19; lib/bid-draft.ts).
  // A lost sign-in, a closed browser, a computer that shut down, or a reload of a bid started
  // from PlanSwift used to throw away whatever was not saved. Now the page writes it to the
  // browser a moment after each change, and opening the bid again asks: restore it or discard it.
  const draftUserId = session?.user.id ?? null;
  // A new bid has no id, so it keeps its draft under a slot of its own, which this window holds
  // while the bid is open (owner, Nov 20: "fix on 1"; lib/bid-draft-presence.ts). Two new bids
  // open at once in two windows no longer share one draft.
  const [newSlot, setNewSlot] = useState<string | null>(null);
  const newSlotRelease = useRef<(() => void) | null>(null);
  const draftPresenceRef = useRef<DraftPresence | null>(null);
  const draftPresence = () => (draftPresenceRef.current ??= openDraftPresence());
  const draftTabRef = useRef<ReturnType<typeof tabSlotStore> | null>(null);
  const draftTab = () => (draftTabRef.current ??= tabSlotStore());
  useEffect(() => {
    if (bidParam || !draftUserId) return;
    let gone = false;
    void claimNewSlot(draftPresence(), draftTab()).then((c) => {
      if (gone) {
        c.release();
        return;
      }
      newSlotRelease.current = c.release;
      setNewSlot(c.slot);
    });
    return () => {
      gone = true;
      newSlotRelease.current?.();
      newSlotRelease.current = null;
      setNewSlot(null);
    };
    // Once for each new bid in this tab.
  }, [bidParam, draftUserId]);
  const draftSlot = !draftUserId
    ? null
    : bidParam
      ? draftKey(draftUserId, bidParam)
      : newSlot
        ? newDraftKey(draftUserId, newSlot)
        : null;
  const [draftGate, setDraftGate] = useState<DraftGate>("checking");
  // What is asked about: a saved bid's one draft, or every new bid's draft that no open window
  // holds, the newest first.
  const [draftAsk, setDraftAsk] = useState<DraftOffer[]>([]);
  const draftCheckedSlot = useRef<string | null>(null);
  const draftStoreRef = useRef<Promise<BidDraftStore> | null>(null);
  const draftStore = () => (draftStoreRef.current ??= openBidDraftStore().then((o) => o.store));
  const draftRun = useRef(draftQueue((e) => console.warn("Bid draft:", e))).current;
  // What a new bid restored from a draft was started from, for its first Save.
  const draftLinks = useRef<{ opportunity: string | null; inspection: string | null }>({
    opportunity: null,
    inspection: null,
  });
  // The page's own "is it changed" text: the same work reads the same.
  const pagePrint = () => `${bodyJsonOf(bidName)}#${headerJsonOf(tabHeader)}`;
  // Asked once for each bid, when the bid is on the page. A saved bid waits until this tab holds
  // it: a second window open on the same bid is read-only and is never offered the first one's
  // work in progress.
  useEffect(() => {
    if (!draftSlot || !draftUserId) return;
    if (draftCheckedSlot.current === draftSlot) return;
    const ready = bidParam
      ? hydratedFor.current === bidParam && lockMineFor === bidParam && !readOnly
      : true;
    if (!ready) {
      setDraftGate("checking");
      return;
    }
    draftCheckedSlot.current = draftSlot;
    draftLeft.current = false;
    setDraftGate("checking");
    const slot = draftSlot;
    const page = { updatedAt: bidParam ? loadedUpdatedAt.current : null, print: pagePrint() };
    void (async () => {
      let offers: DraftOffer[] = [];
      try {
        const store = await draftStore();
        if (bidParam) {
          const found = await store.get(slot);
          const offer = draftOffer(
            readDraft(found, { userId: draftUserId, bidId: bidParam }),
            page,
          );
          // Not a whole draft, or the very work the page already shows: dropped.
          if (found !== undefined && !offer) void draftRun(() => store.remove(slot));
          if (offer) offers = [offer];
        } else {
          // A new bid: this tab's own draft (a reload), and every new bid's draft whose window
          // is gone. One that is open in another window is that window's, and is left alone.
          const [rows, live] = await Promise.all([store.all(), draftPresence().live()]);
          const waiting = waitingNewDrafts(rows, {
            userId: draftUserId,
            mySlot: newSlot,
            live,
            now: new Date(),
            pagePrint: page.print,
          });
          offers = waiting.offers;
          for (const key of waiting.drop) void draftRun(() => store.remove(key));
        }
      } catch {
        // The browser's storage is blocked: nothing to offer, and the page carries on.
      }
      if (draftCheckedSlot.current !== slot) return;
      setDraftAsk(offers);
      setDraftGate(offers.length ? "asking" : "open");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per bid, on the loaded page
  }, [draftSlot, draftUserId, bidParam, hydrationStamp, renderedBidId, lockMineFor, readOnly]);
  // The draft as it would be written now; null when there is nothing unsaved to keep. Never
  // before the question above is answered: a draft is not written over unasked.
  // A new bid reads "changed" from its own starting fills. Until the first key or click the page
  // as it stands is that start, and a page that is only its start is not worth keeping.
  const draftTouched = useRef(false);
  const newBidStart = useRef<string | null>(null);
  useEffect(() => {
    const touch = () => {
      draftTouched.current = true;
    };
    document.addEventListener("pointerdown", touch, true);
    document.addEventListener("keydown", touch, true);
    return () => {
      document.removeEventListener("pointerdown", touch, true);
      document.removeEventListener("keydown", touch, true);
    };
  }, []);
  const printNow = draftSlot && dirty ? pagePrint() : "";
  if (!bidParam && !draftTouched.current) newBidStart.current = printNow;
  const draftPrint =
    mayWriteDraft({ gate: draftGate, dirty, readOnly, saving }) &&
    worthKeeping(printNow, !bidParam, newBidStart.current)
      ? printNow
      : "";
  const buildDraft = (): BidDraft | null => {
    if (!draftSlot || !draftUserId || !draftPrint) return null;
    return {
      v: BID_DRAFT_VERSION,
      key: draftSlot,
      userId: draftUserId,
      bidId: bidParam ?? null,
      savedAt: new Date().toISOString(),
      baseUpdatedAt: bidParam ? loadedUpdatedAt.current : null,
      name: bidName,
      accountId: linkedAccountId,
      siteId: linkedAccountId ? linkedSiteId : null,
      accountLabel: linkedAccountLabel,
      linkChanged: linkDirty.current,
      buildingId: linkedBuildingId,
      opportunityId: bidParam ? null : (search.opportunity ?? draftLinks.current.opportunity),
      inspectionId: bidParam ? null : (search.inspection ?? draftLinks.current.inspection),
      header: tabHeader,
      // What Save sends: the page's data, with the prices the bid is frozen at when it has them.
      data: {
        ...saved,
        ...(snapshot
          ? {
              adminSnapshot: snapshot.admin,
              ...(snapshot.warranty ? { warrantySnapshot: snapshot.warranty } : {}),
              pricingAsOf: snapshot.asOf,
            }
          : {}),
      } as unknown as BidDraft["data"],
      print: draftPrint,
    };
  };
  // The latest unsaved work not yet written (null: nothing waits). Read by the timer and by the
  // flush below, so what is written is always the page as it is now.
  const draftWaiting = useRef<(() => BidDraft | null) | null>(null);
  // Set by "Leave without saving": the page is on its way out, and nothing more is kept of it.
  const draftLeft = useRef(false);
  draftWaiting.current = draftPrint && !draftLeft.current ? buildDraft : null;
  const writeDraftNow = () => {
    const make = draftWaiting.current;
    if (!make) return;
    const draft = make();
    draftWaiting.current = null;
    if (draft) void draftRun(async () => (await draftStore()).put(draft));
  };
  // Written a moment after the last change; the saved row moving under an unsaved page (a status
  // or due date saved by itself) writes it again, so the draft knows what it started from.
  const draftBase = loadedUpdatedAt.current;
  useEffect(() => {
    if (!draftPrint) return;
    const t = setTimeout(writeDraftNow, BID_DRAFT_DELAY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the print is the page's content
  }, [draftPrint, draftBase]);
  // The tab hidden, the page closed, or the estimator left by a way that does not ask (a lost
  // sign-in): whatever waits is written at once.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") writeDraftNow();
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", writeDraftNow);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", writeDraftNow);
      writeDraftNow();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads the refs
  }, []);
  // Saved, discarded, or left on purpose: the draft goes, and nothing waiting is written after.
  const dropDraft = (slot: string | null = draftCheckedSlot.current) => {
    draftWaiting.current = null;
    if (slot) void draftRun(async () => (await draftStore()).remove(slot));
  };
  // One answered: it leaves the question, and the page opens once none is left to ask about.
  const draftAnswered = (key: string): boolean => {
    const left = draftAsk.filter((o) => o.draft.key !== key);
    setDraftAsk(left);
    if (!left.length) setDraftGate("open");
    return !left.length;
  };
  const restoreDraft = async (o: DraftOffer | undefined = draftAsk[0]) => {
    const d = o?.draft;
    if (!d) return;
    // A new bid's work from a window that is gone: this tab takes its slot and carries on with
    // it there. Its own draft, if it had one, stays under the slot it leaves and is offered the
    // next time. Another window took it a moment ago: said, and nothing is put on the page.
    if (!bidParam && d.key !== draftSlot) {
      let took: Awaited<ReturnType<typeof takeOverDraft>> = null;
      try {
        took = await takeOverDraft(d, {
          presence: draftPresence(),
          tab: draftTab(),
          store: await draftStore(),
        });
      } catch (e) {
        console.warn("Bid draft:", e);
      }
      if (!took) {
        toast.error(DRAFT_TAKEN, { duration: 15_000 });
        draftAnswered(d.key);
        return;
      }
      newSlotRelease.current?.();
      newSlotRelease.current = took.release;
      draftCheckedSlot.current = took.key;
      setNewSlot(took.slot);
    }
    // A new bid's own starting fills (the PlanSwift import, a takeoff, the combiner, the default
    // labor template and markup) must not land on top of the restored work afterwards.
    if (!bidParam) {
      if (planswiftParam) planswiftSeededFor.current = planswiftParam;
      if (takeoffParam) takeoffSeededFor.current = `|${takeoffParam}`;
      if (combineParam) combinedFor.current = combineParam;
      appliedDefaultTemplate.current = true;
      appliedDefaultPreset.current = true;
      draftLinks.current = { opportunity: d.opportunityId, inspection: d.inspectionId };
    }
    hydrateSaved(d.data as unknown as Partial<SavedBidState> & { sections: BidSectionInput[] }, {
      createdAt: (loadedBid as { created_at?: string } | null | undefined)?.created_at,
      updatedAt: loadedBid?.updated_at,
    });
    setLink(d.accountId, d.siteId, d.accountLabel, d.linkChanged);
    setLinkedBuildingId(d.buildingId);
    setBidName(d.name);
    setBidStatus(asBidStatus(d.header.status));
    setLostReason(d.header.lostReason);
    setWonOnDay(d.header.wonOn);
    setBidDueDate(d.header.dueDate);
    setBidFolder(d.header.folder);
    setBidReminderOn(d.header.reminderOn);
    setBidReminderNote(d.header.reminderNote);
    setReminderOpen(!!d.header.reminderOn);
    // The draft stays where it is until Save: the work is still unsaved. Any others waiting
    // stay too, and are offered the next time a new bid is opened.
    setDraftAsk([]);
    setDraftGate("open");
    toast.success(DRAFT_RESTORED, { duration: 15_000 });
  };
  const discardDraft = (o: DraftOffer | undefined = draftAsk[0]) => {
    if (!o) return;
    dropDraft(o.draft.key);
    draftAnswered(o.draft.key);
    toast(DRAFT_DISCARDED);
  };
  // Leaving the page with unsaved changes asks (owner, Nov 4: Next no longer saves — "when you
  // leave the page it asks if you want to save the changes"): Save and leave, Leave without
  // saving, or Stay. Closing the tab keeps the browser's own warning.
  const blocker = useBlocker({
    shouldBlockFn: () => dirtyRef.current,
    withResolver: true,
    enableBeforeUnload: () => dirtyRef.current,
  });
  // True while "Save and leave" is saving (or asking about unusual numbers): the leave dialog
  // steps aside; a failed save brings it back (stayHere).
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  leavingRef.current = leaving;
  const stayHere = () => {
    setLeaving(false);
    if (blocker.status === "blocked") blocker.reset();
  };
  // The Non-DL TPO and EPDM accessory groups, computed from their own state against their own
  // pricing ref (lib/accessory-families.ts); absent on a snapshot that predates the families.
  // Only the bid's ACTIVE family (by roof system) counts from the roof; the others bill typed
  // quantities. On a Non-DL TPO / EPDM bid the DL group is computed here too (typed-only), as
  // the engine's own pass is switched off for it (adminForBid).
  const familyInputs = {
    sections,
    parapets,
    curbs,
    roofSystem,
    attachment,
    accessoriesCalc,
    accessoriesCalcTpo,
    accessoriesCalcEpdm,
  };
  const familyInputsJson = JSON.stringify(familyInputs);
  const familyResults = useMemo(
    () => computeFamilyResults(familyInputs, admin),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [admin, familyInputsJson],
  );
  const bid: BidInput = {
    ...buildBidInput(saved, warrantyData),
    // The two family groups' computed lines and every group's Other picks join the flat accessory
    // lines the engine bills (the proposal composes the same way — lib/accessory-families.ts).
    accessories: composeAccessoryLines(accessories, familyResults, otherAccessories),
    // Legacy MechFastenerLookup rows: the Duro-Tuff mechanical perimeter tiers key their
    // spacing by row width (docs §22.15).
    ...(fastenerLookup?.length ? { fastenerLookup } : {}),
  };
  // Legacy high-wind semantics: the warranty carries IsHighWind + its term; the bid picks the
  // Max Expected Wind band (docs §17).
  const effHighWind = warrantyData ? effectiveHighWind(saved, warrantyData) : null;
  const selectedWarranty = warrantyData?.warranties.find((w) => w.name === warrantyName);
  // Legacy frmMembTypeSelect: sections thinner than the warranty's ReqThickness.
  const thinSections = selectedWarranty?.reqThickness
    ? sections.filter((sec) => sec.thickness < selectedWarranty.reqThickness!)
    : [];
  // Legacy frmHome.TestForEnhancement on the default section (pull test 350, lap 60). Web-only
  // systems that do not ship a 60" roll (EPDM: 120" / 240") probe their narrowest offered width
  // instead — a 60" probe would find no row and flag every EPDM bid (docs §22.35 addendum).
  const defaultsEnhancement = (() => {
    if (!fastenerLookup?.length || attachment !== "mechanical") return null;
    const rsId = LEGACY_ROOF_SYSTEM_IDS[roofSystem];
    if (!rsId) return null;
    const offered = TAB_OPTIONS_BY_SYSTEM[roofSystem];
    const probeLap = !offered || offered.includes(60) ? 60 : Math.min(...offered);
    const r = universalFastenerSpacing(fastenerLookup, {
      roofSystemId: rsId,
      thickness: sectionDefaults.thickness,
      designTable: sectionDefaults.designTable ?? 60,
      tabSpacings: [probeLap],
      pullTest: 350,
      columnOffset: 0,
    });
    return r.ok ? null : "<- Enhancement Necessary";
  })();
  const effSalesTaxRate = salesTaxRate ?? admin?.settings.salesTax ?? 0;
  const effTaxMaterialOnly = taxMaterialOnly ?? admin?.settings.taxMaterialOnly ?? false;

  const result = useMemo(() => {
    if (!admin) return null;
    // Two passes when the Setup per-diem chart adds to the Per-Diem Charge (owner, Oct 7):
    // the man-days first, then the rate that bills hand rate × man-days + the chart's total.
    const run = runEstimateWithChartPerDiem(
      bid,
      saved,
      // A Duro-Tech TPO bid prices the DL accessories with the Duro-Tech ref (vents and pipe
      // stacks replaced, the TPO corners / boots / sealants beside the Duro-Last ones).
      // With the metals prices typed on this bid (lib/metals-price-override.ts): the engine
      // itself works every total from the changed metals material.
      (b) =>
        buildEstimateInputsWithMetalsPrices(b, adminForBid(admin, b.roofSystem), metalsTypedPrices),
      (b) => computeEstimate(b.inputs),
    );
    const build = run.build;
    const perDiemBid = run.bid;
    const {
      inputs,
      warnings,
      parapetMaterial,
      metalsMaterial,
      adhesiveMaterial,
      curbMaterial,
      slipSheetMaterial,
      reviewMembraneSqFtExtras,
    } = build;
    const accessoriesResult = build.accessories;
    const adhesiveWholeUnits = build.adhesiveWholeUnits;
    const r = run.r;
    return {
      r,
      build,
      /** What the Setup per-diem chart added to the Per-Diem Charge (0 = nothing). */
      perDiemChartAddOn: run.chartAddOn,
      // The legacy Estimate Review ledger rows (attribution of the amounts billed above).
      ledger: buildReviewLedger({
        bid: perDiemBid,
        result: build,
        est: r,
        crewRate: perDiemBid.crewLaborRatePerHour,
      }),
      // Per-section install hours (legacy per-section Man Hours); inputs.sections is
      // built 1:1 in order from bid.sections.
      sectionHours: inputs.sections.map((rs) =>
        computeSectionInstallHours(rs, inputs.admin, inputs.formulasVersion, inputs.adjustLaborPct),
      ),
      // The same hours before any AdjustLabor (legacy RoofSection.BaseHours) — the Labor link's
      // 100 % reference.
      sectionBaseHours: inputs.sections.map((rs) => {
        const { adjustLaborPct: _sectionAdjust, ...base } = rs;
        return computeSectionInstallHours(base, inputs.admin, inputs.formulasVersion, 0);
      }),
      // The engine's notices, then one for each metals price that was 0 at the last "Update
      // pricing & labor" and still is (owner, Nov 24): same list, same triangle, same dismiss.
      // Then one for each metals price whose line no longer has the quantity it was typed for
      // (Nov 26: the typed amount stays as typed, the notice says to check it).
      warnings: [
        ...warnings,
        ...metalsZeroNotices(build.metalsScreen, metalsTypedPrices),
        ...metalsQtyNotices(build.metalsScreen, metalsTypedPrices),
      ],
      parapetMaterial,
      metalsMaterial,
      adhesiveMaterial,
      curbMaterial,
      slipSheetMaterial,
      reviewMembraneSqFtExtras,
      // Own-rate direct-labor hours (metals + categorized non-DL); they join man-days but are
      // priced at each line's own rate, so they aren't in any crew-rate hour bucket.
      ownRateHours: inputs.ownRateDirectLaborHours ?? 0,
      // §12 Accessories calculated-screen results + the adhesive whole-unit Calc Qtys.
      accessories: accessoriesResult,
      adhesiveWholeUnits,
      adhesiveLines: build.adhesiveLines,
      // §13 EXCEPTIONAL Metals screen results (summary lines + dMaterial[5]/dLabor[5] totals).
      metalsScreen: build.metalsScreen,
      // §14 Non-Duro-Last Items results (six dialogs + auto rows; OtherMaterial / LS1 / LS2).
      nonDl: build.nonDl,
      // Per-curb legacy ManHours for the Curbs screen "Labor: X hours" readout.
      curbHoursById: build.breakdown.curbHoursById,
      // Per-wall legacy ManHours / BaseManHours for the Parapets screen labor link (§19).
      parapetHoursById: build.breakdown.parapetHoursById,
      parapetBaseHoursById: build.breakdown.parapetBaseHoursById,
      // Auto-priced ARP membrane (§8.6) — Duro-Last material shown with Accessories.
      arpMaterial: build.breakdown.arpMaterial,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, JSON.stringify(bid), JSON.stringify(metalsTypedPrices)]);
  // The adhesives this bid uses with no price (lib/adhesive-price-gaps.ts): a red line on the
  // Bid total card (owner, Oct 30).
  const adhesiveGaps = adhesivePriceGaps(result?.adhesiveWholeUnits, admin?.adhesivePrices);
  // The "Check inputs" notices not dismissed on this bid: the yellow triangles count these.
  const openInputWarnings = result ? splitNotices(result.warnings, dismissedNotices).open : [];

  // Legacy Underlayment screen readouts (frmUnderlayment.UpdateGraphic) for the selected sections:
  // Σ UnderlaymentBaseHours / UnderlaymentAdjustedBaseHours / UnderlaymentQuoteHours, and the
  // link suffix — " (N%)" with N = 100 + AdjustUnderlaymentLabor, or " (Dif.)" when they differ.
  const uSelLabor = useMemo(() => {
    const per = result?.build.inputs.underlaymentHoursBySection ?? {};
    const sel = sections.filter((x) => uSel.includes(x.id));
    let base = 0;
    let adjusted = 0;
    let quote = 0;
    for (const x of sel) {
      const h = per[x.id];
      if (!h) continue;
      base += h.base;
      adjusted += h.adjusted;
      quote += h.quote;
    }
    const pcts = [
      ...new Set(sel.map((x) => x.adjustUnderlaymentLaborPct ?? templateDeltas.underlayment)),
    ];
    const pct = pcts.length === 1 ? pcts[0]! : null;
    const suffix =
      sel.length === 0 ? "" : pct === null ? " (Dif.)" : ` (${100 + Math.round(pct)}%)`;
    return { base, adjusted, quote, suffix, differing: pcts.length > 1 };
  }, [result, sections, uSel, templateDeltas]);

  // Legacy Tear-off screen readouts: per-section TearOffBaseLabor / TearOffLabor (the engine's
  // own per-section formula on the built inputs) and the selection's "Labor: X h (N%)" link.
  const toLabor = useMemo(() => {
    const byId: Record<string, { base: number; adjusted: number }> = {};
    for (const s of result?.build.inputs.sections ?? []) {
      const base = tearOffLaborForSection({
        length: s.length,
        width: s.width,
        tearOff: s.tearOff,
        laborLookup: s.tearOffLaborLookup,
        ...(s.tearOffSheetComplexityMulti !== undefined
          ? { sheetComplexityMulti: s.tearOffSheetComplexityMulti }
          : {}),
        additionalPct: 0,
      });
      byId[s.id] = { base, adjusted: base * (1 + s.tearOffAdditionalPct / 100) };
    }
    const sel = sections.filter((x) => toSel.includes(x.id));
    let base = 0;
    let adjusted = 0;
    for (const x of sel) {
      const h = byId[x.id];
      if (!h) continue;
      base += h.base;
      adjusted += h.adjusted;
    }
    const pcts = [...new Set(sel.map((x) => x.tearOffAdditionalPct ?? 0))];
    const pct = pcts.length === 1 ? pcts[0]! : null;
    const suffix =
      sel.length === 0 ? "" : pct === null ? " (Dif.)" : ` (${100 + Math.round(pct)}%)`;
    return { byId, base, adjusted, suffix, differing: pcts.length > 1 };
  }, [result, sections, toSel]);

  // The Review ledger's area stats (also printed by the Bid summary PDF).
  const reviewStats = {
    roofSqFt: result?.r.roofSqFootage ?? 0,
    // Legacy dTotals[29]: membrane + parapet adjusted sqft + ARP (both sides).
    membraneSqFt: result
      ? result.r.sqFtTotalMembrane +
        result.reviewMembraneSqFtExtras.parapetAdjustedSqFt +
        result.reviewMembraneSqFtExtras.parapetArpSqFt +
        result.reviewMembraneSqFtExtras.sectionArpSqFt
      : 0,
    parapetVertSqFt: parapetWallStats.vert,
    parapetWallSqFt: parapetWallStats.total,
  };

  // Every flat accessory line the engine bills: the old picker lines, the Non-DL TPO / EPDM
  // groups' computed lines and every group's Other picks (bid.accessories).
  const accessoryTotal = bid.accessories.reduce((sum, a) => sum + a.price * a.quantity, 0);
  const accessoryLaborHours = bid.accessories.reduce(
    (sum, a) => sum + (a.laborHoursPerUnit ?? 0) * a.quantity,
    0,
  );
  // Per-group header figures: the DL group carries the old flat lines and its Other picks.
  const dlExtraTotals = linesTotals([...accessories, ...otherAccessories.duroLast]);
  // The DL group's computed result: the engine's on a Duro-Last-family bid, the typed-only run
  // from computeFamilyResults on a Non-DL TPO / EPDM bid (the engine does not run it there).
  const dlResult = familyResults.duroLast ?? result?.accessories;
  const activeAccessoryFamily = activeFamily(roofSystem);
  const familyOtherTotals = {
    nonDlTpo: linesTotals(otherAccessories.nonDlTpo),
    epdm: linesTotals(otherAccessories.epdm),
  };
  const accessorySections = sections.map((s) => ({
    id: s.id,
    name: s.name,
    color: s.color,
    roofSystem: s.roofSystem ?? roofSystem,
  }));
  const nonDlMaterialTotal = nonDlLines.reduce((sum, l) => sum + l.price * l.quantity, 0);
  const nonDlLaborTotal = nonDlLines.reduce(
    (sum, l) => sum + l.laborPerUnit * l.laborRate * l.quantity,
    0,
  );
  const metalsLaborTotal = metals.reduce(
    (sum, m) => sum + m.laborPerUnit * m.laborRate * m.quantity,
    0,
  );

  // Order list (inventory phase 2, src/lib/order-list.ts): what to BUY, from the same engine lines
  // the bid bills, less what the stock ledger has on hand. Price is never affected.
  const stockFn = useServerFn(listStock);
  const targetsFn = useServerFn(listPriceTargets);
  const { data: stockRows } = useQuery({
    queryKey: ["inventory-stock"],
    queryFn: () => stockFn(),
    enabled: authed && STEPS[step]?.key === "review",
  });
  const { data: priceTargets } = useQuery({
    queryKey: ["price-targets"],
    queryFn: () => targetsFn(),
    enabled: authed && STEPS[step]?.key === "review",
  });
  // Phase 3: what this bid already pulled from stock (consumed / released entries), and the
  // Pull / Return actions that write them. A pull needs a saved bid (the entry carries its id).
  const movesFn = useServerFn(listMovements);
  const addMoveFn = useServerFn(addMovement);
  const { data: bidPulls } = useQuery({
    queryKey: ["bid-pulls", bidId],
    queryFn: () => movesFn({ data: { bid_id: bidId!, limit: 1000 } }),
    enabled: authed && STEPS[step]?.key === "review" && !!bidId,
  });
  // The list is built from the bid's own lines; the catalog targets and stock only add the
  // "on hand" column, so a slow or failed catalog read must not blank the list. A builder
  // error is shown, not swallowed (it used to read as "Nothing to order yet").
  const { list: orderList, error: orderListError } = useMemo((): {
    list: OrderLine[];
    error: string | null;
  } => {
    if (!result || !admin) return { list: [], error: null };
    try {
      return {
        list: buildOrderList({
          admin,
          roofSystem,
          attachment,
          sections,
          build: result.build,
          targets: priceTargets ?? [],
          stock: stockRows ?? [],
          pulls: bidPulls ?? [],
        }),
        error: null,
      };
    } catch (e) {
      return { list: [], error: e instanceof Error ? e.message : String(e) };
    }
  }, [result, admin, priceTargets, stockRows, bidPulls, roofSystem, attachment, sections]);
  const [orderOpen, setOrderOpen] = useState(false);
  const orderHeader = () => ({
    bidName,
    client: customer.name || undefined,
    jobSite:
      [customer.projectAddress, customer.jobCityStZip].filter(Boolean).join(", ") || undefined,
  });
  // Nov 10 (the speed pass, finding 9): the Excel library (139 KB packed) is fetched when Export
  // is pressed, as the PlanSwift import does (lib/planswift/parse.ts) — a plain import at the
  // top of this file made every estimator open download it.
  const exportOrderExcel = async () => {
    let XLSX: typeof import("xlsx");
    try {
      XLSX = await import("xlsx");
    } catch {
      toast.error(EXCEL_LOAD_FAILED);
      return;
    }
    const ws = XLSX.utils.aoa_to_sheet([
      [`Order list — ${bidName}`],
      [
        orderHeader().client ?? "",
        orderHeader().jobSite ?? "",
        `printed ${new Date().toLocaleString()}`,
      ],
      [],
      ORDER_COLUMNS,
      ...orderListRows(orderList),
    ]);
    ws["!cols"] = [
      { wch: 13 },
      { wch: 48 },
      { wch: 10 },
      { wch: 16 },
      { wch: 11 },
      { wch: 14 },
      { wch: 11 },
      { wch: 14 },
      { wch: 10 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Order list");
    XLSX.writeFile(
      wb,
      `${bidName.replace(/[\\/:*?"<>|]+/g, " ").trim() || "bid"} - order list.xlsx`,
    );
  };
  const printOrderList = () => {
    const w = window.open("", "_blank", "width=900,height=700");
    if (!w) {
      toast.error("Allow pop-ups to print the order list");
      return;
    }
    w.document.write(orderListHtml(orderList, orderHeader()));
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
  };
  const [pullQty, setPullQty] = useState<Record<string, string>>({});
  const [pulling, setPulling] = useState<string | null>(null);
  const pullKey = (l: OrderLine) =>
    l.cell ? `${l.cell.screen_id}|${l.cell.row_label}|${l.cell.price_col}` : l.name;
  const recordPull = async (l: OrderLine, reason: "consumed" | "released", qty: number) => {
    if (!l.cell || !bidId || qty <= 0) return;
    setPulling(pullKey(l));
    try {
      await addMoveFn({
        data: {
          screen_id: l.cell.screen_id,
          row_label: l.cell.row_label,
          price_col: l.cell.price_col,
          qty,
          reason,
          bid_id: bidId,
          note:
            reason === "consumed"
              ? "Pulled on the bid's Order list"
              : "Returned from the bid's Order list",
        },
      });
      toast.success(
        reason === "consumed"
          ? `Pulled ${describeOrderQty(l, qty)} from stock for this bid`
          : `Returned ${describeOrderQty(l, qty)} to stock`,
      );
      setPullQty((p) => ({ ...p, [pullKey(l)]: "" }));
      void qc.invalidateQueries({ queryKey: ["inventory-stock"] });
      void qc.invalidateQueries({ queryKey: ["inventory-movements"] });
      void qc.invalidateQueries({ queryKey: ["bid-pulls", bidId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not record that");
    } finally {
      setPulling(null);
    }
  };

  const editSection = (i: number, patch: Partial<BidSectionInput>) =>
    setSections((prev) => prev.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  // Legacy-style stepped workflow: one screen per tab with Previous / Next, like the
  // Bid-Advantage ribbon. Steps stay mounted (hidden) so nothing is lost when switching.
  const goStep = (i: number) => {
    setStep(Math.min(STEPS.length - 1, Math.max(0, i)));
    window.scrollTo(0, 0);
  };
  // On a phone the steps are one row that slides sideways (the bar that stays at the top): the
  // step being shown is slid into sight, so the row always says where you are.
  useEffect(() => {
    const strip = document.querySelector<HTMLElement>("[data-bid-steps]");
    const tab = strip?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!strip || !tab || strip.scrollWidth <= strip.clientWidth) return;
    const left = tab.offsetLeft - strip.offsetLeft;
    strip.scrollTo({ left: Math.max(0, left - (strip.clientWidth - tab.offsetWidth) / 2) });
  }, [step]);
  const stepCount = (key: string): number | null => {
    switch (key) {
      case "sections":
        return sections.length;
      case "underlayment":
        return sections.filter((s) => (s.layers?.length ?? 0) > 0 || s.underlaymentBoard).length;
      case "parapets":
        return parapets.length;
      case "curbs":
        return curbs.length;
      case "accessories":
        return accessories.length;
      case "metals":
        return metals.length + (result?.metalsScreen?.lines.length ?? 0);
      case "tearoff":
        return sections.filter((s) => s.tearOff).length;
      case "nondl":
        return nonDlLines.length + (result?.nonDl?.lines.length ?? 0);
      default:
        return null;
    }
  };

  /** Save the bid (create on first save). Resolves true on success, false when the save failed. */
  /** The unusual-number warnings on the bid as it stands (owner, Oct 7). */
  const sanityWarnings = bidSanityWarnings(sanityFactsFromSaved(saved, result?.r ?? null));
  const handleSave = async (opts?: {
    /** Save anyway: wave the listed warnings through and remember them on the bid. */
    acknowledge?: SanityWarning[];
    /** What to do after a save that the warning dialog interrupted. */
    after?: () => void;
    /** Called when the warning dialog opens instead of saving (the answer comes later). */
    onPrompt?: () => void;
  }): Promise<boolean> => {
    if (readOnly) {
      toast.error(`Read only: ${bidLock.holder?.name ?? "another user"} is editing this bid.`);
      return false;
    }
    // The bid due date (owner, Oct 12): a new bid needs one before its first save; an existing
    // bid may change it any time and clear it only once won / lost. The same rule runs on the
    // server (saveBid); here it is said plainly and the box is ringed and focused.
    // The customer first (owner, Oct 26: "bids should be required to have a customer"): the
    // same rule runs on the server (saveBid); here the picker is ringed and Setup shown.
    const customerProblem = bidCustomerProblem({
      accountId: linkedAccountId,
      storedAccountId: null,
    });
    if (customerProblem) {
      setCustomerMissing(true);
      toast.error(customerProblem);
      goStep(0);
      window.setTimeout(() => {
        const el = document.getElementById("bid-customer");
        el?.scrollIntoView({ block: "center" });
        el?.focus();
      }, 50);
      return false;
    }
    const dueProblem = bidDueDateProblem({
      isNew: !bidId,
      dueDate: bidDueDate || null,
      status: bidStatus,
      hadDueDate: !!loadedBid?.due_date,
    });
    if (dueProblem) {
      setDueDateMissing(true);
      toast.error(dueProblem);
      dueDateRef.current?.scrollIntoView({ block: "center" });
      dueDateRef.current?.focus();
      return false;
    }
    // Unusual numbers: ask first; "Save anyway" comes back here with them acknowledged.
    let ack = sanityAcknowledged;
    if (opts?.acknowledge) {
      ack = acknowledgeAll(sanityAcknowledged, [...sanityWarnings, ...opts.acknowledge]);
      setSanityAcknowledged(ack);
    } else {
      const open = unacknowledged(sanityWarnings, sanityAcknowledged);
      if (open.length) {
        setSanityPrompt({ warnings: open, after: opts?.after });
        opts?.onPrompt?.();
        return false;
      }
    }
    setSaving(true);
    // Was the bid Won as last saved? A save that makes it Won (a new bid saved as Won, or a
    // status whose own save failed) offers the project's other bids as Unused afterwards.
    const wasWonBeforeSave = !!bidId && lastSavedHeader.current?.status === "won";
    // Send the link only when it changed here (see linkDirty). Cleared now so a pick made while
    // this save is in flight marks it again; restored if the save fails.
    const sendLink = linkDirty.current;
    linkDirty.current = false;
    try {
      const grandTotal = result?.r.money.grandTotal ?? 0;
      // First save freezes the current pricing & labor into the bid; later saves keep the
      // existing snapshot untouched (only "Update pricing & labor" replaces it).
      const snap =
        snapshot ??
        (liveAdmin
          ? { admin: liveAdmin, warranty: liveWarrantyData ?? null, asOf: new Date().toISOString() }
          : null);
      const payload: SavedBidState = {
        ...saved,
        ...(ack.length ? { sanityAcknowledged: ack } : {}),
        ...(snap
          ? {
              adminSnapshot: snap.admin,
              ...(snap.warranty ? { warrantySnapshot: snap.warranty } : {}),
              pricingAsOf: snap.asOf,
            }
          : {}),
      };
      const row = await saveBidFn({
        data: {
          ...(bidId ? { id: bidId } : {}),
          ...(bidId && loadedUpdatedAt.current ? { expectUpdatedAt: loadedUpdatedAt.current } : {}),
          sessionKey: bidLock.sessionKey,
          name: bidName.trim() || "Untitled bid",
          data: payload as unknown as Record<string, unknown>,
          grandTotal,
          // The money figures the Margin report reads for a won bid (owner, Oct 21; lib/
          // bid-figures.ts): the browser's engine result, stored at every save.
          figures: result ? bidFigures(result.r) : null,
          // The header — status with its lost reason and won day, due date (the server refuses
          // a new bid without one), folder (owner, Oct 13; null = unfiled), reminder (null
          // clears the date and the note): all of it on a new bid, else only what changed in
          // this tab since it loaded the row, so a change made elsewhere meanwhile (a folder
          // move from the Bids list; owner, Oct 26, Somerset Career Center) is kept, not put
          // back (lib/bid-header-patch.ts).
          ...bidHeaderPatch(bidId ? loadedHeader.current : null, tabHeader),
          ...(linkedBuildingId ? { buildingId: linkedBuildingId } : {}),
          ...(linkedTakeoffId ? { takeoffId: linkedTakeoffId } : {}),
          // Only a link changed in this session is sent (null unlinks); absent = left as is.
          ...(sendLink
            ? { accountId: linkedAccountId, siteId: linkedAccountId ? linkedSiteId : null }
            : {}),
        },
      });
      qc.invalidateQueries({ queryKey: ["bids"] });
      qc.invalidateQueries({ queryKey: ["bid-folders"] });
      // Draft bids sit on Work Overview by due date (owner, Oct 12).
      qc.invalidateQueries({ queryKey: ["my-work"] });
      // The row as saved: a header field changed elsewhere since this tab opened the bid was
      // kept (bidHeaderPatch); it is shown here and said in the toast.
      const kept = row ? keptElsewhere(tabHeader, bidHeaderOfRow(row)) : [];
      // A bid saved with no job name comes back named after its customer (bid-name.ts; owner,
      // Nov 9): the tab adopts the name, so the next save does not read as unsaved.
      const renamed = !!row && row.name !== (bidName.trim() || UNTITLED_BID);
      if (row && renamed) setBidName(row.name);
      toast.success(
        row && renamed
          ? `${savedToastText(kept)} — named "${row.name}" after the customer`
          : savedToastText(kept),
      );
      // Nov 30, 2026: a status saved with the bid left a Roof Care request's opportunity alone.
      sayOpportunityKept(row);
      // Dec 2, 2026: this save made the bid Won, so its project's other bids are offered as
      // Unused (the one popup, components/bid-siblings-offer.tsx).
      if (row && asBidStatus(row.status) === "won" && !wasWonBeforeSave) others.offer(row.id);
      setDueDateMissing(false);
      if (row?.updated_at) loadedUpdatedAt.current = row.updated_at;
      // The saved row into the bid's own cache (reopening it in this tab shows this save).
      if (row) qc.setQueryData(["bid", row.id], row);
      if (row) {
        const h = bidHeaderOfRow(row);
        loadedHeader.current = h;
        if (kept.length) {
          setBidStatus(h.status);
          setLostReason(h.lostReason);
          setWonOnDay(h.wonOn);
          setBidDueDate(h.dueDate);
          setBidFolder(h.folder);
          setBidReminderOn(h.reminderOn);
          setBidReminderNote(h.reminderNote);
        }
      }
      // What was sent: `saved` as this render has it plus the numbers just waved through (the
      // state takes them a render later; without this the bid read "Unsaved changes" straight
      // after "Save anyway", until a second Save).
      lastSavedBody.current = bodyJsonOf(row?.name ?? bidName, savedWithAcknowledged(saved, ack));
      lastSavedHeader.current = row && kept.length ? bidHeaderOfRow(row) : tabHeader;
      dirtyRef.current = false;
      // Saved: the unsaved draft in the browser has nothing left to keep.
      dropDraft();
      if (!snapshot && snap) setSnapshot(snap);
      // The chain line under the Status select reads the bid's status (owner, Nov 13).
      void qc.invalidateQueries({ queryKey: ["work-chain"] });
      if (row && !bidId) {
        setBidId(row.id);
        hydratedFor.current = row.id;
        // (A new bid restored from its unsaved draft remembers what it was started from.)
        const oppId = search.opportunity ?? draftLinks.current.opportunity;
        const inspId = search.inspection ?? draftLinks.current.inspection;
        if (oppId) linkOpportunity(oppId, row.id);
        if (inspId) linkInspection(inspId, row.id);
        // The takeoff that built this bid is linked to it, and so locked.
        if (linkedTakeoffId) lockTakeoff(linkedTakeoffId, row.id, row.name);
        void navigate({ to: "/estimate", search: { bid: row.id }, replace: true });
      } else if (row && takeoffToLock.current?.bidId === row.id)
        lockTakeoff(takeoffToLock.current.takeoffId, row.id, row.name);
      return true;
    } catch (e) {
      if (sendLink) linkDirty.current = true;
      toast.error(e instanceof Error ? e.message : "Save failed");
      // Deleted while it was open here: read the row again so the banner with Restore shows
      // (Dec 2, 2026). What is on the page stays: the same bid is never loaded twice.
      if (isBidDeletedMessage(e instanceof Error ? e.message : null)) void refetchBid();
      return false;
    } finally {
      setSaving(false);
    }
  };
  // The opportunity this bid was started from gets its bid_id (opportunities.functions.ts
  // linkBid). Best effort: the bid is saved either way; a failure is said, not swallowed.
  const linkOpportunity = (opportunityId: string, newBidId: string) => {
    linkBidFn({ data: { opportunityId, bidId: newBidId } })
      .then((r) => {
        sayOpportunityKept(r);
        // "From opportunity: …" shows at once (audit, Nov 4: the saved row was read before the
        // link was written, so the line waited for the bid to be reopened).
        setLinkedOppId(opportunityId);
        void qc.invalidateQueries({ queryKey: ["opportunity", opportunityId] });
        void qc.invalidateQueries({ queryKey: ["opportunities"] });
        void qc.invalidateQueries({ queryKey: ["work-chain"] });
      })
      .catch((e: unknown) =>
        toast.error(
          `The bid is saved, but it could not be linked to the opportunity: ${e instanceof Error ? e.message : String(e)}`,
        ),
      );
  };
  // The inspection ticket this bid was started from gets the link and its outcome
  // (service-inspection.functions.ts linkBidToInspection). Best effort, as the opportunity's.
  const linkInspection = (inspectionId: string, newBidId: string) => {
    linkInspectionFn({ data: { inspectionId, bidId: newBidId } })
      .then((r) => {
        setLinkedInspectionId(inspectionId);
        void qc.invalidateQueries({ queryKey: ["service-source-inspection", inspectionId] });
        void qc.invalidateQueries({ queryKey: ["service-job", inspectionId] });
        void qc.invalidateQueries({ queryKey: ["bids"] });
        void qc.invalidateQueries({ queryKey: ["work-chain"] });
        // The inspection came from an opportunity (owner, Nov 13): the bid took it as the link
        // was written, and drives it from here like a bid started from the opportunity.
        if (r.opportunity_id) {
          setLinkedOppId(r.opportunity_id);
          void qc.invalidateQueries({ queryKey: ["opportunity", r.opportunity_id] });
          void qc.invalidateQueries({ queryKey: ["opportunity-events", r.opportunity_id] });
          void qc.invalidateQueries({ queryKey: ["opportunities"] });
        }
        sayOpportunityKept(r);
        if (r.opportunity_error)
          toast.error(
            `The bid is saved and linked, but its opportunity's status did not change: ${r.opportunity_error}`,
          );
      })
      .catch((e: unknown) =>
        toast.error(
          `The bid is saved, but it could not be linked to the inspection: ${e instanceof Error ? e.message : String(e)}`,
        ),
      );
  };
  // "Save and leave" on the leave dialog: saved, the navigation goes on; the unusual-numbers
  // dialog answers for it later (after / stayHere); any other failure keeps the user here.
  const saveAndLeave = async () => {
    if (blocker.status !== "blocked") return;
    setLeaving(true);
    let prompted = false;
    const ok = await handleSave({
      after: () => blocker.proceed(),
      onPrompt: () => {
        prompted = true;
      },
    });
    if (ok) blocker.proceed();
    else if (!prompted) stayHere();
  };

  // Estimate Review figures (legacy "Export To Excel"): the same figures as the Bid-total panel.
  // Shared by the CSV export and the Bid summary PDF so the two cannot disagree.
  const reviewData = (): ReviewData | null => {
    if (!result) return null;
    const d = result.r.money.dTotals;
    return {
      bidName: bidName.trim() || "Untitled bid",
      statusLabel: STATUS_LABELS[bidStatus],
      membraneMaterial:
        (d[0] ?? 0) -
        accessoryTotal -
        result.parapetMaterial -
        result.curbMaterial -
        result.metalsMaterial -
        result.adhesiveMaterial,
      parapetMaterial: result.parapetMaterial,
      curbMaterial: result.curbMaterial,
      metalsMaterial: result.metalsMaterial,
      metalsTypedPrices: metalsTypedCount(result.metalsScreen),
      adhesiveMaterial: result.adhesiveMaterial,
      accessoryMaterial: accessoryTotal,
      underlaymentMaterial: d[6] ?? 0,
      otherMaterial: d[7] ?? 0,
      // Applied discounts only (d[4]−d[0]); d[1..3] are candidates computed regardless of toggles.
      discounts: (d[4] ?? 0) - (d[0] ?? 0),
      warrantyCost: d[5] ?? 0,
      shipping: d[9] ?? 0,
      laborCost: result.r.laborSubtotal1,
      subsServices: result.r.laborSubtotal2,
      subtotal1: result.r.money.subtotal1,
      markupLabel: MARKUP_LABELS[markupMode],
      markupValue: result.r.money.markupValue,
      subtotal2: result.r.money.subtotal2,
      commissionValue: result.r.money.commissionValue,
      perDiemCharge: perDiemInMarkup ? 0 : (d[17] ?? 0),
      salesTaxValue: result.r.money.taxCharged,
      grandTotal: result.r.money.grandTotal,
      installHours: result.r.installHours,
      setupHours: result.r.setupHours,
      inspectionHours: result.r.inspectionHours,
      tearOffHours: result.r.tearOffLaborHours,
      accessoryHours: accessoryLaborHours,
      parapetHours: result.r.parapetLaborHours,
      curbHours: result.r.curbLaborHours,
      underlaymentHours: result.r.underlaymentLaborHours,
      ownRateHours: result.ownRateHours,
      totalManDays: result.r.money.totalManDays,
      disposalUnits: result.r.disposalUnits,
      roofSqFt: sections.reduce((sum, s) => sum + s.length * s.width, 0),
      membraneSqFt: result.r.sqFtTotalMembrane,
    };
  };
  /** Browser download of generated bytes/text (Blob → object URL → click). */
  const downloadFile = (blob: Blob, suffix: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(bidName.trim() || "estimate").replace(/[^\w.-]+/g, "_")}-${suffix}`;
    a.click();
    // Revoke after the click has handed the URL to the download (immediate revoke can cancel
    // larger files in some browsers).
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  // Estimate Review export as a CSV the spreadsheet apps open directly.
  const exportReview = () => {
    const data = reviewData();
    if (!data) return;
    // UTF-8 BOM so Excel opens it with the right encoding.
    downloadFile(
      new Blob(["﻿" + toCsv(buildReviewRows(data))], { type: "text/csv;charset=utf-8" }),
      "review.csv",
    );
  };
  // Bid summary PDF: a screenshot of every estimator step exactly as it shows on screen, one
  // step per landscape page (bid-summary-shots.ts). Walks the steps (all stay mounted, only one
  // is displayed), captures each panel, then puts the user back on their step.
  const [summaryBusy, setSummaryBusy] = useState(false);
  const exportSummary = async () => {
    if (!result || summaryBusy) return;
    setSummaryBusy(true);
    const startStep = step;
    const startScroll = window.scrollY;
    const errText = (e: unknown) => (e instanceof Error ? e.message : String(e ?? "unknown error"));
    try {
      const { capturePanel, renderShotsPdf, waitForPanel } =
        await import("@/lib/bid-summary-shots");
      const steps: Parameters<typeof renderShotsPdf>[0]["steps"] = [];
      // The PDF is paper: the panels are captured in light mode whatever theme is showing (dark
      // mode, Oct 2); the theme comes back when the captures are done.
      await withLightTheme(document.documentElement, async () => {
        for (const [i, s] of STEPS.entries()) {
          try {
            goStep(i);
            const panel = await waitForPanel(`[data-bid-step="${s.key}"]`);
            steps.push({ label: s.label, shot: await capturePanel(panel) });
          } catch (e) {
            // Keep going: the step gets a page saying why, and the failure is announced below.
            steps.push({ label: s.label, shot: null, note: errText(e) });
          }
        }
      });
      const bytes = await renderShotsPdf({
        title: bidName.trim() || "Untitled bid",
        subtitle: [
          customer.name,
          [customer.projectAddress, customer.jobCityStZip].filter(Boolean).join(", "),
          STATUS_LABELS[bidStatus],
        ]
          .map((v) => (v ?? "").trim())
          .filter(Boolean)
          .join("  ·  "),
        grandTotal: money(result.r.money.grandTotal),
        exportedAt: new Date().toLocaleDateString("en-US", {
          year: "numeric",
          month: "short",
          day: "numeric",
        }),
        steps,
      });
      downloadFile(new Blob([bytes as BlobPart], { type: "application/pdf" }), "summary.pdf");
      const failed = steps.filter((s) => !s.shot);
      if (failed.length)
        toast.error(
          `Bid summary: ${failed.length} step${failed.length === 1 ? "" : "s"} could not be captured (${failed
            .map((s) => `${s.label}: ${s.note}`)
            .join("; ")}). Those pages say so in the PDF.`,
        );
    } catch (e) {
      // Owner rule: failures are announced, never swallowed.
      toast.error(`Bid summary PDF failed: ${errText(e)}`);
    } finally {
      // Always put the user back on the step (and scroll position) they started from.
      goStep(startStep);
      setSummaryBusy(false);
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, startScroll)));
    }
  };
  /** The Export button's menu (Bid-total panel and the Review step's footer). */
  const exportMenu = (props: { className?: string; size?: "sm" | "icon"; iconOnly?: boolean }) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size={props.size}
          className={props.className}
          disabled={!result}
          aria-label="Export"
          title="Export the estimate review (CSV) or a bid summary (PDF)"
        >
          <Download className={props.iconOnly ? "h-4 w-4" : "mr-2 h-4 w-4"} />
          {!props.iconOnly && "Export"}
          {!props.iconOnly && <ChevronDown className="ml-1 h-3.5 w-3.5 opacity-70" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={exportReview}>Estimate review (CSV)</DropdownMenuItem>
        <DropdownMenuItem disabled={summaryBusy} onSelect={() => void exportSummary()}>
          {summaryBusy ? "Building bid summary…" : "Bid summary (PDF)"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  if (isLoading && !snapshot)
    return <p className="text-sm text-muted-foreground">Loading pricing & labor…</p>;
  if (!admin) return <p className="text-sm text-muted-foreground">Could not load engine data.</p>;

  return (
    <div
      className={`grid gap-6 pb-16 lg:pb-0 ${
        bidTotalOpen ? "lg:grid-cols-[1fr_320px]" : "lg:grid-cols-[1fr_220px]"
      }`}
    >
      <div className="space-y-6">
        {readOnly && bidLock.holder && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 rounded-md border border-orange-600 bg-orange-500 px-4 py-3 text-sm font-semibold text-white shadow-sm"
          >
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              Read only mode: {bidLock.holder.name} is currently editing this bid
              {bidLock.holder.userId === session?.user.id ? " in another window" : ""}.
            </span>
            <span className="font-normal text-orange-50">
              You can look but not change anything — editing unlocks here automatically once they
              leave.
            </span>
          </div>
        )}
        {combineInfo && (
          <div
            role="status"
            className="space-y-1 rounded-md border border-amber-500 bg-amber-50 p-3 text-sm dark:bg-amber-300/10"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold">Bid Combiner</p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCombineInfo(undefined)}
                title="Remove this notice from the bid"
              >
                Dismiss
              </Button>
            </div>
            {combineWarningLines(combineInfo).map((line) => (
              <p key={line}>{line}</p>
            ))}
            {combineInfo.conflicts.length > 0 && (
              <ul className="list-disc pl-5 text-xs">
                {combineInfo.conflicts.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {takeoffInfo && (
          <div className="space-y-1 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold">From Takeoff</p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setTakeoffInfo(undefined)}
                title="Remove this notice from the bid"
              >
                Dismiss
              </Button>
            </div>
            <p>{takeoffInfo.summary}</p>
            {takeoffInfo.unmapped.length > 0 ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Measured but not placed automatically — add these by hand:
                </p>
                <ul className="list-disc pl-5 text-xs">
                  {takeoffInfo.unmapped.map((u) => (
                    <li key={`${u.label}|${u.detail}`}>
                      <span className="font-medium">{u.label}</span> — {u.detail}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Everything measured has been placed.</p>
            )}
            <p className="text-xs text-muted-foreground">
              Sections drawn in Takeoff keep their measured outline; re-measure there to change
              their size.{" "}
              {/* A link of this site, not a plain address (Nov 19): a plain one loaded the page
                  anew, so a bid with unsaved changes got the browser's own "Leave site?" and
                  never the question that offers to save. */}
              <Link to="/takeoff" search={{ id: takeoffInfo.takeoffId }} className="underline">
                Open the takeoff
              </Link>
            </p>
          </div>
        )}
        {importInfo?.source === "planswift" && !importInfo.noticeDismissed && (
          <div className="space-y-1 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold">From PlanSwift</p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setImportInfo({ ...importInfo, noticeDismissed: true })}
                title="Hide this notice (the import record stays on the bid)"
              >
                Dismiss
              </Button>
            </div>
            <p>{importInfo.summary}</p>
            {importInfo.unmapped.length > 0 ? (
              <>
                <p className="text-xs text-muted-foreground">
                  On the sheet but not placed automatically — add these by hand:
                </p>
                <ul className="list-disc pl-5 text-xs">
                  {importInfo.unmapped.map((u, i) => (
                    <li key={i}>
                      <span className="font-medium">{u.label}</span> — {u.detail}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Every row has been placed.</p>
            )}
            {importInfo.warnings.length > 0 && (
              <BidNoticeList
                title="Check:"
                tone="plain"
                notices={importInfo.warnings}
                dismissed={dismissedNotices}
                onDismissed={setDismissedNotices}
                readOnly={readOnly}
              />
            )}
          </div>
        )}
        {bidLoadFailed && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-hidden />
            <div className="min-w-0 flex-1">
              <span className="font-semibold">This bid could not be loaded.</span>{" "}
              {loadBidError
                ? `${loadBidError instanceof Error ? loadBidError.message : String(loadBidError)}. `
                : "No bid with this id is visible to you. "}
              What you see below is an empty default estimate, not the saved bid — nothing here came
              from the save, and saving would create a new bid.
            </div>
            <Button size="sm" variant="outline" onClick={() => void refetchBid()}>
              Try again
            </Button>
          </div>
        )}
        {bidDeleted && (
          <div
            role="status"
            data-banner="bid-deleted"
            className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm"
          >
            <Trash2 className="h-4 w-4 shrink-0 text-destructive" aria-hidden />
            <span className="min-w-0 flex-1 font-medium">{DELETED_BID_BANNER}</span>
            <Button
              size="sm"
              variant="outline"
              data-restore="bid"
              disabled={restoringBid}
              onClick={restoreDeletedBid}
            >
              {restoringBid ? "Restoring…" : "Restore"}
            </Button>
          </div>
        )}
        {loadedBidEmpty && (
          <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm">
            <span className="font-semibold">This saved bid has no stored data.</span> What you see
            below is a fresh default estimate under its name — nothing here was loaded from the
            save. Saving will write the current inputs over the empty record.
          </div>
        )}
        <h1 className="text-2xl font-bold tracking-tight">Estimator</h1>

        {/* The steps, Save and Update stay at the top of the window while the bid is scrolled
            (owner, Nov 17: "when you scroll down to where it goes off screen it stays at the top
            so wherever you are editing you can also navigate the bid and save it"). The outer
            box is the page's own colour, so nothing shows through the tinted bar; it stops
            below the iPhone's status bar (--jbk-top-gap, lib/top-gap.ts). On a phone the steps
            are one row that slides sideways, so the bar stays two rows tall; that row is
            "width 0, at least the full width", so it fills the bar and never widens the page. */}
        <div
          className="sticky top-[var(--jbk-top-gap,0px)] z-20 rounded-md bg-background"
          data-bid-bar
        >
          <div className="flex flex-wrap items-center gap-1.5 rounded-md border bg-muted/40 p-1.5 shadow-sm">
            <div
              className="flex items-center gap-1.5 max-md:w-0 max-md:min-w-full max-md:overflow-x-auto md:contents"
              data-bid-steps
            >
              {STEPS.map((st, i) => {
                const n = stepCount(st.key);
                return (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => goStep(i)}
                    data-bid-step-tab={st.key}
                    aria-current={step === i ? "step" : undefined}
                    className={`shrink-0 whitespace-nowrap rounded-md px-4 py-2 text-base font-bold tracking-tight transition-colors ${
                      step === i
                        ? "bg-background text-foreground shadow-sm ring-1 ring-border"
                        : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
                    }`}
                  >
                    {st.label}
                    {n !== null && n > 0 ? ` (${n})` : ""}
                  </button>
                );
              })}
            </div>
            {/* Save is always in reach here (owner: no scrolling to save). */}
            {sanityWarnings.length > 0 && (
              <button
                type="button"
                className="ml-auto inline-flex items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                title={sanityWarnings.map((w) => w.title).join("\n")}
                onClick={() => setSanityPrompt({ warnings: sanityWarnings })}
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                {sanityWarnings.length} check{sanityWarnings.length === 1 ? "" : "s"}
              </button>
            )}
            <Button
              className={sanityWarnings.length > 0 ? "" : "ml-auto"}
              onClick={() => void handleSave()}
              disabled={saving || readOnly}
              title={
                readOnly
                  ? "Read only"
                  : dirty
                    ? "Unsaved changes — saves the bid and stays on this step"
                    : "Saves the bid and stays on this step"
              }
            >
              <Save className="mr-2 h-4 w-4" />
              {saving ? "Saving…" : bidId ? "Save" : "Save bid"}
              {dirty && !saving && (
                <span
                  className="ml-1 h-2 w-2 rounded-full bg-amber-400"
                  aria-label="Unsaved changes"
                />
              )}
            </Button>
            {/* Legacy frmHome.btnUpdate ("Update Pricing & Labor"): a standing button, set apart
              on the right in black; the dot marks management data newer than the bid's copy. */}
            <button
              type="button"
              onClick={() => setUpdateOpen(true)}
              disabled={readOnly}
              title={
                pricingStale
                  ? `Management pricing / labor has changed since this bid was priced${frozenAsOf ? ` (${new Date(frozenAsOf).toLocaleDateString()})` : ""}`
                  : "Update this bid from the current management data, template or formulas"
              }
              className="flex items-center gap-2 rounded-md bg-black px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-black/85 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-white/90"
            >
              <RefreshCw className="h-4 w-4" />
              Update pricing &amp; labor
              {pricingStale && (
                <span
                  className="h-2 w-2 rounded-full bg-amber-400"
                  aria-label="Management data has changed since this bid was priced"
                />
              )}
            </button>
          </div>
        </div>

        <div
          className={step === 0 ? "grid items-start gap-4 xl:grid-cols-2" : "hidden"}
          data-bid-step="setup"
          {...ro}
        >
          {/* Legacy frmHome: "Setup" panel on the left, the "Defaults" panel on the right (docs
              §17). The legacy Client and Job Site tabs are gone (owner, Nov 3: "we really don't
              need the client and job site tabs now that we have it integrated into the customers
              pages"): the bid's client and job-site fields are filled from the linked customer
              and site, and the proposal reads them from the bid as before. */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Setup</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3" data-panel="bid-info">
                <LegacyGroup title="1. General Info">
                  {/* Two columns from the sm width (owner, Nov 13): the customer, estimator,
                        status and folder down the left; the job name and the date created
                        beside the customer; and the linked customer's contact in the space that
                        was left empty. Each box names its own place, so on a phone they simply
                        follow each other, the contact last. */}
                  <div className="grid gap-3 sm:grid-cols-2" data-grid="general-info">
                    <Field
                      label="Customer Name"
                      className="sm:col-start-1 sm:row-span-2 sm:row-start-1"
                    >
                      {/* Typing sets the name as before; picking a profile links the bid. */}
                      <AccountPicker
                        id="bid-customer"
                        allowFreeText
                        value={null}
                        text={customer.name}
                        onText={(v) => setCustomer((c) => ({ ...c, name: v }))}
                        onChange={(hit) => void pickAccount(hit)}
                      />
                      {customerMissing && (
                        <p
                          className="text-[11px] font-medium text-destructive"
                          data-line="bid-customer-missing"
                        >
                          Pick the customer from the list, or choose &ldquo;Add &hellip; as a new
                          customer&rdquo; if they are not in the system.
                        </p>
                      )}
                      {accountChip}
                      {siteBox}
                    </Field>
                    <Field label="Job Name" className="sm:col-start-2 sm:row-start-1">
                      {/* A plain box (owner, Nov 3: "the job name really shouldn't search the
                            customer list … only the customer name should do that"). */}
                      <Input
                        id="bid-name"
                        value={bidName}
                        onChange={(e) => setBidName(e.target.value)}
                        // Left blank, the save names the bid after its customer (bid-name.ts;
                        // owner, Nov 9); the legacy blur handler that refused a blank title is gone.
                        placeholder="Named after the customer when saved"
                      />
                    </Field>
                    {/* Just under the job name (owner, Nov 13). */}
                    <Field label="Date Created" className="sm:col-start-2 sm:row-start-2">
                      <Input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                      />
                    </Field>
                    <Field label="Estimator's Name" className="sm:col-start-1 sm:row-start-3">
                      <PickOne
                        value={customer.estimatorName ?? ""}
                        // Roster from admin General → Estimators; a saved bid whose estimator
                        // is no longer on it keeps showing that name.
                        options={[
                          ...(estimatorNames ?? []),
                          ...(customer.estimatorName &&
                          !(estimatorNames ?? []).includes(customer.estimatorName)
                            ? [customer.estimatorName]
                            : []),
                        ]}
                        onChange={(v) => setCustomer((c) => ({ ...c, estimatorName: v }))}
                      />
                    </Field>
                    <Field label="Status" className="sm:col-start-1 sm:row-start-4">
                      <Select value={bidStatus} onValueChange={changeStatus}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {BID_STATUSES.map((st) => (
                            <SelectItem key={st} value={st}>
                              {STATUS_LABELS[st]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    {/* Owner, Oct 13 (Bid Advantage saved bids "in a file, so Bell County
                          Schools could be saved under a folder"): the folder this bid is filed
                          under on the Bids page's By folder view — a label you assign; the
                          customer's name is only suggested. Type a new one or pick one in use;
                          blank = Unfiled. */}
                    <Field label="Folder" className="sm:col-start-1 sm:row-start-5">
                      <Input
                        id="bid-folder"
                        list="bid-folder-options"
                        value={bidFolder}
                        maxLength={FOLDER_MAX}
                        placeholder={suggestFolder(customer.name) ?? UNFILED}
                        disabled={readOnly}
                        onChange={(e) => setBidFolder(e.target.value)}
                        title="Where this bid is filed on the Bids page (By folder). Blank = Unfiled."
                      />
                      <datalist id="bid-folder-options">
                        {(bidFolderNames ?? []).map((f) => (
                          <option key={f} value={f} />
                        ))}
                      </datalist>
                    </Field>
                    {/* Hidden while it is Commercial (owner, Nov 13: "its always going to be
                          commercial"); every saved bid is. The value still rides with the bid, and
                          a bid that somehow holds another type shows the box so it can be seen
                          and changed. */}
                    {buildingType !== "Commercial" && (
                      <Field label="Building Type" className="sm:col-start-1 sm:row-start-6">
                        <PickOne
                          value={buildingType}
                          options={
                            (BUILDING_TYPES as readonly string[]).includes(buildingType)
                              ? BUILDING_TYPES
                              : [buildingType, ...BUILDING_TYPES]
                          }
                          onChange={setBuildingType}
                        />
                      </Field>
                    )}
                    <BidCustomerContact
                      accountId={linkedAccountId}
                      account={linkedDetail?.account ?? null}
                      loading={!!linkedAccountId && !linkedDetail && linkedAccount.isLoading}
                      className="sm:col-start-2 sm:row-span-3 sm:row-start-3"
                    />
                  </div>
                </LegacyGroup>
                <LegacyGroup title="2. Labor &amp; Markup Setup">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                    <span>
                      Labor: <span className="font-semibold">{money(laborRate)} per hour</span>
                    </span>
                    <span>
                      Markup:{" "}
                      <span className="font-semibold">
                        {markupMode === 1
                          ? `${money(markup)} per day`
                          : markupMode === 2
                            ? `${markup}% (Gross)`
                            : `${markup}%`}
                      </span>
                    </span>
                    <Button variant="outline" size="sm" onClick={() => setShowLaborMarkup(true)}>
                      Click here to edit
                    </Button>
                  </div>
                </LegacyGroup>
                <div className="grid gap-3 sm:grid-cols-2">
                  <LegacyGroup title="3. Labor Template">
                    <PickOne
                      value={laborTemplateName || "None"}
                      options={laborTemplateOptions}
                      onChange={(v) => {
                        // Legacy cboTemplate_SelectedIndexChanged warning on an existing bid.
                        if (
                          bidId &&
                          laborTemplateName !== (v === "None" ? "" : v) &&
                          !window.confirm(
                            "Are you sure you want to change your labor template? This will override all manually entered labor settings.",
                          )
                        )
                          return;
                        applyTemplate(v === "None" ? "" : v);
                      }}
                    />
                    <p className="mt-1 text-xs text-muted-foreground">
                      Selecting a template writes its % adjustments into every item&apos;s labor
                      (sections, underlayment, tear-off, parapets, curbs, accessories, setup,
                      inspection) — edit any of them afterwards.
                    </p>
                  </LegacyGroup>
                  <LegacyGroup title="4. Estimator Commission">
                    <Field label="Commission Rate (%)">
                      <NumberField
                        step="0.1"
                        value={commission}
                        onChange={(v) => setCommission(v)}
                      />
                    </Field>
                  </LegacyGroup>
                </div>
                <LegacyGroup title="5. Tax Exempt">
                  <div className="flex flex-wrap items-end gap-4">
                    <label className="flex items-center gap-2 pb-2 text-xs">
                      <input
                        type="checkbox"
                        checked={taxExempt}
                        onChange={(e) => {
                          // Legacy chkTaxExempt_CheckedChanged: exempt → SalesTax 0 and the
                          // tax controls disabled; un-exempt → back to the company Settings.
                          const on = e.target.checked;
                          setTaxExempt(on);
                          if (on) setSalesTaxRate(0);
                          else {
                            setSalesTaxRate(null);
                            setTaxMaterialOnly(null);
                          }
                        }}
                      />
                      Tax Exempt
                    </label>
                    <Field label="Sales Tax (%)">
                      <NumberField
                        step="0.01"
                        className="w-[120px]"
                        disabled={taxExempt}
                        value={taxExempt ? 0 : Math.round(effSalesTaxRate * 100 * 10000) / 10000}
                        onChange={(v) => setSalesTaxRate(v / 100)}
                      />
                    </Field>
                    <label className="flex items-center gap-2 pb-2 text-xs">
                      <input
                        type="checkbox"
                        disabled={taxExempt}
                        checked={effTaxMaterialOnly}
                        onChange={(e) => setTaxMaterialOnly(e.target.checked)}
                      />
                      Only Tax Material
                    </label>
                    <span className="pb-2 text-xs text-muted-foreground">
                      {salesTaxRate === null && taxMaterialOnly === null
                        ? "Using Estimate Pricing › General defaults for this bid."
                        : "Bid-level override (Estimate Pricing › General is the default)."}
                    </span>
                  </div>
                </LegacyGroup>
                <LegacyGroup title="6. Notes">
                  <AutoTextarea
                    rows={3}
                    placeholder="Shown on the proposal…"
                    value={customer.notes}
                    onChange={(e) => setCustomer((c) => ({ ...c, notes: e.target.value }))}
                  />
                  {customer.perDiemChart ? (
                    <div className="mt-2">
                      <PerDiemChartEditor
                        chart={normalizePerDiemChart(customer.perDiemChart)}
                        onChange={(chart) => setCustomer((c) => ({ ...c, perDiemChart: chart }))}
                        onRemove={() =>
                          setCustomer((c) => {
                            const { perDiemChart: _drop, ...rest } = c;
                            return rest;
                          })
                        }
                        disabled={readOnly}
                      />
                      {/* Owner, Oct 7: the chart's total joins the Review's Per-Diem Charge. */}
                      <div className="mt-2 flex items-center gap-2">
                        <Switch
                          id="pd-from-chart"
                          checked={perDiemFromChart}
                          onCheckedChange={setPerDiemFromChart}
                          disabled={readOnly}
                        />
                        <Label htmlFor="pd-from-chart" className="text-xs">
                          Add the chart&apos;s total to the Per-Diem Charge on Review
                        </Label>
                      </div>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-2"
                      disabled={readOnly}
                      onClick={() =>
                        setCustomer((c) => ({ ...c, perDiemChart: emptyPerDiemChart() }))
                      }
                      title="Adds a 'Per diem based on N men N days' chart with a checklist of job costs and prices"
                    >
                      Add per diem chart
                    </Button>
                  )}
                </LegacyGroup>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="text-base">Defaults</CardTitle>
                <CardDescription>
                  Manufacturer: Duro-Last. Used when adding new roof sections / parapets /
                  underlayment; existing items keep their values unless you apply.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <LegacyGroup title="1. Deck Type">
                  <PickOne
                    value={sectionDefaults.deckType}
                    options={admin.deckOrder}
                    onChange={(v) => setSectionDefaults((p) => ({ ...p, deckType: v }))}
                  />
                </LegacyGroup>
                <LegacyGroup title="2. Wall Type">
                  <PickOne
                    value={parapetDefaults.wallType === 4 ? "Brick or Concrete" : "Wood or Metal"}
                    options={["Wood or Metal", "Brick or Concrete"]}
                    onChange={(v) => {
                      const wallType = v === "Brick or Concrete" ? 4 : 1;
                      setParapetDefaults((p) => ({ ...p, wallType }));
                      // Legacy only seeds NEW walls from this default (defaultParapet.WallType);
                      // the owner expects the bid-level wall type to re-route the existing walls'
                      // term-bar drill split too (docs §22.30), so it is applied to every wall.
                      // A wall can still be overridden on the Parapets screen afterwards.
                      if (parapets.length > 0) {
                        setParapets((prev) => prev.map((pp) => ({ ...pp, wallType })));
                        toast.info(
                          `${v} applied to ${parapets.length} parapet${parapets.length === 1 ? "" : "s"} — term bar / fascia drill split follows it.`,
                        );
                      }
                    }}
                  />
                </LegacyGroup>
              </div>
              <LegacyGroup title="3. Roof Sections Material">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Field label="Roof System">
                    <Select
                      value={roofSystem}
                      onValueChange={(v) => {
                        setRoofSystem(v);
                        // The new system's thickness list (Duro-Tech TPO 45/60/80, default 60
                        // per the owner's guide; legacy 40/50/60). Snap an invalid default.
                        const lt =
                          admin.labor[
                            `${v}|${attachment === "adhered" ? "adhesive" : "mechanical"}`
                          ] ??
                          admin.labor[`${v}|mechanical`] ??
                          admin.labor[`${v}|adhesive`];
                        const mils = Object.keys(lt?.thicknessLaborByMil ?? {})
                          .map(Number)
                          .filter((n) => n > 0);
                        const sdThickness =
                          mils.length && !mils.includes(sectionDefaults.thickness)
                            ? mils.includes(60)
                              ? 60
                              : mils[0]!
                            : sectionDefaults.thickness;
                        if (sdThickness !== sectionDefaults.thickness)
                          setSectionDefaults((p) => ({ ...p, thickness: sdThickness }));
                        // The new system's colours (owner, Oct 22: EPDM is Black or White,
                        // Black by default): the bid default and every section that follows the
                        // bid system snap a colour the system does not offer.
                        const sdColor = snapMembraneColor(v, sectionDefaults.color, colorOptions);
                        if (sdColor !== sectionDefaults.color)
                          setSectionDefaults((p) => ({ ...p, color: sdColor }));
                        setSections((prev) =>
                          prev.map((s) =>
                            s.roofSystem
                              ? s
                              : { ...s, color: snapMembraneColor(v, s.color, colorOptions) },
                          ),
                        );
                        // Sections / walls that follow the bid system move with it: snap a
                        // mil the new system does not offer (and say so).
                        snapMilsFor({
                          roofSystem: v,
                          sectionDefaults: { ...sectionDefaults, thickness: sdThickness },
                        });
                        snapSheetsFor({
                          roofSystem: v,
                          sectionDefaults: { ...sectionDefaults, thickness: sdThickness },
                        });
                        snapChainFor({
                          roofSystem: v,
                          sectionDefaults: { ...sectionDefaults, thickness: sdThickness },
                        });
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {systemOptions.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Attached With">
                    {(() => {
                      // Legacy frmHome.LoadAttachmentSystem: the system's fasteners entry plus
                      // the adhesives it has coverage rows for (Duro-Bond: fasteners only).
                      const opts = attachedWithOptions(admin, roofSystem, "roof");
                      const cur = attachedWithLabel(
                        opts,
                        attachment,
                        membraneAdhesive,
                        isDuroBondTpo(roofSystem, attachment, duroBondTpo),
                      );
                      return (
                        <PickOne
                          value={cur}
                          options={withCurrent(
                            opts.map((o) => o.label),
                            cur,
                          )}
                          onChange={(v) => {
                            const o = opts.find((x) => x.label === v);
                            if (!o) return;
                            setAttachment(o.attachment);
                            setDuroBondTpo(o.duroBondTpo === true);
                            if (o.attachment === "adhered") setMembraneAdhesive(o.adhesiveName);
                            if (o.attachment !== attachment) {
                              snapMilsFor({ attachment: o.attachment });
                              snapSheetsFor({ attachment: o.attachment });
                            }
                            // Duro-Bond TPO on or off moves the spacing between inches and plates
                            // per 4×8 (Dec 4, 2026), so the chain is snapped then too.
                            if (
                              o.attachment !== attachment ||
                              (o.duroBondTpo === true) !== duroBondTpo
                            )
                              snapChainFor({
                                attachment: o.attachment,
                                duroBondTpo: o.duroBondTpo === true,
                              });
                          }}
                        />
                      );
                    })()}
                  </Field>
                  <Field label="Type">
                    <PickOne
                      value={String(sectionDefaults.thickness)}
                      options={(() => {
                        const mils = Object.keys(admin.labor[comboKey]?.thicknessLaborByMil ?? {})
                          .map(Number)
                          .filter((n) => n > 0)
                          .sort((a, b) => a - b)
                          .map(String);
                        const base = mils.length ? mils : ["40", "50", "60"];
                        return withCurrent(base, String(sectionDefaults.thickness));
                      })()}
                      onChange={(v) => setSectionDefaults((p) => ({ ...p, thickness: Number(v) }))}
                    />
                  </Field>
                  <Field label="Color">
                    <PickOne
                      value={sectionDefaults.color}
                      options={withCurrent(systemColors, sectionDefaults.color)}
                      onChange={(v) => setSectionDefaults((p) => ({ ...p, color: v }))}
                    />
                  </Field>
                  <Field label="Design Table (psf)">
                    <PickOne
                      value={String(sectionDefaults.designTable ?? 60)}
                      // The tables the fastener lookup has rows for (bid system + default mil)
                      // on a mechanical bid; the full list otherwise (lib/section-chain.ts).
                      options={withCurrent(
                        (attachment === "mechanical" && LEGACY_ROOF_SYSTEM_IDS[roofSystem]
                          ? offeredDesignTables(
                              fastenerLookup,
                              LEGACY_ROOF_SYSTEM_IDS[roofSystem]!,
                              sectionDefaults.thickness,
                            )
                          : DESIGN_TABLE_OPTIONS
                        ).map(String),
                        String(sectionDefaults.designTable ?? 60),
                      )}
                      onChange={(v) => {
                        const designTable = Number(v);
                        setSectionDefaults((p) => ({ ...p, designTable }));
                        snapChainFor({ sectionDefaults: { ...sectionDefaults, designTable } });
                      }}
                    />
                  </Field>
                  <Field label="Avg Sheet Size">
                    <PickOne
                      value={sectionDefaults.sheetSizeLabel}
                      options={sheetSizeOptions}
                      onChange={(v) => setSectionDefaults((p) => ({ ...p, sheetSizeLabel: v }))}
                    />
                  </Field>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={sections.length === 0}
                    onClick={() => setConfirmApplySections(true)}
                  >
                    Apply To Existing Roof Sections
                  </Button>
                  {defaultsEnhancement && (
                    <span className="text-xs font-medium text-destructive">
                      {defaultsEnhancement}
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    Per-section perimeter &amp; enhancement lives on the Sections step.
                  </span>
                </div>
              </LegacyGroup>
              <LegacyGroup title="4. Underlayment Attached With">
                <div className="flex flex-wrap items-center gap-3">
                  {(() => {
                    // Legacy frmHome.LoadDefaultUnderlaymentAttachment (0x5bcd0): "None" first;
                    // on a Duro-Bond membrane the combo is DISABLED (the board is held by the
                    // induction plates — the Underlayment screen lists "Section Fastened w/
                    // Durobond" there); otherwise Duro-Last Fasteners, plus the insulation
                    // adhesives only when the MEMBRANE itself is adhered.
                    const isBond = sectionBond({});
                    const opts = isBond
                      ? [U_ATTACH_LABEL.none]
                      : [
                          U_ATTACH_LABEL.none,
                          U_ATTACH_LABEL.mechanical,
                          ...(attachment === "adhered" ? [U_ATTACH_LABEL.adhesive] : []),
                        ];
                    const cur = U_ATTACH_LABEL[underlaymentAttachmentDefault];
                    return (
                      <PickOne
                        value={isBond || !opts.includes(cur) ? U_ATTACH_LABEL.none : cur}
                        options={opts}
                        disabled={isBond}
                        onChange={(v) => {
                          const next = uAttachFromLabel(v);
                          setUnderlaymentAttachmentDefault(next);
                          setUAttach(next);
                        }}
                      />
                    );
                  })()}
                  <span className="text-xs text-muted-foreground">
                    (will not apply to existing underlayment)
                  </span>
                </div>
              </LegacyGroup>
              <LegacyGroup title="5. Parapets Material">
                <p className="mb-2 text-xs text-muted-foreground">
                  Parapets may run a different membrane than the roof sections. These are the
                  defaults for NEW walls (and &quot;Apply to Existing Parapets&quot;); each
                  wall&apos;s own Membrane Options on the Parapets step can still differ.
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Roof System">
                    <PickOne
                      value={parapetDefaults.roofSystem ?? roofSystem}
                      options={
                        systemOptions.includes(parapetDefaults.roofSystem ?? roofSystem)
                          ? systemOptions
                          : [parapetDefaults.roofSystem ?? roofSystem, ...systemOptions]
                      }
                      onChange={(v) => {
                        const nx = { ...parapetDefaults };
                        if (v === roofSystem) delete nx.roofSystem;
                        else nx.roofSystem = v;
                        const atts = attachmentsForSystem(v);
                        const cur = nx.attachment ?? attachment;
                        if (!atts.includes(cur)) nx.attachment = atts[0]!;
                        setParapetDefaultsSnapped(nx);
                      }}
                    />
                  </Field>
                  <Field label="Attached With">
                    {(() => {
                      // Legacy frmHome.LoadParapetAttachmentSystem: fasteners + the wall
                      // adhesives (RoofSystem.WallAdhesives) of the parapet system.
                      const opts = attachedWithOptions(
                        admin,
                        parapetDefaults.roofSystem ?? roofSystem,
                        "wall",
                      );
                      const curAtt = parapetDefaults.attachment ?? attachment;
                      const curAdh = parapetDefaults.membraneAdhesiveName ?? membraneAdhesive;
                      const cur = attachedWithLabel(opts, curAtt, curAdh);
                      return (
                        <PickOne
                          value={cur}
                          options={withCurrent(
                            opts.map((o) => o.label),
                            cur,
                          )}
                          onChange={(v) => {
                            const o = opts.find((x) => x.label === v);
                            if (!o) return;
                            const nx = { ...parapetDefaults };
                            if (o.attachment === attachment && nx.roofSystem === undefined)
                              delete nx.attachment;
                            else nx.attachment = o.attachment;
                            if (o.attachment !== "adhered" || o.adhesiveName === membraneAdhesive)
                              delete nx.membraneAdhesiveName;
                            else nx.membraneAdhesiveName = o.adhesiveName;
                            setParapetDefaultsSnapped(nx);
                          }}
                        />
                      );
                    })()}
                  </Field>
                  {/* Owner: show the actual bid value rather than "Bid default"; picking the
                      bid's own value keeps the parapets following the bid. */}
                  <Field label="Type">
                    <PickOne
                      value={String(parapetDefaults.thicknessMil ?? sectionDefaults.thickness)}
                      // The parapet system's own thickness list (Duro-Tech TPO 45/60/80 …).
                      options={withCurrent(
                        offeredMils(
                          admin,
                          parapetDefaults.roofSystem ?? roofSystem,
                          parapetDefaults.attachment ?? attachment,
                        ).map(String),
                        String(parapetDefaults.thicknessMil ?? sectionDefaults.thickness),
                      )}
                      onChange={(v) =>
                        setParapetDefaults((p) => {
                          const nx = { ...p };
                          if (Number(v) === sectionDefaults.thickness) delete nx.thicknessMil;
                          else nx.thicknessMil = Number(v);
                          return nx;
                        })
                      }
                    />
                  </Field>
                  <Field label="Color">
                    <PickOne
                      value={parapetDefaults.color ?? sectionDefaults.color}
                      options={[...new Set([sectionDefaults.color, ...systemColors])]}
                      onChange={(v) =>
                        setParapetDefaults((p) => {
                          const nx = { ...p };
                          if (v === sectionDefaults.color) delete nx.color;
                          else nx.color = v;
                          return nx;
                        })
                      }
                    />
                  </Field>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  disabled={parapets.length === 0}
                  onClick={() => {
                    // Legacy Button1_Click_1: membrane type + color onto every present parapet;
                    // owner: the Setup Deck Type and Wall Type go onto them too. The copied mil
                    // is checked against each wall's system (never a mil it does not offer).
                    const r = applyParapetDefaultsToWalls(
                      parapets,
                      {
                        parapetDefaults,
                        deckType: sectionDefaults.deckType,
                        bid: {
                          roofSystem,
                          attachment,
                          membraneAdhesiveName: membraneAdhesive,
                        },
                        inheritedMil: sections[0]?.thickness,
                      },
                      admin,
                    );
                    setParapets(r.parapets);
                    if (r.changes.length)
                      warnMilChanges("Parapet mil adjusted to each wall's roof system", r.changes);
                  }}
                >
                  Apply to Existing Parapets
                </Button>
              </LegacyGroup>
              <LegacyGroup title="6. Select Type of Warranty">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Warranty">
                    <PickOne
                      value={warrantyName || "None"}
                      options={warrantyOptions}
                      onChange={(v) => setWarrantyName(v === "None" ? "" : v)}
                    />
                  </Field>
                  <Field label="Max Expected Wind">
                    <PickOne
                      value={
                        MAX_WIND_OPTIONS.find((o) => o.band === effHighWind?.band)?.label ?? "—"
                      }
                      options={["—", ...MAX_WIND_OPTIONS.map((o) => o.label)]}
                      disabled={!effHighWind?.isHighWind}
                      onChange={(v) =>
                        setMaxWindExpected(MAX_WIND_OPTIONS.find((o) => o.label === v)?.value)
                      }
                    />
                  </Field>
                </div>
                {effHighWind?.isHighWind && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    High-wind warranty ({effHighWind.termYears} yr): the upcharge follows the Max
                    Expected Wind band and the attachment.
                  </p>
                )}
                {thinSections.length > 0 && (
                  <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                    <p>
                      This warranty requires {selectedWarranty!.reqThickness} mil membrane;{" "}
                      {thinSections.map((sec) => sec.name).join(", ")}{" "}
                      {thinSections.length === 1 ? "is" : "are"} thinner.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-1 h-7"
                      onClick={() =>
                        setSections((prev) =>
                          prev.map((sec) =>
                            sec.thickness < selectedWarranty!.reqThickness!
                              ? { ...sec, thickness: selectedWarranty!.reqThickness! }
                              : sec,
                          ),
                        )
                      }
                    >
                      Use These Thicknesses
                    </Button>
                  </div>
                )}
              </LegacyGroup>
              <div className="flex justify-end">
                <Button onClick={() => goStep(1)}>Start!</Button>
              </div>
            </CardContent>
          </Card>

          {/* Legacy frmLaborTemplate ("Edit Markup & Labor") */}
          <Dialog open={showLaborMarkup} onOpenChange={setShowLaborMarkup}>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Edit Markup &amp; Labor</DialogTitle>
              </DialogHeader>
              <p className="text-xs text-muted-foreground">
                Select an option to copy from and/or manually specify this bid&apos;s labor rate and
                markup.
              </p>
              <div className="space-y-3 text-sm">
                {(presets?.length ?? 0) > 0 && (
                  <Field label="Available Markup &amp; Labor options">
                    <Select value={presetName} onValueChange={applyPreset}>
                      <SelectTrigger>
                        <SelectValue placeholder="Copy from…" />
                      </SelectTrigger>
                      <SelectContent>
                        {(presets ?? []).map((pr) => (
                          <SelectItem key={pr.name} value={pr.name}>
                            {pr.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Hourly Labor">
                    <NumberField step="0.01" value={laborRate} onChange={(v) => setLaborRate(v)} />
                  </Field>
                  <Field label="Hours per Man Day">
                    <NumberField
                      step="0.5"
                      min={0}
                      value={hoursPerDay ?? admin.settings.hoursPerDay}
                      onChange={(v) =>
                        setHoursPerDay(v > 0 && v !== admin.settings.hoursPerDay ? v : undefined)
                      }
                    />
                  </Field>
                  <Field label="Man-Day Labor">
                    <NumberField
                      step="0.01"
                      value={Math.round(laborRate * effectiveHoursPerDay * 100) / 100}
                      onChange={(v) =>
                        effectiveHoursPerDay > 0 && setLaborRate(v / effectiveHoursPerDay)
                      }
                    />
                  </Field>
                </div>
                <div className="rounded-md border p-2">
                  <p className="mb-1 text-xs font-semibold">Markup</p>
                  <div className="space-y-1 text-xs">
                    {(
                      [
                        [0, "Percentage of Total Costs"],
                        [1, "Dollars per Man Day"],
                        [2, "Gross Profit Percentage"],
                      ] as Array<[MarkupMode, string]>
                    ).map(([m, label]) => (
                      <label key={m} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="markup-mode"
                          checked={markupMode === m}
                          onChange={() => setMarkupMode(m)}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  <div className="mt-2 flex items-end gap-3">
                    <Field label={markupMode === 1 ? "Markup ($ per man day)" : "Markup (%)"}>
                      <NumberField
                        className="w-[140px]"
                        value={markup}
                        onChange={(v) => setMarkup(v)}
                      />
                    </Field>
                    <p className="pb-2 text-xs text-muted-foreground">
                      {markupMode === 1
                        ? "Adds X dollars to the bid for each man day calculated."
                        : markupMode === 2
                          ? "Price = cost ÷ (1 − markup%)."
                          : "Price = cost × (1 + markup%)."}
                    </p>
                  </div>
                </div>
                <div className="rounded-md border p-2">
                  <p className="mb-1 text-xs font-semibold">Include prior to Markup</p>
                  <div className="flex flex-wrap gap-4 text-xs">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={commissionInMarkup}
                        onChange={(e) => setCommissionInMarkup(e.target.checked)}
                      />
                      Commission
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={perDiemInMarkup}
                        onChange={(e) => setPerDiemInMarkup(e.target.checked)}
                      />
                      Per Diem
                    </label>
                    <Field label="Per Diem ($/man-day — the Review's calculator takes a flat total)">
                      <NumberField
                        className="h-8 w-[120px]"
                        value={perDiem}
                        onChange={(v) => setPerDiem(v)}
                      />
                    </Field>
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button onClick={() => setShowLaborMarkup(false)}>Save</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Legacy Button1_Click: "Pressing OK will apply these Material Defaults to ALL
              existing Roof Sections - Roof System, Design Table, Membrane Type, Color" */}
          {/* Unusual numbers before a save (owner, Oct 7): ask, show each one, never block. */}
          <AlertDialog
            open={sanityPrompt !== null}
            onOpenChange={(o) => {
              if (o) return;
              setSanityPrompt(null);
              if (leavingRef.current) stayHere();
            }}
          >
            <AlertDialogContent className="sm:max-w-lg">
              <AlertDialogHeader>
                <AlertDialogTitle>Are these numbers right?</AlertDialogTitle>
                <AlertDialogDescription>
                  Before this bid is saved, these look unusual. Go back to fix them, or save anyway
                  — a number waved through is not asked about again unless it changes.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <ul className="max-h-[50vh] space-y-2 overflow-y-auto text-sm">
                {(sanityPrompt?.warnings ?? []).map((w) => (
                  <li
                    key={w.key}
                    className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2"
                  >
                    <p className="font-medium">{w.title}</p>
                    <p className="text-xs text-muted-foreground">{w.detail}</p>
                  </li>
                ))}
              </ul>
              <AlertDialogFooter>
                <AlertDialogCancel
                  onClick={() => {
                    setSanityPrompt(null);
                    if (leavingRef.current) stayHere();
                  }}
                >
                  Go back
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    const p = sanityPrompt;
                    setSanityPrompt(null);
                    if (!p) return;
                    void handleSave({ acknowledge: p.warnings }).then((ok) => {
                      if (ok) p.after?.();
                      else if (leavingRef.current) stayHere();
                    });
                  }}
                >
                  Save anyway
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          {/* Unsaved work kept in this browser (owner, Nov 19): never put back unasked. It has
              to be answered: until it is, nothing is written over the draft. */}
          <AlertDialog open={draftAsk.length > 0 && !readOnly}>
            <AlertDialogContent
              data-dialog="bid-draft"
              data-draft-count={draftAsk.length}
              data-draft-changed-since={draftAsk[0]?.changedSince ? "yes" : "no"}
            >
              {draftAsk.length > 1 ? (
                // More than one new bid's work waits (Nov 20): each by name, each answered.
                <>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{draftListWords(draftAsk).title}</AlertDialogTitle>
                    <AlertDialogDescription>{draftListWords(draftAsk).body}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <ul className="space-y-2">
                    {draftListWords(draftAsk).rows.map((row, i) => (
                      <li
                        key={row.key}
                        data-draft-row={i}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
                      >
                        <span className="min-w-0">
                          <span className="block font-medium break-words">{row.label}</span>
                          <span className="block text-sm text-muted-foreground">{row.when}</span>
                        </span>
                        <span className="flex gap-2">
                          <Button
                            variant="outline"
                            onClick={() => discardDraft(draftAsk[i])}
                            data-action="draft-discard"
                          >
                            {DRAFT_DISCARD}
                          </Button>
                          <Button
                            onClick={() => void restoreDraft(draftAsk[i])}
                            data-action="draft-restore"
                          >
                            {DRAFT_RESTORE}
                          </Button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {draftAsk[0] ? draftWords(draftAsk[0]).title : ""}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {draftAsk[0] ? draftWords(draftAsk[0]).body : ""}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <Button
                      variant="outline"
                      onClick={() => discardDraft()}
                      data-action="draft-discard"
                    >
                      {DRAFT_DISCARD}
                    </Button>
                    <AlertDialogAction
                      onClick={() => void restoreDraft()}
                      data-action="draft-restore"
                    >
                      {DRAFT_RESTORE}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </>
              )}
            </AlertDialogContent>
          </AlertDialog>
          {/* Leaving with unsaved changes (owner, Nov 4): save them, drop them, or stay. */}
          <AlertDialog
            open={blocker.status === "blocked" && !leaving}
            onOpenChange={(o) => !o && stayHere()}
          >
            <AlertDialogContent data-dialog="leave-bid">
              <AlertDialogHeader>
                <AlertDialogTitle>Save changes to this bid?</AlertDialogTitle>
                <AlertDialogDescription>
                  This bid has changes that are not saved. Save them before you leave, or leave
                  without saving — those changes are then lost.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel onClick={stayHere}>Stay</AlertDialogCancel>
                <Button
                  variant="outline"
                  onClick={() => {
                    // Left on purpose: the unsaved draft in the browser goes with it.
                    draftLeft.current = true;
                    dropDraft();
                    if (blocker.status === "blocked") blocker.proceed();
                  }}
                >
                  Leave without saving
                </Button>
                <AlertDialogAction
                  onClick={(e) => {
                    // Not the dialog's own close: it closes once the save has gone through.
                    e.preventDefault();
                    void saveAndLeave();
                  }}
                >
                  Save and leave
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <AlertDialog open={confirmApplySections} onOpenChange={setConfirmApplySections}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Apply To Existing Roof Sections</AlertDialogTitle>
                <AlertDialogDescription>
                  Pressing OK will apply these defaults to ALL existing Roof Sections: Deck Type,
                  Roof System, Attached With, Design Table, Membrane Type, Color — and the &quot;2.
                  Wall Type&quot; default to every existing parapet (term bar / fascia drill split).
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    // Roof System / Attached With / adhesive: clear the per-section overrides so
                    // the bid defaults apply (legacy OverwriteWithDefault); "1. Deck Type" too
                    // (owner's request; legacy leaves DeckType alone — docs §22.30). The copied
                    // mil is checked against the bid system (owner, Sep 30).
                    const bid = {
                      roofSystem,
                      attachment,
                      membraneAdhesiveName: membraneAdhesive,
                      duroBondTpo,
                    };
                    const r0 = applySectionDefaultsToSections(
                      sections,
                      sectionDefaults,
                      bid,
                      admin,
                    );
                    // The copied design table and mil then run the pull-test chain per section
                    // (owner, Oct 26; lib/section-chain.ts): table → lap → derived spacing.
                    const rc = snapBidChain(
                      { ...bid, sections: r0.sections, customSpacing },
                      admin,
                      fastenerLookup,
                    );
                    const r = { sections: rc.state.sections, changes: r0.changes };
                    setSections(r.sections);
                    if (rc.changes.length)
                      warnMilChanges(
                        "Design table / lap / spacing re-derived from the fastener lookup",
                        rc.changes,
                      );
                    // Owner's expectation (docs §22.30): the "2. Wall Type" default beside these
                    // material defaults re-routes the existing walls' drill split as well. A
                    // wall following the first section's mil is re-checked against its system.
                    const wallType = parapetDefaults.wallType;
                    const walls =
                      wallType !== undefined
                        ? parapets.map((pp) => ({ ...pp, wallType }))
                        : parapets;
                    const w = snapParapetMils(walls, bid, r.sections[0]?.thickness, admin);
                    if (parapets.length > 0 && (wallType !== undefined || w.changes.length))
                      setParapets(w.parapets);
                    const changes = [...r.changes, ...w.changes];
                    if (changes.length)
                      warnMilChanges("Membrane mil adjusted to the roof system", changes);
                  }}
                >
                  OK
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>

        <div className={step === 1 ? "space-y-6" : "hidden"} data-bid-step="sections" {...ro}>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Roof Sections</CardTitle>
              <CardDescription>
                The legacy Roof Section screen: dimensions, deck, system / attachment, sheet size or
                complexity, and the Edge Options (perimeter edges + corners, terminations, ARP, wood
                blocking) per side.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <SectionsScreen
                sections={sections}
                onChange={setSections}
                selected={selSection}
                onSelect={setSelSection}
                admin={admin}
                bidDefaults={{
                  roofSystem,
                  attachment,
                  membraneAdhesiveName: membraneAdhesive,
                  duroBondTpo,
                }}
                colorOptions={colorOptions}
                fastenerLookup={fastenerLookup}
                customSpacing={customSpacing}
                onCustomSpacing={setCustomSpacing}
                stdSizeDiscount={stdSizeDiscount}
                onStdSizeDiscount={setStdSizeDiscount}
                bidAdjustLaborPct={adjustLaborPct}
                crewRate={laborRate}
                totals={
                  result
                    ? {
                        sectionHours: result.sectionHours,
                        sectionBaseHours: result.sectionBaseHours,
                        setupHours: result.r.setupHours,
                        inspectionHours: result.r.inspectionHours,
                        roofSqFt: result.r.roofSqFootage,
                        membraneSqFt: result.r.sqFtTotalMembrane,
                      }
                    : null
                }
                newSection={() =>
                  // Legacy RoofSection ctor: seeds AdjustUnderlaymentLabor / TO_Additional from the
                  // estimate's template (AdjustLabor comes from the bid-level default). Its
                  // design table, lap and fastener spacing come from the fastener lookup at once
                  // (section-chain.ts snapNewSection; Nov 10): the 18 / 12 / 6 placeholders used
                  // to price the section until the bid was next opened, which then "re-derived"
                  // them and left the bid unsaved.
                  snapNewSection(
                    chainState(),
                    newSection({ ...sectionDefaults, ...seedSectionAdjust(templateDeltas) }),
                    admin,
                    fastenerLookup,
                  )
                }
                onGoUnderlayment={(id) => {
                  setUSel([id]);
                  goStep(2);
                }}
                onGoTearOff={() => goStep(7)}
              />
            </CardContent>
          </Card>
        </div>

        {/* Legacy Underlayment / Insulation screen: select sections, configure a layer, apply. */}
        <div className={step === 2 ? "space-y-6" : "hidden"} data-bid-step="underlayment" {...ro}>
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">Underlayment / Insulation</CardTitle>
              <div className="flex items-center gap-2">
                <p className="text-xs text-muted-foreground">Select roof section(s) or:</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setUSel(sections.map((s) => s.id))}
                >
                  Select all sections
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8" title="Tick to select several sections" />
                      <TableHead>ID</TableHead>
                      <TableHead>W × L</TableHead>
                      {LAYER_SLOTS.map((li) => (
                        <TableHead key={li}>Layer {li + 1} : Attachment</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sections.map((s) => {
                      const sLayers = sectionLayers(s);
                      const sel = uSel.includes(s.id);
                      return (
                        <TableRow
                          key={s.id}
                          // One click moves the selection to this section (legacy grid click);
                          // the checkbox adds/removes it for a multi-section apply.
                          onClick={() => setUSel([s.id])}
                          className={sel ? "cursor-pointer bg-primary/15" : "cursor-pointer"}
                        >
                          <TableCell className="w-8" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              className="h-4 w-4 align-middle"
                              checked={sel}
                              aria-label={`Select ${s.name}`}
                              onChange={() =>
                                setUSel((prev) =>
                                  prev.includes(s.id)
                                    ? prev.filter((x) => x !== s.id)
                                    : [...prev, s.id],
                                )
                              }
                            />
                          </TableCell>
                          <TableCell className="font-medium">{s.name}</TableCell>
                          <TableCell className="tabular-nums">
                            {s.width}x{s.length}
                          </TableCell>
                          {LAYER_SLOTS.map((li) => {
                            const l = sLayers[li];
                            return (
                              <TableCell key={li} className="whitespace-nowrap text-xs">
                                {l
                                  ? l.quote
                                    ? `${l.board} : quote “${l.quote.name}”`
                                    : `${l.board} : ${(() => {
                                        const att = effectiveLayerAttachment(l, sectionBond(s));
                                        return att === "mechanical"
                                          ? "Mech"
                                          : att === "durobond"
                                            ? "Duro-Bond"
                                            : att === "none"
                                              ? "None"
                                              : l.adhesiveName || "Adhesive";
                                      })()}`
                                  : "None : None"}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-4 text-xs">
                <span>
                  Sq Ft to cover:{" "}
                  <span className="font-semibold tabular-nums">
                    {sections
                      .filter((s) => uSel.includes(s.id))
                      .reduce((sum, s) => sum + s.length * s.width, 0)
                      .toLocaleString()}
                  </span>
                </span>
                <button
                  type="button"
                  className="font-medium text-primary underline underline-offset-2"
                  disabled={uSel.length === 0}
                  onClick={() => {
                    const first = sections.find((x) => uSel.includes(x.id));
                    setULaborPct(first?.adjustUnderlaymentLaborPct ?? templateDeltas.underlayment);
                    setULaborOpen(true);
                  }}
                  title="Calculated underlayment hours of the selected sections after their labor adjustment (100% = as calculated). Click to change the hours or the percent."
                >
                  Adjustable Labor for selected Roof Sections:{" "}
                  <span className="tabular-nums">{uSelLabor.adjusted.toFixed(2)} h</span>
                  {uSelLabor.suffix}
                </button>
                <span title="Quote labor hours of the selected sections (never adjusted; a shared quote counts once)">
                  Quote labor for selected Roof Sections:{" "}
                  <span className="font-semibold tabular-nums">{uSelLabor.quote.toFixed(2)}</span>
                </span>
                <span>
                  Man hours (bid):{" "}
                  <span className="font-semibold tabular-nums">
                    {(result?.r.underlaymentLaborHours ?? 0).toFixed(2)}
                  </span>
                </span>
                <span>
                  Labor cost:{" "}
                  <span className="font-semibold tabular-nums">
                    {money((result?.r.underlaymentLaborHours ?? 0) * laborRate)}
                  </span>
                </span>
              </div>

              {/* Legacy frmLaborPopUp for the Underlayment screen: AdjustUnderlaymentLabor on the
                  selected sections (the template writes the same field; quote labor is never
                  adjusted). */}
              <LaborAdjustDialog
                open={uLaborOpen}
                onOpenChange={setULaborOpen}
                title="Underlayment Labor Adjustment"
                scope={`${sections.filter((x) => uSel.includes(x.id)).length} selected section(s)`}
                note="Quote labor is never adjusted."
                baseHours={uSelLabor.base}
                differing={uSelLabor.differing}
                pct={uLaborPct}
                onPct={setULaborPct}
                templateDefault={{
                  pct: templateDeltas.underlayment,
                  onUse: () => {
                    setSections((prev) =>
                      prev.map((x) =>
                        uSel.includes(x.id)
                          ? { ...x, adjustUnderlaymentLaborPct: templateDeltas.underlayment }
                          : x,
                      ),
                    );
                    setULaborOpen(false);
                  },
                }}
                onFinish={() => {
                  setSections((prev) =>
                    prev.map((x) =>
                      uSel.includes(x.id) ? { ...x, adjustUnderlaymentLaborPct: uLaborPct } : x,
                    ),
                  );
                  setULaborOpen(false);
                }}
              />

              <div className="grid items-start gap-4 lg:grid-cols-2">
                {/* Layer tabs + stack visual (legacy bottom-left) */}
                <div className="rounded-md border">
                  <div className="flex border-b">
                    {LAYER_SLOTS.map((n) => {
                      // Legacy tab: the layer's board glyph + "Layer n"; "Add Layer n" when empty.
                      const tabSec = sections.find((s) => uSel.includes(s.id)) ?? sections[0];
                      const tl = tabSec ? sectionLayers(tabSec)[n] : undefined;
                      return (
                        <button
                          key={n}
                          type="button"
                          onClick={() => selectLayerTab(n)}
                          className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium ${
                            uTab === n
                              ? "border-b-2 border-primary text-primary"
                              : "text-muted-foreground"
                          }`}
                        >
                          {tl && (
                            <TileGlyph
                              tile={admin.underlaymentGroups?.groupIdByBoard?.[tl.board]}
                              className="h-4 w-8 shrink-0"
                            />
                          )}
                          {tl ? `Layer ${n + 1}` : `Add Layer ${n + 1}`}
                        </button>
                      );
                    })}
                  </div>
                  <div className="p-4">
                    {(() => {
                      const stackSec = sections.find((s) => uSel.includes(s.id)) ?? sections[0];
                      const stackLayers = stackSec ? sectionLayers(stackSec) : [];
                      return (
                        <div className="space-y-2">
                          <LayerStack
                            slotsTopDown={LAYER_SLOTS_TOP_DOWN}
                            layers={stackLayers}
                            selected={uTab}
                            onSelect={selectLayerTab}
                            deckLabel={stackSec ? `Deck (${stackSec.deckType})` : "Deck"}
                            attachmentOf={(l) =>
                              effectiveLayerAttachment(l, sectionBond(stackSec ?? {}))
                            }
                            tileOf={(board) => admin.underlaymentGroups?.groupIdByBoard?.[board]}
                            quoteText={(l) =>
                              l.quote
                                ? `“${l.quote.name}” — ${money(
                                    l.quote.pieceMode
                                      ? (l.quote.pieces ?? 0) * (l.quote.costPerPiece ?? 0)
                                      : (l.quote.lumpSum ?? 0),
                                  )} + ${l.quote.laborAmount ?? 0}${l.quote.laborInDays ? "d" : "h"} labor`
                                : null
                            }
                          />
                          <p className="pt-1 text-center text-[11px] text-muted-foreground">
                            {stackSec ? `Showing ${stackSec.name}` : "Add a section first"}
                          </p>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Insulation type + attachment (legacy bottom-right): parent tiles → that
                    parent's board options, mirroring the legacy Select Insulation Type panel. */}
                <div className="space-y-3 rounded-md border p-4">
                  <p className="text-xs font-semibold">Select insulation type</p>
                  {(() => {
                    const ug = admin.underlaymentGroups;
                    if (!ug || ug.groups.length === 0) {
                      // Older admin snapshot without the grouping tables: keep the flat list.
                      return (
                        <div className="flex flex-wrap gap-2">
                          {boardOptions.map((b) => (
                            <button
                              key={b}
                              type="button"
                              onClick={() => setUBoard(b)}
                              className={`rounded-md border px-2.5 py-2 text-xs ${
                                uBoard === b
                                  ? "border-primary bg-primary/10 font-medium"
                                  : "hover:bg-muted"
                              }`}
                            >
                              {b}
                            </button>
                          ))}
                        </div>
                      );
                    }
                    // Priced boards the mapping doesn't know (admin-added later) stay reachable
                    // under a catch-all "Other" tile (id -1).
                    const ungrouped = boardOptions.filter((b) => !(b in (ug.groupIdByBoard ?? {})));
                    const groups = ungrouped.length
                      ? [...ug.groups, { id: -1, name: "Other", boards: ungrouped }]
                      : ug.groups;
                    const activeGroup =
                      uGroup ??
                      (uBoard ? (ug.groupIdByBoard?.[uBoard] ?? -1) : undefined) ??
                      groups[0]!.id;
                    const boards = groups.find((g) => g.id === activeGroup)?.boards ?? [];
                    return (
                      <>
                        <div className="flex flex-wrap gap-2">
                          {groups.map((g) => (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => {
                                setUGroup(g.id);
                                if (uBoard && (ug.groupIdByBoard?.[uBoard] ?? -1) !== g.id)
                                  setUBoard("");
                              }}
                              className={`rounded-md border px-3 py-2 text-xs ${
                                activeGroup === g.id
                                  ? "border-primary bg-primary/10 font-semibold"
                                  : "hover:bg-muted"
                              }`}
                            >
                              {g.name}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-2 border-t pt-2">
                          {boards.map((b) =>
                            ug.needQuoteByBoard?.[b] ? (
                              // Legacy NeedQuote entry: opens the quote dialog (docs §10.5).
                              <button
                                key={b}
                                type="button"
                                onClick={() => openQuoteDialog(b)}
                                className="rounded-md border border-dashed px-2.5 py-1.5 text-xs italic hover:bg-muted"
                              >
                                {b} …
                              </button>
                            ) : (
                              <button
                                key={b}
                                type="button"
                                onClick={() => setUBoard(b)}
                                className={`rounded-md border px-2.5 py-1.5 text-xs ${
                                  uBoard === b
                                    ? "border-primary bg-primary/10 font-medium"
                                    : "hover:bg-muted"
                                }`}
                              >
                                {b}
                              </button>
                            ),
                          )}
                        </div>
                      </>
                    );
                  })()}
                  <div className="flex flex-wrap items-end gap-3 text-xs text-muted-foreground">
                    {(() => {
                      const first = sections.find((x) => uSel.includes(x.id)) ?? sections[0];
                      const cur = first ? sectionLayers(first)[uTab] : undefined;
                      if (!cur?.quote) return null;
                      const q = cur.quote;
                      const mat = q.pieceMode
                        ? (q.pieces ?? 0) * (q.costPerPiece ?? 0)
                        : (q.lumpSum ?? 0);
                      return (
                        <p className="basis-full">
                          Layer {uTab + 1} quote “{q.name}”: {money(mat)} + {q.laborAmount ?? 0}
                          {q.laborInDays ? " days" : " h"} labor{" "}
                          <button
                            type="button"
                            className="font-medium text-primary underline underline-offset-2"
                            disabled={uSel.length === 0}
                            onClick={() => openQuoteDialog(cur.board)}
                          >
                            Edit quote
                          </button>
                        </p>
                      );
                    })()}
                    <p>
                      Underlayment price per sq ft:{" "}
                      <span className="font-semibold tabular-nums">
                        {(admin.underlaymentPrices?.[uBoard] ?? 0).toFixed(2)}
                      </span>
                      {(underlaymentPriceOverrides[uBoard] ?? 0) > 0 && (
                        <span className="ml-1 text-amber-700 dark:text-amber-400">
                          (this bid: {underlaymentPriceOverrides[uBoard]!.toFixed(2)})
                        </span>
                      )}
                    </p>
                    {uBoard && (
                      <Field label="Bid $/sq ft (0 = admin price)">
                        <NumInput
                          min={0}
                          value={underlaymentPriceOverrides[uBoard] ?? 0}
                          onValue={(v) =>
                            setUnderlaymentPriceOverrides((prev) => {
                              const next = { ...prev };
                              if (v > 0) next[uBoard] = v;
                              else delete next[uBoard];
                              return next;
                            })
                          }
                        />
                      </Field>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <Field label="Select Attachment Method">
                      {(() => {
                        // Legacy LoadAttachment: a Duro-Bond section forces (and greys out) the
                        // Duro-Bond option; other systems pick from the ordinary list.
                        const picked = sections.filter((x) => uSel.includes(x.id));
                        const dbSel =
                          picked.length > 0 ? picked.some((x) => sectionBond(x)) : sectionBond({});
                        const opts = uAttachOptions(dbSel, picked.length > 1);
                        return (
                          <PickOne
                            value={dbSel ? opts[0]! : U_ATTACH_LABEL[uAttach]}
                            options={opts}
                            disabled={dbSel}
                            onChange={(v) => setUAttach(uAttachFromLabel(v))}
                          />
                        );
                      })()}
                    </Field>
                    {uAttachEffective === "durobond" && (
                      <p className="col-span-2 self-end pb-2 text-[11px] text-muted-foreground">
                        Layout labor only — the board is held by the membrane&apos;s induction
                        plates, which are counted in the Duro-Bond section labor and the Fasteners
                        screens.
                      </p>
                    )}
                    {uAttachEffective === "mechanical" && (
                      <p className="col-span-2 self-end pb-2 text-[11px] text-muted-foreground">
                        Fasteners follow the legacy rule: 5 per 4×8 board (4 per 4×4), 10 / 16 per
                        board field / perimeter when the membrane is adhered, 0.08 per sq ft for
                        slip sheets — override in Enhancement Options.
                      </p>
                    )}
                    {uAttachEffective === "none" && (
                      <p className="col-span-2 self-end pb-2 text-[11px] text-muted-foreground">
                        Layout labor only — no fasteners or adhesive.
                      </p>
                    )}
                    {uAttachEffective === "adhesive" && (
                      <>
                        <Field label="Adhesive">
                          <PickOne value={uAdh} options={adhesiveOptions} onChange={setUAdh} />
                        </Field>
                        <Field label="Attached To (derived)">
                          <p className="pt-2 text-xs">
                            {(() => {
                              const sec = sections.find((x) => uSel.includes(x.id));
                              if (!sec) return "select a section";
                              const d = deriveAdhesiveSubstrate(
                                admin,
                                sec.deckType,
                                sectionLayers(sec),
                                uTab,
                              );
                              const ok =
                                d.substrate !== undefined &&
                                !!admin.adhesiveTimes?.bySubstrate[uAdh]?.[d.substrate];
                              return d.substrate
                                ? `${d.substrate} (${d.source === "deck" ? "deck" : "layer below"})${ok ? "" : " — no coverage row for this adhesive"}`
                                : "not derivable for this deck / board";
                            })()}
                          </p>
                        </Field>
                        <Field label="Quote containers (over tapered)">
                          <NumInput min={0} value={uQAU} onValue={setUQAU} />
                        </Field>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      size="sm"
                      disabled={!uBoard || uSel.length === 0}
                      onClick={() =>
                        setSections((prev) =>
                          prev.map((s) => {
                            if (!uSel.includes(s.id)) return s;
                            const nextLayers = [...sectionLayers(s)];
                            const idx = Math.min(uTab, nextLayers.length);
                            // Duro-Bond sections always store the forced legacy option (§22.28).
                            const att: UAttach = sectionBond(s) ? "durobond" : uAttach;
                            // The form's layer over the slot's (lib/underlayment-layer.ts): a
                            // quote on the same board survives an attachment change (owner,
                            // Oct 26 — None cleared the tapered quotes); §10.7 containers are
                            // billed verbatim under adhesive over a tapered/crickets-group board.
                            nextLayers[idx] = nextLayerFromForm(nextLayers[idx], {
                              board: uBoard,
                              attachment: att,
                              adhesiveName: uAdh,
                              quoteAdhesiveUnits: uQAU,
                            });
                            return { ...s, layers: nextLayers, underlaymentBoard: "" };
                          }),
                        )
                      }
                    >
                      Apply layer {uTab + 1} to selected
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={uSel.length === 0}
                      onClick={() =>
                        setSections((prev) =>
                          prev.map((s) =>
                            uSel.includes(s.id)
                              ? {
                                  ...s,
                                  layers: sectionLayers(s).filter((_, j) => j !== uTab),
                                  underlaymentBoard: "",
                                }
                              : s,
                          ),
                        )
                      }
                    >
                      None (clear layer {uTab + 1})
                    </Button>
                  </div>
                  {/* Legacy Enhancement Options (frmUnderlaymentAdv, docs §10.3): custom
                      mechanical fastener densities per zone + custom adhesive ribbon spacing,
                      stored per SECTION like legacy. */}
                  <div className="border-t pt-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        className="text-xs font-medium text-primary underline underline-offset-2"
                        onClick={() => setUEnhOpen((v) => !v)}
                      >
                        Enhancement Options
                      </button>
                      {sections.some(
                        (s) =>
                          uSel.includes(s.id) &&
                          (s.uCustomFastenerDensity || (s.uAdhesiveSpacingIn ?? 0) > 0),
                      ) && (
                        <span className="text-[11px] font-medium text-green-600">
                          ← Using Custom Enhancement
                        </span>
                      )}
                    </div>
                    {uEnhOpen && (
                      <div className="mt-2 space-y-2 rounded-md border bg-muted/30 p-3">
                        <div className="flex items-center gap-2">
                          <Switch
                            id="uenh-fast"
                            checked={uEnhFasteners}
                            onCheckedChange={setUEnhFasteners}
                          />
                          <Label htmlFor="uenh-fast" className="text-xs">
                            Custom mechanical fastening (fasteners per sq ft, by zone)
                          </Label>
                        </div>
                        {uEnhFasteners && (
                          <div className="grid grid-cols-3 gap-2">
                            {(
                              [
                                ["Field", uEnhField, setUEnhField],
                                ["Perimeter", uEnhPerim, setUEnhPerim],
                                ["Corner", uEnhCorner, setUEnhCorner],
                              ] as const
                            ).map(([label, val, set]) => (
                              <Field key={label} label={`${label} (/sq ft)`}>
                                <NumInput min={0} value={val} onValue={set} />
                                <p className="pt-0.5 text-[10px] text-muted-foreground">
                                  ≈ {(val * 32).toFixed(1)} per 4×8 board
                                </p>
                              </Field>
                            ))}
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2">
                          <Field label="Adhesive ribbon spacing — field (in; 0 = default)">
                            <NumInput min={0} value={uEnhSpacing} onValue={setUEnhSpacing} />
                          </Field>
                          <Field label="Perimeter / corner (in; 0 = same as field)">
                            <NumInput
                              min={0}
                              value={uEnhSpacingPerim}
                              onValue={setUEnhSpacingPerim}
                            />
                          </Field>
                        </div>
                        <p className="text-[10px] text-muted-foreground">
                          Adhesive units per zone are multiplied by the whole number 12 ÷ spacing
                          (legacy rounds it to an integer: 8&quot; → ×2, 9&quot; → ×1, 24&quot; →
                          ×0); fastener counts become Round(density × zone area) per zone.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            disabled={uSel.length === 0}
                            onClick={() =>
                              setSections((prev) =>
                                prev.map((s) => {
                                  if (!uSel.includes(s.id)) return s;
                                  const nx = { ...s };
                                  if (uEnhFasteners)
                                    nx.uCustomFastenerDensity = {
                                      field: uEnhField,
                                      perim: uEnhPerim,
                                      corner: uEnhCorner,
                                    };
                                  else delete nx.uCustomFastenerDensity;
                                  if (uEnhSpacing > 0) nx.uAdhesiveSpacingIn = uEnhSpacing;
                                  else delete nx.uAdhesiveSpacingIn;
                                  if (uEnhSpacing > 0 && uEnhSpacingPerim > 0)
                                    nx.uAdhesiveSpacingPerimIn = uEnhSpacingPerim;
                                  else delete nx.uAdhesiveSpacingPerimIn;
                                  return nx;
                                }),
                              )
                            }
                          >
                            Apply enhancement to selected
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={uSel.length === 0}
                            onClick={() =>
                              setSections((prev) =>
                                prev.map((s) => {
                                  if (!uSel.includes(s.id)) return s;
                                  const nx = { ...s };
                                  delete nx.uCustomFastenerDensity;
                                  delete nx.uAdhesiveSpacingIn;
                                  delete nx.uAdhesiveSpacingPerimIn;
                                  return nx;
                                }),
                              )
                            }
                          >
                            Clear enhancement
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Pick sections above, choose a board and attachment, then apply. Layers bill
                    board $/sqft × area × 1.06 waste plus their layout/fastener or adhesive labor.
                    Dashed entries require a quote (legacy) — clicking one opens the quote form.
                  </p>
                  {/* Custom-quote dialog — mirrors the captured legacy HandleFluteFiller form
                      (docs §10.5): quote name, labor hours/days, lump-sum vs per-piece. */}
                  <Dialog
                    open={uQuoteBoard !== null}
                    onOpenChange={(open) => {
                      if (!open) setUQuoteBoard(null);
                    }}
                  >
                    <DialogContent className="max-w-xl">
                      <DialogHeader>
                        <DialogTitle>{uQuoteBoard}</DialogTitle>
                      </DialogHeader>
                      {(() => {
                        const sf = sections
                          .filter((s) => uSel.includes(s.id))
                          .reduce((sum, s) => sum + s.length * s.width, 0);
                        const material = qPieceMode ? qPieces * qCpp : qLump;
                        const hours = qLaborDays ? qLabor * effectiveHoursPerDay : qLabor;
                        const preview = material + hours * laborRate;
                        return (
                          <div className="space-y-3 text-sm">
                            {uQuoteBoard === "Flute Filler" ? (
                              <p className="text-xs text-muted-foreground">
                                Since you have selected Flute Filler you will need to obtain a quote
                                before you can finalize your bid. When you have your quote you will
                                need to furnish the following information to complete your bid. If
                                using wood blocking on any of these sections, you will have to
                                manually enter the required amounts on the Non-D/L screen.
                              </p>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                This selection requires a quote. Enter the quoted material and labor
                                to complete your bid.
                              </p>
                            )}
                            <div className="grid grid-cols-2 gap-3">
                              <Field label="S.F of Sections">
                                <Input value={sf.toFixed(2)} readOnly disabled />
                              </Field>
                              <Field label="Quote name">
                                <Input value={qName} onChange={(e) => setQName(e.target.value)} />
                              </Field>
                            </div>
                            {uQuoteBoard !== null && existingQuoteFor(uQuoteBoard) && (
                              /* Legacy: the price link re-opens the quote pre-filled (HandleGetQuote
                                 edit path); frmQuoteDecision (§10.7) merge sums LumpSum + labor. */
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs dark:bg-amber-950/30">
                                <span>
                                  Quote “{existingQuoteFor(uQuoteBoard)!.name}” is on this layer:
                                </span>
                                <label className="flex items-center gap-1">
                                  <input
                                    type="radio"
                                    checked={qMode === "edit"}
                                    onChange={() => {
                                      const ex = existingQuoteFor(uQuoteBoard);
                                      fillQuoteForm(ex, ex?.name ?? "New Quote");
                                      setQMode("edit");
                                    }}
                                  />
                                  Edit it
                                </label>
                                <label className="flex items-center gap-1">
                                  <input
                                    type="radio"
                                    checked={qMode === "merge"}
                                    onChange={() => {
                                      fillQuoteForm(undefined, existingQuoteFor(uQuoteBoard)!.name);
                                      setQMode("merge");
                                    }}
                                  />
                                  Add these amounts to it
                                </label>
                                <label className="flex items-center gap-1">
                                  <input
                                    type="radio"
                                    checked={qMode === "new"}
                                    onChange={() => {
                                      fillQuoteForm(undefined, "New Quote");
                                      setQMode("new");
                                    }}
                                  />
                                  Start a new quote
                                </label>
                              </div>
                            )}
                            {uQuoteBoard === "Flute Filler" && (
                              /* frmFluteFillerCalc (§10.7, verbatim formula): a helper that
                                 fills Pieces; the quote bills whatever lands there. */
                              <div className="rounded-md border p-3">
                                <p className="pb-1 text-xs font-medium">Calculate pieces</p>
                                <div className="grid grid-cols-4 items-end gap-2">
                                  <Field label="Piece length (ft)">
                                    <NumInput min={0} value={qFfLen} onValue={setQFfLen} />
                                  </Field>
                                  <Field label="Ridge-to-ridge (in)">
                                    <NumInput min={0} value={qFfR2R} onValue={setQFfR2R} />
                                  </Field>
                                  <Field label="Waste %">
                                    <NumInput min={0} value={qFfPlus} onValue={setQFfPlus} />
                                  </Field>
                                  {(() => {
                                    const calc = fluteFillerPieces({
                                      sections: sections
                                        .filter((x) => uSel.includes(x.id))
                                        .map((x) => ({ lengthFt: x.length, widthFt: x.width })),
                                      pieceLengthFt: qFfLen,
                                      ridgeToRidgeIn: qFfR2R,
                                      wastePct: qFfPlus,
                                    });
                                    return (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => {
                                          setQPieceMode(true);
                                          setQPieces(
                                            qFfPlus > 0 ? calc.piecesWithWaste : calc.pieces,
                                          );
                                        }}
                                      >
                                        Use {qFfPlus > 0 ? calc.piecesWithWaste : calc.pieces}
                                        {qFfPlus > 0 ? ` (${calc.pieces} + waste)` : ""}
                                      </Button>
                                    );
                                  })()}
                                </div>
                              </div>
                            )}
                            <div className="rounded-md border p-3">
                              <p className="pb-1 text-xs font-medium">Labor</p>
                              <div className="flex items-end gap-3">
                                <Field label="Total amount">
                                  <NumInput min={0} value={qLabor} onValue={setQLabor} />
                                </Field>
                                <div className="flex items-center gap-3 pb-1 text-xs">
                                  <label className="flex items-center gap-1">
                                    <input
                                      type="radio"
                                      checked={!qLaborDays}
                                      onChange={() => setQLaborDays(false)}
                                    />
                                    Hours
                                  </label>
                                  <label className="flex items-center gap-1">
                                    <input
                                      type="radio"
                                      checked={qLaborDays}
                                      onChange={() => setQLaborDays(true)}
                                    />
                                    Days
                                  </label>
                                </div>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div
                                className={`rounded-md border p-3 ${qPieceMode ? "opacity-60" : ""}`}
                              >
                                <label className="flex items-center gap-1 pb-1 text-xs font-medium">
                                  <input
                                    type="radio"
                                    checked={!qPieceMode}
                                    onChange={() => setQPieceMode(false)}
                                  />
                                  Lump Sum Quote
                                </label>
                                <Field label="Total amount ($)">
                                  {/* Legacy frmULQuote keeps ONE LumpSum: typing a per-piece cost
                                      writes pieces × cost into it (shown greyed in piece mode);
                                      typing a lump sum writes Round(lump / pieces, 4) back. */}
                                  <NumInput
                                    min={0}
                                    value={qPieceMode ? qPieces * qCpp : qLump}
                                    disabled={qPieceMode}
                                    onValue={(v) => {
                                      setQLump(v);
                                      if (qPieces > 0)
                                        setQCpp(Math.round((v / qPieces) * 10000) / 10000);
                                    }}
                                  />
                                </Field>
                              </div>
                              <div
                                className={`rounded-md border p-3 ${qPieceMode ? "" : "opacity-60"}`}
                              >
                                <label className="flex items-center gap-1 pb-1 text-xs font-medium">
                                  <input
                                    type="radio"
                                    checked={qPieceMode}
                                    onChange={() => setQPieceMode(true)}
                                  />
                                  Piece Quote
                                </label>
                                <div className="grid grid-cols-2 gap-2">
                                  <Field label="Pieces">
                                    <NumInput
                                      min={0}
                                      value={qPieces}
                                      onValue={(v) => {
                                        setQPieces(v);
                                        setQLump(v * qCpp);
                                      }}
                                    />
                                  </Field>
                                  <Field label="Cost per piece ($)">
                                    <NumInput
                                      min={0}
                                      value={qCpp}
                                      onValue={(v) => {
                                        setQCpp(v);
                                        setQLump(qPieces * v);
                                      }}
                                    />
                                  </Field>
                                </div>
                              </div>
                            </div>
                            <p className="text-sm font-semibold">
                              Material &amp; Labor Cost: ${preview.toFixed(2)}
                            </p>
                            {uSel.length === 0 && (
                              <p className="text-xs text-destructive">
                                Select at least one roof section above first.
                              </p>
                            )}
                          </div>
                        );
                      })()}
                      <DialogFooter>
                        <Button variant="outline" onClick={() => setUQuoteBoard(null)}>
                          Cancel
                        </Button>
                        <Button
                          disabled={uSel.length === 0}
                          onClick={() => {
                            const board = uQuoteBoard!;
                            // One QuoteUL shared across the selection: the same id bills ONCE
                            // (§10.7 dedup). Merge sums LumpSum + labor hours (days converted
                            // × hours-per-man-day), like frmQuoteDecision's merge path.
                            type Q = NonNullable<UnderlaymentLayer["quote"]>;
                            const hpd = effectiveHoursPerDay;
                            const norm = (q: Q) =>
                              q.laborInDays ? (q.laborAmount ?? 0) * hpd : (q.laborAmount ?? 0);
                            const lumpOf = (q: Q) =>
                              q.pieceMode
                                ? (q.pieces ?? 0) * (q.costPerPiece ?? 0)
                                : (q.lumpSum ?? 0);
                            const entered: Q = {
                              name: qName,
                              ...(qPieceMode
                                ? { pieceMode: true, pieces: qPieces, costPerPiece: qCpp }
                                : { lumpSum: qLump }),
                              laborAmount: qLabor,
                              ...(qLaborDays ? { laborInDays: true } : {}),
                            };
                            const existing = existingQuoteFor(board);
                            const quote: Q =
                              existing && qMode === "merge"
                                ? {
                                    id: existing.id ?? crypto.randomUUID(),
                                    name: existing.name,
                                    lumpSum: lumpOf(existing) + lumpOf(entered),
                                    laborAmount: norm(existing) + norm(entered),
                                  }
                                : existing && qMode === "edit"
                                  ? { ...entered, id: existing.id ?? crypto.randomUUID() }
                                  : { id: crypto.randomUUID(), ...entered };
                            // Editing / merging rewrites EVERY layer carrying the quote id (legacy
                            // CustomQuotes holds one shared object), plus the selection's layer —
                            // which keeps its attachment / quote containers when it already had
                            // this entry.
                            const sharedId = qMode !== "new" ? existing?.id : undefined;
                            setSections((prev) =>
                              prev.map((s) => {
                                const nextLayers = [...sectionLayers(s)];
                                let changed = false;
                                if (sharedId) {
                                  nextLayers.forEach((l, i) => {
                                    if (l.quote?.id === sharedId) {
                                      nextLayers[i] = { ...l, quote };
                                      changed = true;
                                    }
                                  });
                                }
                                if (uSel.includes(s.id)) {
                                  const idx = Math.min(uTab, nextLayers.length);
                                  const cur = nextLayers[idx];
                                  nextLayers[idx] =
                                    cur && cur.board === board
                                      ? { ...cur, quote }
                                      : {
                                          // The form's attachment (owner, Oct 26: a tapered
                                          // quote is held by the layers above it — None — but
                                          // every new quote layer was written as mechanical and
                                          // drawn with a screw). A quote bills no fasteners
                                          // either way.
                                          board,
                                          attachment: uAttach,
                                          fastenersPerBoard: 0,
                                          adhesiveName: uAttach === "adhesive" ? uAdh : "",
                                          substrate: "",
                                          quote,
                                        };
                                  changed = true;
                                }
                                return changed
                                  ? { ...s, layers: nextLayers, underlaymentBoard: "" }
                                  : s;
                              }),
                            );
                            setUQuoteBoard(null);
                          }}
                        >
                          Ok
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Legacy Parapets screen (frmParapets): deck / wall type / length / pieces, the
            Skirt-Cant-Vertical-Top-Drop profile, termination / capstone / ARP tabs, Membrane
            Options (per-wall Roof System / Attachment / adhesive / mil / color), the frmLaborPopUp
            labor link, Fasteners Needed and lvSummary — docs §19. */}
        <div className={step === 3 ? "space-y-6" : "hidden"} data-bid-step="parapets" {...ro}>
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">Parapets</CardTitle>
            </CardHeader>
            <CardContent>
              <ParapetsScreen
                parapets={parapets}
                onChange={setParapets}
                selected={selParapet}
                onSelect={setSelParapet}
                admin={admin}
                bidDefaults={{
                  roofSystem,
                  attachment,
                  membraneAdhesiveName: membraneAdhesive,
                }}
                sections={sections}
                colorOptions={colorOptions}
                crewRate={laborRate}
                hoursById={result?.parapetHoursById ?? {}}
                baseHoursById={result?.parapetBaseHoursById ?? {}}
                {...(result?.accessories
                  ? { fastenersNeeded: result.accessories.parapetTabs.fastenersNeeded }
                  : {})}
                templateAdjustPct={templateDeltas.roofSection}
                newParapet={() =>
                  newParapet({
                    // Legacy Parapet ctor: a new wall seeds AdjustLabor from Template.ParapetsLabor.
                    adjustLaborPct: seedParapetAdjust(templateDeltas),
                    // Setup "1. Deck Type" / "2. Wall Type" / "5. Parapets Material" seed every
                    // new wall (the same defaults a wall seeded from a takeoff starts from).
                    ...parapetFromDefaults(parapetDefaults, sectionDefaults.deckType),
                  })
                }
              />
            </CardContent>
          </Card>
        </div>

        {/* Legacy Curbs screen (frmCurbs): style toolstrip, dims, termination, insulation /
            plastic, the picCurb drawing with the A/B/C/D readout and the lvSummary — docs
            §8.1–§8.3. Wrap material via curb-wrap.ts (§2); labor per §8.2 BaseHours. */}
        <div className={step === 4 ? "space-y-6" : "hidden"} data-bid-step="curbs" {...ro}>
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">Curbs</CardTitle>
            </CardHeader>
            <CardContent>
              <CurbsScreen
                curbs={curbs}
                onChange={setCurbs}
                selected={selCurb}
                onSelect={setSelCurb}
                sections={sections.map((s) => ({
                  id: s.id,
                  name: s.name,
                  deckType: s.deckType,
                  thickness: s.thickness,
                  color: s.color,
                }))}
                deckOptions={admin.deckOrder}
                colorOptions={colorOptions}
                crewRate={laborRate}
                hoursById={result?.curbHoursById ?? {}}
                totalHours={result?.r.curbLaborHours ?? 0}
                newCurb={() =>
                  newCurb({
                    adjustLaborPct: seedCurbAdjust(templateDeltas),
                    // Seed from the Setup deck when the Curbs deck picker offers it (else "Wood").
                    ...(admin.deckOrder.includes(sectionDefaults.deckType)
                      ? { deckType: sectionDefaults.deckType }
                      : {}),
                  })
                }
              />
            </CardContent>
          </Card>
        </div>

        <div className={step === 5 ? "space-y-6" : "hidden"} data-bid-step="accessories" {...ro}>
          {/* Three accessory groups (owner, Oct 26–27): the Duro-Last screens minimized under
              "DL accessories", then Non-DL TPO and EPDM — the same calculated screens with each
              family's own pricing ref, all three always available (lib/accessory-families.ts). */}
          <Collapsible
            open={accGroupOpen.duroLast}
            onOpenChange={(o) => setAccGroupOpen((p) => ({ ...p, duroLast: o }))}
            asChild
          >
            <Card data-accessory-group="duroLast">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                <CollapsibleTrigger asChild>
                  <button type="button" className="flex items-center gap-2 text-left">
                    <ChevronRight
                      className={`h-4 w-4 shrink-0 transition-transform ${accGroupOpen.duroLast ? "rotate-90" : ""}`}
                    />
                    <span className="text-base leading-none font-semibold">
                      {FAMILY_LABEL.duroLast}
                    </span>
                  </button>
                </CollapsibleTrigger>
                {result && dlResult && (
                  <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                    <span>
                      Material Cost:{" "}
                      <span className="font-semibold">
                        {money(
                          dlResult.totalCost + dlExtraTotals.material + result.adhesiveMaterial,
                        )}
                      </span>
                    </span>
                    <span>
                      Total Labor:{" "}
                      <span className="font-semibold">
                        {(dlResult.manHours + dlExtraTotals.hours).toFixed(2)} h
                      </span>
                    </span>
                    <span>
                      Labor Cost:{" "}
                      <span className="font-semibold">
                        {money((dlResult.manHours + dlExtraTotals.hours) * laborRate)}
                      </span>
                    </span>
                  </div>
                )}
              </CardHeader>
              <CollapsibleContent>
                <CardContent className="space-y-3">
                  {/* Not this bid's active family (a Non-DL TPO / EPDM bid): the roof is counted
                      in the active group; this one bills what is typed. */}
                  {inactiveFamilyNote("duroLast", roofSystem) && (
                    <p className="text-xs text-muted-foreground" data-accessory-group-note>
                      {inactiveFamilyNote("duroLast", roofSystem)}
                    </p>
                  )}
                  <AccessoriesScreens
                    family="duroLast"
                    countsFromRoof={activeAccessoryFamily === "duroLast"}
                    state={accessoriesCalc}
                    onChange={setAccessoriesCalc}
                    refData={duroLastRefForBid(admin, roofSystem)}
                    result={dlResult}
                    sections={accessorySections}
                    adhesiveNames={adhesiveNamesForGroup(
                      "duroLast",
                      admin,
                      roofSystem,
                      result?.adhesiveWholeUnits,
                      accessoriesCalc.adhesivesExtra,
                    )}
                    adhesiveCalc={result?.adhesiveWholeUnits}
                    arpCalcQty={dlResult?.membraneAccs.arpCalc ?? 0}
                    otherItems={admin?.accessoryFamilies?.other.duroLast}
                    otherLines={otherAccessories.duroLast}
                    onOtherChange={(next) => setOtherAccessories((p) => ({ ...p, duroLast: next }))}
                  />
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
          {EXTRA_FAMILIES.map((family) => {
            const famResult = familyResults[family];
            const other = familyOtherTotals[family];
            // The term bar caulk counted outside the engine (lib/accessory-families.ts) bills
            // with the group, so the header carries it too.
            const caulk = famResult ? familyCaulkLine(famResult, family) : null;
            const famMaterial =
              (famResult?.totalCost ?? 0) +
              other.material +
              (caulk ? caulk.price * caulk.quantity : 0);
            const famHours = (famResult?.manHours ?? 0) + other.hours;
            const famState = family === "nonDlTpo" ? accessoriesCalcTpo : accessoriesCalcEpdm;
            const setFamState =
              family === "nonDlTpo" ? setAccessoriesCalcTpo : setAccessoriesCalcEpdm;
            return (
              <Collapsible
                key={family}
                open={accGroupOpen[family]}
                onOpenChange={(o) => setAccGroupOpen((p) => ({ ...p, [family]: o }))}
                asChild
              >
                <Card data-accessory-group={family}>
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                    <CollapsibleTrigger asChild>
                      <button type="button" className="flex items-center gap-2 text-left">
                        <ChevronRight
                          className={`h-4 w-4 shrink-0 transition-transform ${accGroupOpen[family] ? "rotate-90" : ""}`}
                        />
                        <span className="text-base leading-none font-semibold">
                          {FAMILY_LABEL[family]}
                        </span>
                      </button>
                    </CollapsibleTrigger>
                    <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                      <span>
                        Material Cost: <span className="font-semibold">{money(famMaterial)}</span>
                      </span>
                      <span>
                        Total Labor: <span className="font-semibold">{famHours.toFixed(2)} h</span>
                      </span>
                      <span>
                        Labor Cost:{" "}
                        <span className="font-semibold">{money(famHours * laborRate)}</span>
                      </span>
                    </div>
                  </CardHeader>
                  <CollapsibleContent>
                    <CardContent className="space-y-3">
                      {admin && !admin.accessoryFamilies ? (
                        <p className="text-sm text-muted-foreground">
                          {FAMILIES_MISSING_MESSAGE} (Update Pricing &amp; Labor).
                        </p>
                      ) : (
                        <>
                          {inactiveFamilyNote(family, roofSystem) && (
                            <p className="text-xs text-muted-foreground" data-accessory-group-note>
                              {inactiveFamilyNote(family, roofSystem)}
                            </p>
                          )}
                          <AccessoriesScreens
                            family={family}
                            countsFromRoof={activeAccessoryFamily === family}
                            state={famState}
                            onChange={setFamState}
                            refData={admin?.accessoryFamilies?.refs[family]}
                            result={famResult}
                            sections={accessorySections}
                            // Owner, Oct 27: the Adhesives screen sits in the bid's active
                            // family's group; its Calc Qty is the engine's whole units and its
                            // EXTRA boxes are the DL state the engine bills (bid-builder.ts).
                            adhesiveNames={adhesiveNamesForGroup(
                              family,
                              admin,
                              roofSystem,
                              result?.adhesiveWholeUnits,
                              accessoriesCalc.adhesivesExtra,
                            )}
                            adhesiveCalc={result?.adhesiveWholeUnits}
                            adhesivesExtra={accessoriesCalc.adhesivesExtra}
                            onAdhesiveExtraChange={(name, units) =>
                              setAccessoriesCalc((prev) => {
                                const next = structuredClone(prev);
                                next.adhesivesExtra[name] = units;
                                return next;
                              })
                            }
                            arpCalcQty={0}
                            otherItems={admin?.accessoryFamilies?.other[family] ?? []}
                            otherLines={otherAccessories[family]}
                            onOtherChange={(next) =>
                              setOtherAccessories((p) => ({ ...p, [family]: next }))
                            }
                          />
                        </>
                      )}
                    </CardContent>
                  </CollapsibleContent>
                </Card>
              </Collapsible>
            );
          })}
          {/* Old flat-picker lines: only rendered when a bid already carries them (pre-§12
              saved bids) — the calculated screens above are the legacy money path. */}
          {accessories.length > 0 && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                <CardTitle className="text-base">Extra catalog lines (older bid)</CardTitle>
                <CardDescription className="text-xs">
                  Manual price-list additions (kept for older bids); the calculated screens above
                  are the legacy money path.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <CatalogPicker
                  items={(accCatalog ?? []).map((a) => ({
                    key: a.key,
                    category: a.category,
                    description: a.description,
                    price: a.price,
                  }))}
                  onAdd={(key) => {
                    const item = accCatalog?.find((a) => a.key === key);
                    if (!item) return;
                    const baseDesc = item.variant
                      ? item.description.slice(0, -` — ${item.variant}`.length)
                      : item.description;
                    const laborHoursPerUnit = accLaborLookup?.[baseDesc] ?? 0;
                    setAccessories((p) => [
                      ...p,
                      {
                        description: `${item.category} — ${item.description}`,
                        price: item.price,
                        // Blank until typed (owner, Sep 24: no prefilled quantities).
                        quantity: 0,
                        laborHoursPerUnit,
                      },
                    ]);
                  }}
                />

                {accessories.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No accessories added.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Item</TableHead>
                        <TableHead className="w-[80px]">Unit</TableHead>
                        <TableHead className="w-[90px]">Labor h/ea</TableHead>
                        <TableHead className="w-[80px]">Qty</TableHead>
                        <TableHead className="w-[100px] text-right">Total</TableHead>
                        <TableHead className="w-[44px]" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {accessories.map((a, i) => (
                        <TableRow key={i}>
                          <TableCell>{a.description}</TableCell>
                          <TableCell>{money(a.price)}</TableCell>
                          <TableCell>
                            <NumberField
                              step="0.0001"
                              className="h-8 w-[80px]"
                              value={a.laborHoursPerUnit ?? 0}
                              onChange={(v) =>
                                setAccessories((p) =>
                                  p.map((x, j) => (j === i ? { ...x, laborHoursPerUnit: v } : x)),
                                )
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <NumberField
                              className="h-8 w-[70px]"
                              value={a.quantity}
                              onChange={(v) =>
                                setAccessories((p) =>
                                  p.map((x, j) => (j === i ? { ...x, quantity: v } : x)),
                                )
                              }
                            />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {money(a.price * a.quantity)}
                          </TableCell>
                          <TableCell>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-destructive"
                              onClick={() => setAccessories((p) => p.filter((_, j) => j !== i))}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          )}

          {/* The pre-§12 "Calculated needs" summary panel was removed: each accessory screen
              now carries its own legacy needed counters (red Fasteners Needed / Items Required),
              netted against the quantities typed on that screen. */}
        </div>

        {/* Legacy EXCEPTIONAL Metals screen (frmMetals): four entry tiles + the lvSummary grid.
            Money per docs §13 (extracted IL): material → dMaterial[5] inside M0, labor at each
            row's own rate → dLabor[5] direct labor. */}
        <div className={step === 6 ? "space-y-6" : "hidden"} data-bid-step="metals" {...ro}>
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">EXCEPTIONAL Metals</CardTitle>
              {result?.metalsScreen && result.metalsScreen.lines.length > 0 && (
                <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
                  <span>
                    Material:{" "}
                    <span className="font-semibold">{money(result.metalsScreen.materialCost)}</span>
                  </span>
                  <span>
                    Hours:{" "}
                    <span className="font-semibold">
                      {result.metalsScreen.laborHours.toFixed(2)} h
                    </span>
                  </span>
                  <span>
                    Labor Cost:{" "}
                    <span className="font-semibold">{money(result.metalsScreen.laborCost)}</span>
                  </span>
                </div>
              )}
            </CardHeader>
            <CardContent>
              <MetalsScreens
                refData={admin?.metals}
                state={metalsCalc}
                onChange={setMetalsCalc}
                result={result?.metalsScreen}
                prices={metalsTypedPrices}
                onPricesChange={setMetalsTypedPrices}
                onListNotes={(notes) => {
                  // A typed price that was cleared is said out loud; a quantity notice the
                  // change brought shows again even if it was dismissed before (Nov 26).
                  for (const line of notes.cleared) toast.warning(line, { duration: 15_000 });
                  if (notes.qtyNotices.length)
                    setDismissedNotices((prev) => restoreNotices(prev, notes.qtyNotices));
                }}
              />
            </CardContent>
          </Card>
          {/* Old flat-picker lines: only rendered when a bid already carries them (pre-§13
              saved bids) — the tile screens above are the legacy money path. */}
          {metals.length > 0 && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                <CardTitle className="text-base">Extra catalog lines (older bid)</CardTitle>
              </CardHeader>
              <CardContent>
                <CatalogPicker
                  items={(metalsCatalog ?? []).map((m) => ({
                    key: m.key,
                    category: m.category,
                    description: m.description,
                    price: m.unitCost,
                  }))}
                  onAdd={(key) => {
                    const item = metalsCatalog?.find((m) => m.key === key);
                    if (!item) return;
                    setMetals((p) => [
                      ...p,
                      {
                        description: `${item.category} — ${item.description}`,
                        price: item.unitCost,
                        laborPerUnit: item.laborPerUnit,
                        laborRate: item.laborRate,
                        quantity: 0,
                      },
                    ]);
                  }}
                />
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="w-[80px]">Matl</TableHead>
                      <TableHead className="w-[80px]">Labor/ea</TableHead>
                      <TableHead className="w-[80px]">Qty</TableHead>
                      <TableHead className="w-[100px] text-right">Total</TableHead>
                      <TableHead className="w-[44px]" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {metals.map((m, i) => (
                      <TableRow key={i}>
                        <TableCell>{m.description}</TableCell>
                        <TableCell>{money(m.price)}</TableCell>
                        <TableCell>{money(m.laborPerUnit * m.laborRate)}</TableCell>
                        <TableCell>
                          <NumberField
                            className="h-8 w-[70px]"
                            value={m.quantity}
                            onChange={(v) =>
                              setMetals((p) =>
                                p.map((x, j) => (j === i ? { ...x, quantity: v } : x)),
                              )
                            }
                          />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {money((m.price + m.laborPerUnit * m.laborRate) * m.quantity)}
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive"
                            onClick={() => setMetals((p) => p.filter((_, j) => j !== i))}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Legacy Tear-Off screen (mirrors the 2026-08-31 12:44 capture): section select grid,
            type tiles grouped Single Ply / Built Up / Urethane, thickness + disposal capacity,
            the red labor-variables note, and the Existing Roof / Deck info panel. */}
        <div className={step === 7 ? "space-y-6" : "hidden"} data-bid-step="tearoff" {...ro}>
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">Tear-Off</CardTitle>
              <div className="flex items-center gap-2">
                <p className="text-xs text-muted-foreground">Select Roof Section(s) or:</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setToSel(sections.map((s) => s.id))}
                >
                  Select All
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <LaborAdjustDialog
                open={toLaborOpen}
                onOpenChange={setToLaborOpen}
                title="Tear-off Labor Adjustment"
                scope={`${sections.filter((x) => toSel.includes(x.id)).length} selected section(s)`}
                note="Legacy keeps this as a whole percent."
                baseHours={toLabor.base}
                differing={toLabor.differing}
                pct={toLaborPct}
                onPct={setToLaborPct}
                integerPct
                templateDefault={{
                  pct: templateDeltas.tearOff,
                  onUse: () => {
                    setSections((prev) =>
                      prev.map((x) =>
                        toSel.includes(x.id)
                          ? { ...x, tearOffAdditionalPct: Math.round(templateDeltas.tearOff) }
                          : x,
                      ),
                    );
                    setToLaborOpen(false);
                  },
                }}
                onFinish={() => {
                  setSections((prev) =>
                    prev.map((x) =>
                      toSel.includes(x.id)
                        ? { ...x, tearOffAdditionalPct: Math.round(toLaborPct) }
                        : x,
                    ),
                  );
                  setToLaborOpen(false);
                }}
              />
              <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
                <div className="space-y-4">
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-8" />
                          <TableHead>Section</TableHead>
                          <TableHead>Deck</TableHead>
                          <TableHead>W x L</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sections.map((s) => {
                          const sel = toSel.includes(s.id);
                          return (
                            <TableRow
                              key={s.id}
                              // Same as Underlayment: a row click moves the selection to this
                              // section; the tick box adds/removes it for a multi-section apply.
                              onClick={() => setToSel([s.id])}
                              className={sel ? "cursor-pointer bg-primary/15" : "cursor-pointer"}
                            >
                              <TableCell className="w-8" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 align-middle"
                                  checked={sel}
                                  aria-label={`Select ${s.name}`}
                                  onChange={() =>
                                    setToSel((prev) =>
                                      prev.includes(s.id)
                                        ? prev.filter((x) => x !== s.id)
                                        : [...prev, s.id],
                                    )
                                  }
                                />
                              </TableCell>
                              <TableCell className="font-medium">{s.name}</TableCell>
                              <TableCell>{s.deckType}</TableCell>
                              <TableCell className="tabular-nums">
                                {s.width}x{s.length}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Type tiles, grouped like the legacy trio (the urethane tile is a dropdown
                      group in legacy). */}
                  <div className="space-y-3 rounded-md border p-3">
                    {(() => {
                      const types = admin.tearOff?.tearoffTypes ?? [];
                      const groups: Array<[string, string[]]> = [
                        ["Single Ply & Combinations", []],
                        ["Built Up, Modified & Combinations", []],
                        ["Urethane", []],
                      ];
                      // Legacy TearoffRooftype.Category (DBLoadRefTables): 1 Single Ply &
                      // Combinations (ids 1-7, incl. the "… over BUR < 2"" combos), 2 Built Up
                      // (BUR < 2/4/6"), 3 Urethane (Spray URET, URET … BUR). Anchored at the start
                      // so the combos stay under Single Ply.
                      for (const t of types) {
                        if (/^(spray\s+)?uret/i.test(t)) groups[2]![1].push(t);
                        else if (/^bur\b/i.test(t)) groups[1]![1].push(t);
                        else groups[0]![1].push(t);
                      }
                      return (
                        <div className="grid gap-3 sm:grid-cols-3">
                          {groups
                            .filter(([, ts]) => ts.length > 0)
                            .map(([label, ts]) => (
                              <div key={label} className="rounded-md border p-2">
                                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                  {label}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {ts.map((t) => (
                                    <button
                                      key={t}
                                      type="button"
                                      onClick={() => setToType(t)}
                                      className={`rounded-md border px-2 py-1.5 text-xs ${
                                        toType === t
                                          ? "border-primary bg-primary/10 font-medium"
                                          : "hover:bg-muted"
                                      }`}
                                    >
                                      {t}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                        </div>
                      );
                    })()}
                    <div className="flex flex-wrap items-end gap-3">
                      <Field label="Thickness (in)">
                        <NumInput
                          className="w-[100px]"
                          min={0}
                          value={toDepth}
                          onValue={(n) => setToDepth(n)}
                        />
                      </Field>
                      <Field label="Disposal Unit Capacity Adjustments">
                        <PickOne
                          value="Normal Fill"
                          options={["Normal Fill"]}
                          onChange={() => {}}
                        />
                      </Field>
                      <button
                        type="button"
                        className="pb-2 text-xs font-medium text-primary underline underline-offset-2 disabled:opacity-50"
                        disabled={toSel.length === 0}
                        title="Tear-off hours of the selected sections after their adjustment (100% = as calculated). Click to change the hours or the percent."
                        onClick={() => {
                          const first = sections.find((x) => toSel.includes(x.id));
                          setToLaborPct(first?.tearOffAdditionalPct ?? 0);
                          setToLaborOpen(true);
                        }}
                      >
                        Labor: <span className="tabular-nums">{toLabor.adjusted.toFixed(2)} h</span>
                        {toLabor.suffix}
                      </button>
                      {(() => {
                        // A tear-off with no rate for its deck bills 0 h (legacy lookup_TearoffLabor
                        // seeds Metal Retrofit / Purlin Fastened at 0 — docs §22.53). Say so here.
                        const zero = (result?.build.inputs.sections ?? []).filter(
                          (x) => x.tearOff && x.tearOffLaborLookup === 0,
                        );
                        if (zero.length === 0) return null;
                        return (
                          <p className="basis-full rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs dark:bg-amber-950/30">
                            No tear-off labor rate for{" "}
                            {zero
                              .map((x) => {
                                const src = sections.find((y) => y.id === x.id);
                                return `${src?.deckType ?? "?"} / ${src?.tearOffType || "(no type)"} (${src?.name ?? x.id})`;
                              })
                              .join("; ")}
                            . The Tearoff Times table has 0 for that deck, so these sections bill 0
                            h — enter an hours-per-100-sq-ft rate under Estimate Pricing → Tearoff
                            Times to price them.
                          </p>
                        );
                      })()}
                      <Button
                        size="sm"
                        disabled={!toType || toSel.length === 0}
                        onClick={() =>
                          setSections((prev) =>
                            prev.map((s) =>
                              toSel.includes(s.id)
                                ? {
                                    ...s,
                                    tearOff: true,
                                    tearOffType: toType,
                                    toThicknessInches: toDepth,
                                  }
                                : s,
                            ),
                          )
                        }
                      >
                        Apply to selected
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={toSel.length === 0}
                        onClick={() =>
                          setSections((prev) =>
                            prev.map((s) =>
                              toSel.includes(s.id)
                                ? { ...s, tearOff: false, tearOffType: "", toThicknessInches: 0 }
                                : s,
                            ),
                          )
                        }
                      >
                        ✕ Don&apos;t Tear-off
                      </Button>
                    </div>
                  </div>

                  {/* Legacy red note, verbatim. */}
                  <div className="rounded-md border p-3 text-xs">
                    <p className="mb-1 font-semibold">Labor Cost Variables To Consider</p>
                    <div className="space-y-0.5 text-red-600 dark:text-red-400">
                      <p>
                        a) Rock Removal — 1. Manual · 2. Vacuum service - Enter Quote in Non-DL
                        services
                      </p>
                      <p>
                        b) Roofing Composition — 1. Asbestos · 2. Coal Tar Pitch · 3. Hot Mopped
                        Base Sheet · 4. Severely Decomposed Roofing · 5. Heavily Nailed Roofing
                      </p>
                    </div>
                  </div>
                </div>

                {/* Right rail: legacy info panel (Existing Roof / Deck bars + core-cut table). */}
                <div className="space-y-2">
                  {(() => {
                    const focus = sections.find((s) => toSel.includes(s.id)) ?? sections[0];
                    return (
                      <div className="space-y-1.5 rounded-md border p-3">
                        <div className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1 text-xs">
                          <span className="text-muted-foreground">Existing Roof:</span>
                          <span className="rounded-sm bg-muted px-2 py-1 text-center font-medium">
                            {focus?.tearOff ? focus.tearOffType || "(no type)" : "Unknown"}
                          </span>
                          <span className="text-muted-foreground">Deck:</span>
                          <span className="rounded-sm bg-blue-500/80 px-2 py-1 text-center font-medium text-white">
                            {focus?.deckType ?? "—"}
                          </span>
                        </div>
                        <p className="pt-1 text-xs">
                          <span className="font-semibold">Roof Section:</span> {focus?.name ?? "—"}
                          <span className="float-right">
                            <span className="font-semibold">Total Thickness:</span>{" "}
                            <span className="tabular-nums">
                              {(focus?.tearOff ? focus.toThicknessInches : 0).toFixed(1)}
                            </span>
                          </span>
                        </p>
                      </div>
                    );
                  })()}
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Section</TableHead>
                          <TableHead>W x L</TableHead>
                          <TableHead>Core Cut</TableHead>
                          <TableHead className="text-right">Thickness</TableHead>
                          <TableHead className="text-right">Labor (h)</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sections.map((s) => (
                          // Legacy lvSummary: clicking a row selects that section (its labor
                          // shows on the Labor link and can be adjusted there).
                          <TableRow
                            key={s.id}
                            onClick={() => setToSel([s.id])}
                            className={
                              toSel.includes(s.id)
                                ? "cursor-pointer bg-primary/15"
                                : "cursor-pointer"
                            }
                          >
                            <TableCell className="font-medium">{s.name}</TableCell>
                            <TableCell className="tabular-nums">
                              {s.width}x{s.length}
                            </TableCell>
                            <TableCell className="text-xs">
                              {s.tearOff ? s.tearOffType || "(no type)" : "Unknown"}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {(s.tearOff ? s.toThicknessInches : 0).toFixed(2)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {(toLabor.byId[s.id]?.adjusted ?? 0).toFixed(2)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 rounded-md border px-3 py-2 text-[11px]">
                    <span>
                      Man Hours:{" "}
                      <span className="font-semibold tabular-nums">
                        {(result?.r.tearOffLaborHours ?? 0).toFixed(2)}
                      </span>
                    </span>
                    <span>
                      Labor Cost:{" "}
                      <span className="font-semibold tabular-nums">
                        {money((result?.r.tearOffLaborHours ?? 0) * laborRate)}
                      </span>
                    </span>
                    <span>
                      Disposal Units:{" "}
                      <span className="font-semibold tabular-nums">
                        {result?.r.disposalUnits ?? 0}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Legacy Non-Duro-Last Items screen (frmNonDL): six entry tiles + the lvSummary grid.
            Money per docs §14 (extracted IL): six material groups → OtherMaterial (taxable) with
            direct labor at each row's own rate; subs & services → LaborSubtotal2. */}
        <div className={step === 8 ? "space-y-6" : "hidden"} data-bid-step="nondl" {...ro}>
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">Non-Duro-Last Items</CardTitle>
              {result?.nonDl && result.nonDl.lines.length > 0 && (
                <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
                  <span>
                    Other material:{" "}
                    <span className="font-semibold">{money(result.nonDl.otherMaterial)}</span>
                  </span>
                  <span>
                    Hours:{" "}
                    <span className="font-semibold">{result.nonDl.totalHours.toFixed(2)} h</span>
                  </span>
                  <span>
                    Labor Cost:{" "}
                    <span className="font-semibold">{money(result.nonDl.totalLaborCost)}</span>
                  </span>
                  {result.nonDl.subsCost + result.nonDl.servicesCost > 0 && (
                    <span>
                      Subs &amp; services:{" "}
                      <span className="font-semibold">
                        {money(result.nonDl.subsCost + result.nonDl.servicesCost)}
                      </span>
                    </span>
                  )}
                </div>
              )}
            </CardHeader>
            <CardContent>
              <NonDlScreens
                refData={admin?.nonDl}
                state={nonDlCalc}
                onChange={setNonDlCalc}
                result={result?.nonDl}
                crewRate={laborRate}
              />
            </CardContent>
          </Card>
          {/* Old flat-picker lines: only rendered when a bid already carries them (pre-§14
              saved bids) — the tile screens above are the legacy money path. */}
          {nonDlLines.length > 0 && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                <CardTitle className="text-base">Extra catalog lines (older bid)</CardTitle>
              </CardHeader>
              <CardContent>
                <CatalogPicker
                  items={(nonDlCatalog ?? []).map((n2) => ({
                    key: n2.key,
                    category: n2.category,
                    description: n2.description,
                    price: n2.price,
                  }))}
                  onAdd={(key) => {
                    const item = nonDlCatalog?.find((n2) => n2.key === key);
                    if (!item) return;
                    setNonDlLines((p) => [
                      ...p,
                      {
                        description: `${item.category} — ${item.description}`,
                        category: item.category,
                        price: item.price,
                        laborPerUnit: item.laborPerUnit,
                        laborRate: item.laborRate,
                        quantity: 0,
                      },
                    ]);
                  }}
                />
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="w-[80px]">Matl</TableHead>
                      <TableHead className="w-[80px]">Labor/ea</TableHead>
                      <TableHead className="w-[80px]">Qty</TableHead>
                      <TableHead className="w-[100px] text-right">Total</TableHead>
                      <TableHead className="w-[44px]" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {nonDlLines.map((l, i) => (
                      <TableRow key={i}>
                        <TableCell>{l.description}</TableCell>
                        <TableCell>{money(l.price)}</TableCell>
                        <TableCell>{money(l.laborPerUnit * l.laborRate)}</TableCell>
                        <TableCell>
                          <NumberField
                            className="h-8 w-[70px]"
                            value={l.quantity}
                            onChange={(v) =>
                              setNonDlLines((p) =>
                                p.map((x, j) => (j === i ? { ...x, quantity: v } : x)),
                              )
                            }
                          />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {money((l.price + l.laborPerUnit * l.laborRate) * l.quantity)}
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive"
                            onClick={() => setNonDlLines((p) => p.filter((_, j) => j !== i))}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </div>

        <div className={step === 9 && showPricingSettings ? "space-y-6" : "hidden"} {...ro}>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Pricing controls</CardTitle>
              <Button variant="outline" size="sm" onClick={() => setShowPricingSettings(false)}>
                Hide settings
              </Button>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-4">
              {(presets?.length ?? 0) > 0 && (
                <Field label="Preset">
                  <Select value={presetName} onValueChange={applyPreset}>
                    <SelectTrigger className="w-[160px]">
                      <SelectValue placeholder="Apply preset…" />
                    </SelectTrigger>
                    <SelectContent>
                      {(presets ?? []).map((p) => (
                        <SelectItem key={p.name} value={p.name}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              <Field label="Markup type">
                <Select
                  value={String(markupMode)}
                  onValueChange={(v) => setMarkupMode(Number(v) as MarkupMode)}
                >
                  <SelectTrigger className="w-[160px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {([0, 1, 2] as MarkupMode[]).map((m) => (
                      <SelectItem key={m} value={String(m)}>
                        {MARKUP_LABELS[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Markup value">
                <NumberField value={markup} onChange={(v) => setMarkup(v)} />
              </Field>
              <Field label="Labor $/hr">
                <NumberField value={laborRate} onChange={(v) => setLaborRate(v)} />
              </Field>
              <Field label="Commission %">
                <NumberField value={commission} onChange={(v) => setCommission(v)} />
              </Field>
              <Field label="Adjust labor %">
                <NumberField
                  min={-100}
                  value={adjustLaborPct}
                  onChange={(v) => setAdjustLaborPct(v)}
                />
              </Field>
              <Field label="Adjust setup %">
                <NumberField
                  min={-100}
                  value={adjustSetupPct}
                  onChange={(v) => setAdjustSetupPct(v)}
                />
              </Field>
              <Field label="Adjust inspection %">
                <NumberField
                  min={-100}
                  value={adjustInspectionPct}
                  onChange={(v) => setAdjustInspectionPct(v)}
                />
              </Field>
              <Field label="Labor template">
                <PickOne
                  value={laborTemplateName || "None"}
                  options={laborTemplateOptions}
                  onChange={(v) => {
                    if (
                      bidId &&
                      laborTemplateName !== (v === "None" ? "" : v) &&
                      !window.confirm(
                        "Are you sure you want to change your labor template? This will override all manually entered labor settings.",
                      )
                    )
                      return;
                    applyTemplate(v === "None" ? "" : v);
                  }}
                />
              </Field>
              <Field label="Per-diem $/man-day">
                <NumberField value={perDiem} onChange={(v) => setPerDiem(v)} />
              </Field>
              <div className="flex w-full flex-wrap items-center gap-x-6 gap-y-2 pt-1">
                <div className="flex items-center gap-2">
                  <Switch id="taxex" checked={taxExempt} onCheckedChange={setTaxExempt} />
                  <Label htmlFor="taxex" className="text-xs">
                    Tax exempt
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="pdim"
                    checked={perDiemInMarkup}
                    onCheckedChange={setPerDiemInMarkup}
                  />
                  <Label htmlFor="pdim" className="text-xs">
                    Per-diem in markup
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="commim"
                    checked={commissionInMarkup}
                    onCheckedChange={setCommissionInMarkup}
                  />
                  <Label htmlFor="commim" className="text-xs">
                    Commission in markup
                  </Label>
                </div>
              </div>
              <div className="flex w-full flex-wrap items-center gap-x-6 gap-y-2">
                <span className="text-xs font-medium text-muted-foreground">Discounts:</span>
                <div className="flex items-center gap-2">
                  <Switch
                    id="disc-prepay"
                    checked={prepayDiscount}
                    onCheckedChange={setPrepayDiscount}
                  />
                  <Label htmlFor="disc-prepay" className="text-xs">
                    Prepay (−5%)
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="disc-std"
                    checked={stdSizeDiscount}
                    onCheckedChange={setStdSizeDiscount}
                  />
                  <Label htmlFor="disc-std" className="text-xs">
                    Standard sheet (−4%, ≥50k sf)
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="disc-vol"
                    checked={volumeDiscount}
                    onCheckedChange={setVolumeDiscount}
                  />
                  <Label htmlFor="disc-vol" className="text-xs">
                    Volume (−5%, &gt;100k sf)
                  </Label>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Warranty</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end gap-4">
              <Field label="Warranty type">
                <PickOne
                  value={warrantyName || "None"}
                  options={warrantyOptions}
                  onChange={(v) => setWarrantyName(v === "None" ? "" : v)}
                />
              </Field>
              {effHighWind?.isHighWind ? (
                <Field label={`Max Expected Wind (${effHighWind.termYears} yr high-wind warranty)`}>
                  <PickOne
                    value={MAX_WIND_OPTIONS.find((o) => o.band === effHighWind.band)?.label ?? "—"}
                    options={["—", ...MAX_WIND_OPTIONS.map((o) => o.label)]}
                    onChange={(v) =>
                      setMaxWindExpected(MAX_WIND_OPTIONS.find((o) => o.label === v)?.value)
                    }
                  />
                </Field>
              ) : (
                <p className="pb-2 text-xs text-muted-foreground">
                  Not a high-wind warranty (the warranty itself carries the high-wind flag and
                  term).
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className={step === 9 ? "space-y-6" : "hidden"} data-bid-step="review" {...ro}>
          {result && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">Estimate Review</CardTitle>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowPricingSettings((v) => !v)}
                >
                  {showPricingSettings ? "Hide settings" : "Settings (warranty, labor rate…)"}
                </Button>
              </CardHeader>
              <CardContent>
                {customer.notes.trim() !== "" && (
                  <p className="mb-3 rounded-md border bg-muted/40 px-3 py-2 text-xs">
                    <span className="font-medium">Notes (from Setup):</span> {customer.notes}
                  </p>
                )}
                {customer.perDiemChart && (
                  /* The Setup step's per-diem chart (§22.49) — informational, not in the ledger. */
                  <div className="mb-3 rounded-md border bg-muted/40 px-3 py-2 text-xs">
                    <PerDiemChartView chart={normalizePerDiemChart(customer.perDiemChart)} />
                  </div>
                )}
                <EstimateReviewLedger
                  ledger={result.ledger}
                  est={result.r}
                  stats={reviewStats}
                  discounts={{
                    prepay: prepayDiscount,
                    std: stdSizeDiscount,
                    volume: volumeDiscount,
                    onPrepay: setPrepayDiscount,
                    onStd: setStdSizeDiscount,
                    onVolume: setVolumeDiscount,
                  }}
                  markup={{
                    mode: markupMode,
                    value: markup,
                    onChange: (m, val) => {
                      setMarkupMode(m);
                      setMarkup(val);
                    },
                  }}
                  perDiem={{
                    rate: perDiem,
                    onChange: setPerDiem,
                    chartAddOn: result.perDiemChartAddOn,
                  }}
                  commission={{ pct: commission, onChange: setCommission }}
                  extraShipping={{ value: extraShipping, onChange: setExtraShipping }}
                  onOpenSettings={() => setShowPricingSettings(true)}
                />
              </CardContent>
            </Card>
          )}
          {result && (
            <Collapsible open={orderOpen} onOpenChange={setOrderOpen} asChild>
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CollapsibleTrigger asChild>
                      <button
                        type="button"
                        className="flex items-center gap-2 text-left"
                        title={orderOpen ? "Collapse" : "Expand"}
                      >
                        <ChevronRight
                          className={`h-4 w-4 transition-transform ${orderOpen ? "rotate-90" : ""}`}
                        />
                        <CardTitle className="text-base">Order list</CardTitle>
                        {priceTargets && (
                          <span className="text-xs font-normal text-muted-foreground">
                            {orderList.length} product{orderList.length === 1 ? "" : "s"} ·{" "}
                            {toBuyCount(orderList)} to buy
                          </span>
                        )}
                      </button>
                    </CollapsibleTrigger>
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        disabled={orderList.length === 0}
                        onClick={printOrderList}
                        title="Opens a print view — choose Save as PDF in the print dialog"
                      >
                        Print / PDF
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        disabled={orderList.length === 0}
                        onClick={() => void exportOrderExcel()}
                      >
                        Excel
                      </Button>
                    </div>
                  </div>
                  <CollapsibleContent>
                    <CardDescription>
                      What this bid needs to buy, from the same lines it bills. Where Inventory has
                      the product on hand, &quot;Use from inventory&quot; takes it off the shelf for
                      this job (written to the Inventory ledger) and &quot;To buy&quot; drops by
                      that much; the price never changes.
                      {bidId ? (
                        <>
                          {" "}
                          <Link
                            to="/inventory"
                            search={{ bid: bidId }}
                            className="underline underline-offset-2"
                          >
                            Put this bid's leftovers in inventory
                          </Link>
                        </>
                      ) : (
                        " Save the bid to pull from stock."
                      )}
                    </CardDescription>
                  </CollapsibleContent>
                </CardHeader>
                <CollapsibleContent>
                  <CardContent className="space-y-2 text-sm">
                    {orderListError ? (
                      <p className="text-xs text-destructive">
                        The order list could not be built: {orderListError}
                      </p>
                    ) : orderList.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {!result ? "Loading…" : "Nothing to order yet."}
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Product</TableHead>
                              <TableHead className="text-right">Needed</TableHead>
                              <TableHead
                                className="text-right"
                                title="Catalog price for one unit of the product — the figure the bid prices from"
                              >
                                Price each
                              </TableHead>
                              <TableHead
                                className="text-right"
                                title="Price each × Needed — what this material costs for the whole job, before anything taken from inventory"
                              >
                                Material total
                              </TableHead>
                              <TableHead
                                className="text-right"
                                title="Taken from inventory for this bid — already subtracted from To buy"
                              >
                                From inventory
                              </TableHead>
                              <TableHead className="text-right">On hand</TableHead>
                              <TableHead className="text-right">To buy</TableHead>
                              <TableHead className="w-[250px]">Use inventory</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {(
                              [
                                "Membrane",
                                "Underlayment",
                                "Fasteners",
                                "Adhesives",
                                "Accessories",
                              ] as const
                            )
                              .filter((g) => orderList.some((l) => l.group === g))
                              .map((g) => (
                                <Fragment key={g}>
                                  <TableRow className="bg-muted/40">
                                    <TableCell colSpan={8} className="py-1 text-xs font-semibold">
                                      {g}
                                    </TableCell>
                                  </TableRow>
                                  {orderList
                                    .filter((l) => l.group === g)
                                    .map((l, idx) => (
                                      <TableRow key={`${g}-${idx}`}>
                                        <TableCell className="text-xs">
                                          {l.name}
                                          {!l.cell && (
                                            <span
                                              className="ml-1 text-[10px] text-muted-foreground"
                                              title="No catalog product matched this line, so stock cannot be applied"
                                            >
                                              (no stock match)
                                            </span>
                                          )}
                                        </TableCell>
                                        <TableCell className="text-right text-xs tabular-nums">
                                          {describeOrderQty(l, l.needed)}
                                          {l.pieces !== undefined && (
                                            <span className="ml-1 text-[10px] text-muted-foreground">
                                              ({l.pieces.toLocaleString()} pcs)
                                            </span>
                                          )}
                                        </TableCell>
                                        <TableCell
                                          className="text-right text-xs tabular-nums"
                                          data-col="price-each"
                                        >
                                          {l.unitPrice === undefined ? (
                                            <span
                                              className="text-muted-foreground"
                                              title="The catalog has no price for this product"
                                            >
                                              —
                                            </span>
                                          ) : (
                                            <>
                                              {orderMoney(l.unitPrice)}
                                              <span className="ml-1 text-[10px] text-muted-foreground">
                                                / {l.unit}
                                              </span>
                                            </>
                                          )}
                                        </TableCell>
                                        <TableCell
                                          className="text-right text-xs tabular-nums"
                                          data-col="material-total"
                                        >
                                          {l.total === undefined ? (
                                            <span className="text-muted-foreground">—</span>
                                          ) : (
                                            orderMoney(l.total)
                                          )}
                                        </TableCell>
                                        <TableCell className="text-right text-xs tabular-nums">
                                          {l.pulled > 0 ? describeOrderQty(l, l.pulled) : "—"}
                                        </TableCell>
                                        <TableCell className="text-right text-xs tabular-nums">
                                          {l.stockUnit ? (
                                            <span
                                              className="text-muted-foreground"
                                              title={`Inventory counts this product in ${l.stockUnit}, the bid needs ${l.unit} — not netted`}
                                            >
                                              shelf in {l.stockUnit}
                                            </span>
                                          ) : l.onHand !== undefined ? (
                                            describeOrderQty(l, l.onHand)
                                          ) : (
                                            "—"
                                          )}
                                        </TableCell>
                                        <TableCell
                                          className={`text-right text-xs font-semibold tabular-nums ${l.toBuy === 0 ? "text-green-700 dark:text-green-400" : ""}`}
                                        >
                                          {describeOrderQty(l, l.toBuy)}
                                        </TableCell>
                                        <TableCell className="text-xs">
                                          {l.cell && (l.pullable > 0 || l.pulled > 0) && (
                                            <div className="flex items-center gap-1">
                                              {l.pullable > 0 && (
                                                <>
                                                  <Input
                                                    type="number"
                                                    inputMode="decimal"
                                                    step="any"
                                                    min={0}
                                                    max={l.pullable}
                                                    className="h-7 w-20 text-xs"
                                                    placeholder={String(
                                                      Math.round(l.pullable * 1000) / 1000,
                                                    )}
                                                    value={pullQty[pullKey(l)] ?? ""}
                                                    onChange={(e) =>
                                                      setPullQty((p) => ({
                                                        ...p,
                                                        [pullKey(l)]: e.target.value,
                                                      }))
                                                    }
                                                    disabled={!bidId || readOnly}
                                                    title={
                                                      bidId
                                                        ? `How much of the ${describeOrderQty(l, l.onHand ?? 0)} in inventory to use on this job (up to ${describeOrderQty(l, l.pullable)})`
                                                        : "Save the bid first"
                                                    }
                                                  />
                                                  <Button
                                                    size="sm"
                                                    variant="outline"
                                                    className="h-7 px-2 text-xs"
                                                    disabled={
                                                      !bidId || readOnly || pulling === pullKey(l)
                                                    }
                                                    onClick={() => {
                                                      const raw = pullQty[pullKey(l)];
                                                      const n =
                                                        raw && raw.trim() !== ""
                                                          ? Number(raw)
                                                          : l.pullable;
                                                      if (!Number.isFinite(n) || n <= 0) return;
                                                      void recordPull(
                                                        l,
                                                        "consumed",
                                                        Math.min(n, l.pullable),
                                                      );
                                                    }}
                                                  >
                                                    Use from inventory
                                                  </Button>
                                                </>
                                              )}
                                              {l.pulled > 0 && (
                                                <Button
                                                  size="sm"
                                                  variant="ghost"
                                                  className="h-7 px-2 text-xs"
                                                  disabled={
                                                    !bidId || readOnly || pulling === pullKey(l)
                                                  }
                                                  title="Put everything this bid took from inventory back on the shelf"
                                                  onClick={() =>
                                                    void recordPull(l, "released", l.pulled)
                                                  }
                                                >
                                                  Put back
                                                </Button>
                                              )}
                                            </div>
                                          )}
                                        </TableCell>
                                      </TableRow>
                                    ))}
                                </Fragment>
                              ))}
                            {(() => {
                              const t = orderListTotal(orderList);
                              return (
                                <TableRow className="border-t-2" data-row="material-total">
                                  <TableCell colSpan={2} className="text-xs font-semibold">
                                    Material total
                                    <span className="ml-1 font-normal text-muted-foreground">
                                      (price each × needed)
                                    </span>
                                  </TableCell>
                                  <TableCell />
                                  <TableCell className="text-right text-xs font-semibold tabular-nums">
                                    {orderMoney(t.total)}
                                  </TableCell>
                                  <TableCell
                                    colSpan={4}
                                    className="text-[10px] text-muted-foreground"
                                  >
                                    {t.unpriced > 0 &&
                                      `${t.unpriced} product${t.unpriced === 1 ? " has" : "s have"} no catalog price and ${t.unpriced === 1 ? "is" : "are"} not in the total`}
                                  </TableCell>
                                </TableRow>
                              );
                            })()}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                    {(bidPulls ?? []).length > 0 && (
                      <div className="mt-3 space-y-1 text-xs">
                        <p className="font-medium">Taken from inventory for this bid</p>
                        <ul className="space-y-0.5 text-muted-foreground">
                          {(bidPulls ?? []).map((m) => (
                            <li key={m.id}>
                              {new Date(m.created_at).toLocaleDateString()} ·{" "}
                              {m.created_by_name ?? "someone"} ·{" "}
                              <span
                                className={m.qty < 0 ? "" : "text-green-700 dark:text-green-400"}
                              >
                                {m.qty < 0 ? "took" : "returned"} {Math.abs(m.qty)} {m.unit}
                              </span>{" "}
                              {m.row_label}
                              {m.price_col !== "price" ? ` · ${m.price_col}` : ""}
                              {m.note ? ` — ${m.note}` : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </CardContent>
                </CollapsibleContent>
              </Card>
            </Collapsible>
          )}
        </div>

        <div className="flex items-center justify-between border-t pt-4">
          {/* Previous / Next only move between steps (owner, Nov 4: "just be next"); the bid is
              saved with Save, or when leaving the page with changes. */}
          <Button
            variant="outline"
            disabled={step === 0}
            title="Goes back a step"
            onClick={() => goStep(step - 1)}
          >
            <ChevronLeft className="mr-1 h-4 w-4" /> Previous
          </Button>
          <span className="hidden text-xs text-muted-foreground sm:inline">
            Step {step + 1} of {STEPS.length} — {STEPS[step]!.label}
            {dirty && (
              <span className="ml-2 font-medium text-amber-600 dark:text-amber-400">
                · Unsaved changes
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            {STEPS[step]?.key === "review" && exportMenu({})}
            {step < STEPS.length - 1 && (
              <Button onClick={() => goStep(step + 1)} title="Moves on a step">
                Next <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>

      <UpdateBidDialog
        open={updateOpen}
        onOpenChange={setUpdateOpen}
        pricingStale={pricingStale}
        frozenAsOf={frozenAsOf}
        underlaymentQuoteCount={
          Object.values(underlaymentPriceOverrides).filter((v) => v > 0).length
        }
        ndlOverrides={countNonDlOverrides(nonDlCalc)}
        laborTemplateName={laborTemplateName}
        formulasVersion={formulasVersion}
        latestFormulasVersion={CURRENT_FORMULAS_VERSION}
        onApply={applyUpdateOptions}
      />
      {bidId && (
        <DocumentsPanel
          kind="bid"
          bidId={bidId}
          recordLabel={bidName.trim() || "Untitled bid"}
          open={documentsOpen}
          onOpenChange={setDocumentsOpen}
        />
      )}
      <div id="bid-total-panel" className="space-y-3 lg:sticky lg:top-4 lg:self-start">
        {/* The status strip (owner, Oct 26: the rail was "very busy"; then "lets have the bid due
            beside the status … below that the notifications, document, and export in that order
            with the small square buttons"): Bid due and Status side by side, the three square
            buttons under them. */}
        {/* The date box keeps its natural width (owner, Oct 26: "the date is still a bit cut off").
            Wider and a little less padding inside since the text grew 15% (Nov 13): at 9.5rem
            the calendar icon was cut. Wider again below the md width, where a form box's text is
            a size larger. */}
        <div className="grid grid-cols-[11.5rem_1fr] items-end gap-2 md:grid-cols-[10rem_1fr]">
          {/* Owner, Oct 12: "at the origination of bids we should have a bid due date required so
            we can also have those show on this week, overdue, etc" — the row's due_date, beside
            Status. Required on the first save (handleSave rings it and says so); a bid from before
            due dates existed is not blocked but gets an amber ring, the hint in its tooltip. */}
          <div className="min-w-0 space-y-1" data-field="bid-due">
            <Label htmlFor="bid-due-date" className="text-xs">
              Bid due
            </Label>
            <Input
              id="bid-due-date"
              ref={dueDateRef}
              type="date"
              className={`h-9 w-full px-2 ${dueDateMissing ? "border-destructive ring-2 ring-destructive/40" : bidId && !bidDueDate ? "border-amber-500 ring-1 ring-amber-500/40" : ""}`}
              value={bidDueDate}
              onChange={(e) => {
                const v = e.target.value;
                setBidDueDate(v);
                if (v) setDueDateMissing(false);
                dayTyped(() => void autoSaveDueDate(v));
              }}
              onBlur={(e) => {
                const v = e.target.value;
                dayLeft(() => void autoSaveDueDate(v));
              }}
              disabled={readOnly}
              required={!bidId}
              aria-invalid={dueDateMissing || undefined}
              aria-describedby={dueDateMissing ? "bid-due-hint" : undefined}
              title={
                bidId && !bidDueDate
                  ? BID_NO_DUE_HINT
                  : "When the bid must go out. Draft bids sit on Work Overview by this day."
              }
            />
            {dueDateMissing && (
              <p id="bid-due-hint" className="text-[11px] font-medium text-destructive">
                Give the bid a due date before saving
              </p>
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <Label className="text-xs">Status</Label>
            <Select value={bidStatus} onValueChange={changeStatus} disabled={readOnly}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BID_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Owner, Oct 21: the day the bid was won (bids.won_on), the Margin report's day for
                it; today's office day when Won is picked here, changeable any time after. */}
            {bidStatus === "won" && (
              <div className="flex items-center gap-2" data-field="bid-won-on">
                <Label htmlFor="bid-won-on" className="text-xs whitespace-nowrap">
                  Won on
                </Label>
                <Input
                  id="bid-won-on"
                  type="date"
                  className="h-8 w-[9.5rem] text-xs"
                  value={wonOnDay}
                  onChange={(e) => {
                    const v = e.target.value;
                    setWonOnDay(v);
                    if (completeDay(v) && v) dayTyped(() => void autoSaveStatus("won", null, v));
                  }}
                  onBlur={(e) => {
                    const v = e.target.value;
                    if (completeDay(v) && v) dayLeft(() => void autoSaveStatus("won", null, v));
                  }}
                  disabled={readOnly}
                  title="The day the bid was won. The Margin report counts it on this day."
                />
              </div>
            )}
            {bidStatus === "lost" && (
              <p className="text-[11px] text-muted-foreground">
                Lost: {lostReason ?? "reason not known"}
              </p>
            )}
            {/* Owner, Nov 13: the whole chain in one line — opportunity › inspection › this bid —
                each part a link. Until there is one to show (the reader sees nothing before this
                bid) the two "From …" lines stand as before. */}
            <WorkChainLine
              kind="bid"
              id={fromOpportunityId || fromInspectionId ? bidId : null}
              className="text-[11px]"
            >
              {fromOpportunity.data && (
                <p
                  className="truncate text-[11px] text-muted-foreground"
                  data-line="from-opportunity"
                >
                  <Link
                    to="/opportunities"
                    search={{ id: fromOpportunity.data.id }}
                    className="hover:underline"
                    title="Open the opportunity. Submitted / Won / Lost here move its status; its own status leaves this bid alone."
                  >
                    {fromOpportunityLine(fromOpportunity.data.title)}
                  </Link>
                </p>
              )}
              {fromInspection.data && (
                <p
                  className="truncate text-[11px] text-muted-foreground"
                  data-line="from-inspection"
                >
                  <Link
                    to="/service"
                    search={{ id: fromInspection.data.id }}
                    className="hover:underline"
                    title="Open the inspection ticket this bid was started from."
                  >
                    {fromInspectionLine(fromInspection.data)}
                  </Link>
                </p>
              )}
            </WorkChainLine>
            {others.dialog}
            {askLost && (
              <LostReasonDialog
                open
                bidName={bidName || "This bid"}
                initial={lostReason}
                onCancel={() => setAskLost(false)}
                onConfirm={(reason) => {
                  setBidStatus("lost");
                  setLostReason(reason);
                  setAskLost(false);
                  void autoSaveStatus("lost", reason, "");
                }}
              />
            )}
          </div>
        </div>
        {/* The square buttons (owner, Oct 26): the reminder bell, Documents (the CenterPoint-style
            document generator — proposals and letters for this bid, each made by a click here;
            nothing is generated on its own), Export. */}
        <div className="flex items-center gap-2" data-field="bid-rail-buttons">
          <Button
            type="button"
            variant={bidReminderOn ? "secondary" : "outline"}
            size="icon"
            className="h-9 w-9"
            aria-label={reminderOpen ? "Hide the reminder" : "Reminder"}
            aria-expanded={reminderOpen}
            title={
              bidReminderOn
                ? `Reminder on ${bidReminderOn}${bidReminderNote.trim() ? `: ${bidReminderNote.trim()}` : ""}`
                : "Set a reminder for this bid (owner, Oct 13)"
            }
            onClick={() => setReminderOpen((o) => !o)}
          >
            {bidReminderOn ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9"
            onClick={() => setDocumentsOpen(true)}
            disabled={!bidId}
            aria-label="Documents"
            title={
              bidId
                ? "Documents for this bid: proposals and letters"
                : "Save the bid first — documents hang off a saved bid"
            }
          >
            <FileText className="h-4 w-4" />
          </Button>
          {exportMenu({ size: "icon", className: "h-9 w-9", iconOnly: true })}
        </div>
        {/* Owner, Oct 13: "can we have users who set a bid set up a custom reminder on there as
            well on setup?" — the row's reminder_on / reminder_note, behind the bell. On that day
            whoever started the bid gets "Bid reminder: <name>" with the note, whatever the status
            (bids-notify.server.ts); once it went, "Reminded <day>" shows here and a new day can be
            picked (changing the date re-arms it). Clearing the date clears the note. */}
        {reminderOpen && (
          <div className="flex flex-wrap items-end gap-2" data-field="bid-reminder">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="bid-reminder-on" className="text-xs">
                Remind me on
              </Label>
              <Input
                id="bid-reminder-on"
                type="date"
                className="h-9 w-[10.5rem]"
                value={bidReminderOn}
                onChange={(e) => {
                  setBidReminderOn(e.target.value);
                  if (!e.target.value) setBidReminderNote("");
                }}
                disabled={readOnly}
                title="A day to be reminded about this bid, whatever its status. Blank = no reminder."
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <Label htmlFor="bid-reminder-note" className="text-xs">
                About
              </Label>
              <Input
                id="bid-reminder-note"
                className="h-9"
                value={bidReminderNote}
                maxLength={BID_REMINDER_NOTE_MAX}
                placeholder={BID_REMINDER_NOTE_PLACEHOLDER}
                onChange={(e) => setBidReminderNote(e.target.value)}
                disabled={readOnly || !bidReminderOn}
                title="What the reminder is about — the notice's text."
              />
            </div>
            {loadedBid?.reminded_at && (loadedBid.reminder_on ?? "") === bidReminderOn && (
              <p className="w-full text-[11px] text-muted-foreground" data-line="bid-reminded">
                {bidRemindedLine(loadedBid.reminded_at)} — pick a new day for another reminder.
              </p>
            )}
          </div>
        )}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 py-3">
            <div className="min-w-0">
              <CardTitle className="text-base">Bid total</CardTitle>
              {!bidTotalOpen && result && (
                <p className="flex items-center gap-1.5 text-lg font-semibold tabular-nums">
                  {money(result.r.money.grandTotal)}
                  {openInputWarnings.length > 0 && (
                    <AlertTriangle
                      className="h-4 w-4 text-amber-500"
                      aria-label={`${openInputWarnings.length} input warning(s)`}
                    />
                  )}
                </p>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 px-2"
              onClick={toggleBidTotal}
              aria-expanded={bidTotalOpen}
              aria-controls="bid-total-body"
            >
              {bidTotalOpen ? (
                <>
                  <ChevronUp className="mr-1 h-4 w-4" /> Minimize
                </>
              ) : (
                <>
                  <ChevronDown className="mr-1 h-4 w-4" /> Details
                </>
              )}
            </Button>
          </CardHeader>
          {/* An adhesive the bid uses with no price bills $0 (owner, Oct 30: the Somerset bid's
              TECH-Bond line sat at $0 behind a small amber line in the folded details). Red and
              outside the fold, so it shows whether the details are open or not. */}
          {adhesiveGaps.length > 0 && (
            <div
              role="alert"
              data-line="adhesive-price-gap"
              className="mx-6 mb-3 space-y-1 rounded-md border border-red-500/50 bg-red-500/10 p-2 text-sm text-red-700 dark:text-red-300"
            >
              {adhesiveGaps.map((g) => (
                <p key={g.name} className="flex gap-1.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  {adhesivePriceGapText(g, frozenAsOf !== null)}
                </p>
              ))}
            </div>
          )}
          <CardContent id="bid-total-body" className={bidTotalOpen ? "space-y-3" : "hidden"}>
            {frozenAsOf !== null && pricingStale && (
              <div className="rounded-md border border-sky-500/40 bg-sky-500/10 p-2 text-xs">
                Priced with management data frozen{" "}
                {frozenAsOf ? `on ${new Date(frozenAsOf).toLocaleDateString()}` : "at save"} —
                pricing or labor has changed since. Use &quot;Update pricing &amp; labor&quot;
                above.
              </div>
            )}
            {/* Each yellow notice has its own dismiss (owner, Nov 19); "Show N dismissed" brings
                them back. */}
            {result?.warnings.length ? (
              <BidNoticeList
                title="Check inputs"
                notices={result.warnings}
                dismissed={dismissedNotices}
                onDismissed={setDismissedNotices}
                readOnly={readOnly}
              />
            ) : null}
            {result && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Line</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {/* Duro-Last material (dTotals[0]) less every other Duro-Last bucket shown on
                      its own row below — the calculated accessory screens' material (edge terms,
                      flashing, fasteners, ARP) is Accessories, not membrane. */}
                  <Row
                    label="Membrane material"
                    v={money(
                      (result.r.money.dTotals[0] ?? 0) -
                        accessoryTotal -
                        (result.accessories?.totalCost ?? 0) -
                        result.arpMaterial -
                        result.parapetMaterial -
                        result.curbMaterial -
                        result.metalsMaterial -
                        result.adhesiveMaterial -
                        result.slipSheetMaterial,
                    )}
                  />
                  {result.slipSheetMaterial > 0 && (
                    <Row
                      label="Slip sheets (Duro-Last material)"
                      v={money(result.slipSheetMaterial)}
                    />
                  )}
                  {result.parapetMaterial > 0 && (
                    <Row label="Parapet material" v={money(result.parapetMaterial)} />
                  )}
                  {result.curbMaterial > 0 && (
                    <Row label="Curb material" v={money(result.curbMaterial)} />
                  )}
                  {/* Nov 24 (owner: metals price editable on the bid): the row says when its
                      amount holds prices typed on this bid, and stays when they bring it to $0. */}
                  {(result.metalsMaterial > 0 || metalsTypedCount(result.metalsScreen) > 0) && (
                    <Row
                      label={metalsMaterialLabel(metalsTypedCount(result.metalsScreen))}
                      v={money(result.metalsMaterial)}
                    />
                  )}
                  {result.adhesiveMaterial > 0 && (
                    <Row label="Adhesive material" v={money(result.adhesiveMaterial)} />
                  )}
                  {accessoryTotal + (result.accessories?.totalCost ?? 0) + result.arpMaterial >
                    0 && (
                    <Row
                      label="Accessories"
                      v={money(
                        accessoryTotal + (result.accessories?.totalCost ?? 0) + result.arpMaterial,
                      )}
                    />
                  )}
                  {(result.r.money.dTotals[6] ?? 0) > 0 && (
                    <Row label="Underlayment" v={money(result.r.money.dTotals[6] ?? 0)} />
                  )}
                  {(result.r.money.dTotals[7] ?? 0) > 0 && (
                    <Row
                      label="Other material (non-DL)"
                      v={money(result.r.money.dTotals[7] ?? 0)}
                    />
                  )}
                  {/* APPLIED discounts only (d[4]−d[0]); the candidate d[1..3] values exist even
                      when their toggles are off and must not be displayed as if applied. */}
                  {(result.r.money.dTotals[4] ?? 0) - (result.r.money.dTotals[0] ?? 0) < 0 && (
                    <Row
                      label="Discounts"
                      v={money((result.r.money.dTotals[4] ?? 0) - (result.r.money.dTotals[0] ?? 0))}
                    />
                  )}
                  {(result.r.money.dTotals[5] ?? 0) > 0 && (
                    <Row label="Warranty" v={money(result.r.money.dTotals[5] ?? 0)} />
                  )}
                  {/* Material-only sales tax lives INSIDE Purchases (legacy §4.1); surface it so
                      the visible lines sum to Subtotal 1. d[8] − d[4..7] isolates it. */}
                  {(() => {
                    const dd = result.r.money.dTotals;
                    const matTax =
                      (dd[8] ?? 0) - (dd[4] ?? 0) - (dd[5] ?? 0) - (dd[6] ?? 0) - (dd[7] ?? 0);
                    return matTax > 0.005 ? (
                      <Row label="Sales tax (material)" v={money(matTax)} />
                    ) : null;
                  })()}
                  {(result.r.money.dTotals[9] ?? 0) > 0 && (
                    <Row label="Shipping" v={money(result.r.money.dTotals[9] ?? 0)} />
                  )}
                  <Row label="Labor" v={money(result.r.laborSubtotal1)} />
                  {result.r.laborSubtotal2 > 0 && (
                    <Row label="Subs & services" v={money(result.r.laborSubtotal2)} />
                  )}
                  <Row label="Subtotal 1" v={money(result.r.money.subtotal1)} />
                  <Row
                    label={`Markup (${MARKUP_LABELS[markupMode]})`}
                    v={money(result.r.money.markupValue)}
                  />
                  <Row label="Subtotal 2" v={money(result.r.money.subtotal2)} />
                  <Row label="Commission" v={money(result.r.money.commissionValue)} />
                  {perDiem > 0 && !perDiemInMarkup && (
                    <Row label="Per-diem" v={money(result.r.money.dTotals[17] ?? 0)} />
                  )}
                  <Row label="Sales tax" v={money(result.r.money.taxCharged)} />
                  <TableRow className="font-semibold">
                    <TableCell>Bid total</TableCell>
                    <TableCell className="text-right">{money(result.r.money.grandTotal)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            )}
            {result && (
              <div className="space-y-1 border-t pt-2 text-xs text-muted-foreground">
                <div className="flex justify-between">
                  <span>Membrane sq ft</span>
                  <span>{result.r.sqFtTotalMembrane.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span>Install hours</span>
                  <span>{result.r.installHours.toFixed(2)}</span>
                </div>
                {accessoryLaborHours > 0 && (
                  <div className="flex justify-between">
                    <span>Accessory hours</span>
                    <span>{accessoryLaborHours.toFixed(2)}</span>
                  </div>
                )}
                {result.r.parapetLaborHours > 0 && (
                  <div className="flex justify-between">
                    <span>Parapet hours</span>
                    <span>{result.r.parapetLaborHours.toFixed(2)}</span>
                  </div>
                )}
                {result.r.curbLaborHours > 0 && (
                  <div className="flex justify-between">
                    <span>Curb hours</span>
                    <span>{result.r.curbLaborHours.toFixed(2)}</span>
                  </div>
                )}
                {result.r.underlaymentLaborHours > 0 && (
                  <div className="flex justify-between">
                    <span>Underlayment hours</span>
                    <span>{result.r.underlaymentLaborHours.toFixed(2)}</span>
                  </div>
                )}
                {result.ownRateHours > 0 && (
                  <div className="flex justify-between">
                    <span>Metals &amp; non-DL hours</span>
                    <span>{result.ownRateHours.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Man-days</span>
                  <span>{result.r.money.totalManDays.toFixed(2)}</span>
                </div>
                {result.r.tearOffLaborHours > 0 && (
                  <div className="flex justify-between">
                    <span>Tear-off hours</span>
                    <span>{result.r.tearOffLaborHours.toFixed(2)}</span>
                  </div>
                )}
                {result.r.disposalUnits > 0 && (
                  <div className="flex justify-between">
                    <span>Disposal units</span>
                    <span>{result.r.disposalUnits}</span>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
        {/* The accessories summary only while on the Accessories step (owner, Oct 26). */}
        {step === 5 && (
          <AccessorySummaryCard
            result={result?.accessories}
            // Adhesives, then the Non-DL TPO / EPDM groups' rows and every group's Other picks,
            // grouped under their family label.
            extraLines={[
              ...(result?.adhesiveLines ?? []),
              ...familyReviewLines(familyResults, otherAccessories),
            ]}
            laborRate={laborRate}
          />
        )}
        {/* Admins and managers: the bid's History (audit_log; owner, Oct 12), folded, at the
            foot of the total panel. AuditHistory renders nothing for anyone else. */}
        {bidId && <AuditHistory entity="bid" entityId={bidId} className="px-1 text-xs" />}
      </div>

      {/* Mobile: the live total stays in reach on every step (the panel itself sits at the
          bottom of the page on small screens). */}
      {result && (
        <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t bg-background/95 px-4 py-2 backdrop-blur lg:hidden">
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            Bid total
            {openInputWarnings.length > 0 && (
              <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            )}
          </span>
          <span className="font-semibold tabular-nums">{money(result.r.money.grandTotal)}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (!bidTotalOpen) toggleBidTotal();
              document.getElementById("bid-total-panel")?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            Details
          </Button>
        </div>
      )}
    </div>
  );
}

/** Legacy-style numbered group box ("1. General Info", "2. Labor & Markup Setup", …). */
function LegacyGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border p-3">
      <p className="mb-2 text-xs font-semibold">{title}</p>
      {children}
    </div>
  );
}

/**
 * Legacy-style catalog picker (mirrors the legacy Accessories screen): category tree on the
 * left, searchable item list on the right, one click to add a line.
 */
/**
 * Number input that keeps its raw text while focused — a default 0 can be backspaced or is
 * replaced by select-on-focus (legacy field behavior) — and commits the parsed number.
 */
function NumInput({
  value,
  onValue,
  min,
  className,
  disabled,
}: {
  value: number;
  onValue: (n: number) => void;
  min?: number;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <NumberField
      value={value}
      onChange={onValue}
      min={min ?? 0}
      step="any"
      className={className}
      disabled={disabled}
    />
  );
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  /** Where the box sits in its grid, when the form places it by name. */
  className?: string;
}) {
  return (
    <div className={className ? `space-y-1 ${className}` : "space-y-1"}>
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}

function PickOne({
  value,
  options,
  onChange,
  disabled,
}: {
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled ?? false}>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Row({ label, v }: { label: string; v: string }) {
  return (
    <TableRow>
      <TableCell className="text-muted-foreground">{label}</TableCell>
      <TableCell className="text-right">{v}</TableCell>
    </TableRow>
  );
}
