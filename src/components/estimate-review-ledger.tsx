/**
 * The legacy Estimate Review screen (captured 2026-08-31, shots 124824 Cost view / 124849 Labor
 * view): three side-by-side ledgers — Purchases | Labor & Services | Totals — with the bottom
 * Cost/Labor radio flipping the middle column between dollars and man-hours, checkbox "Use"
 * cells for the three discounts, and click-to-edit cells (Shipping (Other), Dollar Markup /
 * Markup percentage, Per-Diem, Sales Commission) instead of a form.
 */

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import type { EstimateResult } from "@/lib/engine/estimate";
import type { MarkupMode } from "@/lib/engine/money";
import type { LedgerRow, ReviewLedger } from "@/lib/engine/review-ledger";

const usd = (v: number) =>
  (v < 0 ? "(" : "") +
  "$" +
  Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
  (v < 0 ? ")" : "");
const hrs = (v: number) => (v === 0 ? "0" : v.toFixed(2).replace(/\.00$/, ""));
const num2 = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 2 });
/** Editable cells share one look (the legacy green cells) so the changeable items stand out. */
const EDIT_CELL = "bg-green-100 dark:bg-green-950/40";
const EDIT_LINK =
  "rounded px-1 text-primary underline decoration-dotted underline-offset-2 hover:bg-green-200/70 hover:decoration-solid dark:hover:bg-green-900/50";

/** A value cell the user clicks to edit in place (the legacy blue-link cells). */
function ClickEdit(props: {
  display: string;
  value: number;
  onCommit: (v: number) => void;
  title?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  if (!editing) {
    return (
      <button
        type="button"
        title={props.title ?? "Click to edit"}
        className={`w-full text-right tabular-nums ${EDIT_LINK}`}
        onClick={() => {
          setText(String(props.value));
          setEditing(true);
        }}
      >
        <span aria-hidden className="mr-1 text-[10px] opacity-70">
          ✎
        </span>
        {props.display}
      </button>
    );
  }
  const commit = () => {
    const n = Number(text);
    // Ledger amounts (shipping, markup, per-diem, commission) are never negative.
    if (Number.isFinite(n)) props.onCommit(Math.max(0, n));
    setEditing(false);
  };
  return (
    <input
      autoFocus
      className="w-full rounded border bg-background px-1 text-right text-xs tabular-nums"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setEditing(false);
      }}
    />
  );
}

/**
 * Legacy `frmPerDiem` ("Per Diem Charge calculator", opened from the Review's Per-Diem link):
 * Est. Man-Days (read-only), Man Days (prefilled with the estimate), Per-Diem Charge ($/man-day)
 * and Total. Days or rate edits recompute Total = Days × rate; a typed Total back-solves the
 * rate = Total / Days. OK stores the RATE (Estimate.PerDiem, Single); the review then bills
 * GoodSingle(rate × TotalManDays), so a typed flat total comes back as that total.
 */
function PerDiemCalcDialog(props: {
  open: boolean;
  onClose: () => void;
  estManDays: number;
  rate: number;
  onCommit: (rate: number) => void;
}) {
  const [days, setDays] = useState(props.estManDays);
  const [rate, setRate] = useState(props.rate);
  const [total, setTotal] = useState(Math.fround(props.rate) * Math.fround(props.estManDays));
  const f32 = Math.fround;
  const fromDays = (d: number) => {
    setDays(d);
    setTotal(f32(f32(d) * f32(rate)));
  };
  const fromRate = (r: number) => {
    setRate(r);
    setTotal(f32(f32(days) * f32(r)));
  };
  const fromTotal = (t: number) => {
    setTotal(t);
    if (days > 0) setRate(f32(f32(t) / f32(days)));
  };
  // The boxes show two decimals (owner, Dec 3, 2026: "the boxes have a ton of decimal points ...
  // we need the calculations to be correct but visually we need to round to two decimal
  // points"). Only what is shown is rounded: the days, rate and total behind them keep every
  // digit, and Ok stores the rate as worked out. A typed number is taken as typed.
  const shown2 = (n: number) => Math.round(n * 100) / 100;
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Per Diem Charge calculator</DialogTitle>
          <DialogDescription>
            Type the flat Total and the per-man-day rate is solved from your Man Days; or type the
            rate. The bid bills rate × the estimate&apos;s man-days.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-sm">
          <Label className="text-xs">Est. Man-Days :</Label>
          <span className="tabular-nums">{num2(props.estManDays)}</span>
          <Label className="text-xs">Man Days :</Label>
          <NumberField value={shown2(days)} step="0.01" className="h-8" onChange={fromDays} />
          <Label className="text-xs">Per-Diem Charge :</Label>
          <NumberField value={shown2(rate)} step="0.01" className="h-8" onChange={fromRate} />
          <Label className="text-xs">Total :</Label>
          <NumberField value={shown2(total)} step="0.01" className="h-8" onChange={fromTotal} />
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              props.onCommit(rate);
              props.onClose();
            }}
          >
            Ok
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GroupHeader({ label }: { label: string }) {
  return (
    <tr className="bg-muted/60">
      <td colSpan={2} className="px-2 py-0.5 font-semibold">
        {label}
      </td>
    </tr>
  );
}

function ItemRows({ rows, labor }: { rows: LedgerRow[]; labor?: boolean }) {
  return (
    <>
      {rows.map((r) => (
        <tr key={r.label} className="border-t border-border/40">
          <td className="py-0.5 pl-5 pr-2 text-muted-foreground">{r.label}</td>
          <td className="px-2 py-0.5 text-right tabular-nums">
            {labor ? hrs(r.hours ?? 0) : usd(r.cost)}
          </td>
        </tr>
      ))}
    </>
  );
}

export function EstimateReviewLedger(props: {
  ledger: ReviewLedger;
  est: EstimateResult;
  stats: {
    roofSqFt: number;
    membraneSqFt: number;
    parapetVertSqFt: number;
    parapetWallSqFt: number;
  };
  discounts: {
    prepay: boolean;
    std: boolean;
    volume: boolean;
    onPrepay: (v: boolean) => void;
    onStd: (v: boolean) => void;
    onVolume: (v: boolean) => void;
  };
  markup: { mode: MarkupMode; value: number; onChange: (mode: MarkupMode, value: number) => void };
  perDiem: {
    rate: number;
    onChange: (v: number) => void;
    /** Dollars the Setup per-diem chart added to the charge (owner, Oct 7); 0 / absent = none. */
    chartAddOn?: number | undefined;
  };
  commission: { pct: number; onChange: (v: number) => void };
  extraShipping: { value: number; onChange: (v: number) => void };
  /** Opens the settings panel (warranty, labor rate, templates…) — the non-grid knobs. */
  onOpenSettings: () => void;
}) {
  const { ledger, est } = props;
  const [laborView, setLaborView] = useState(false);
  const [perDiemOpen, setPerDiemOpen] = useState(false);
  const d = est.money.dTotals;
  const v = (i: number) => d[i] ?? 0;
  const g = est.money.grandTotal;

  const discountRow = (label: string, idx: number, used: boolean, onUse: (b: boolean) => void) => (
    <tr className="border-t">
      <td className="px-2 py-0.5">{label}</td>
      <td className={`w-8 text-center ${EDIT_CELL}`} title="Click to apply / remove this discount">
        <input type="checkbox" checked={used} onChange={(e) => onUse(e.target.checked)} />
      </td>
      <td className="px-2 py-0.5 text-right tabular-nums">{usd(v(idx))}</td>
    </tr>
  );

  return (
    <div className="space-y-2">
      <div className="grid gap-3 xl:grid-cols-[1fr_1fr_1.25fr]">
        {/* ── Purchases ─────────────────────────────────────────────────── */}
        <table className="h-fit w-full border text-xs">
          <thead>
            <tr className="border-b bg-muted">
              <th className="px-2 py-1 text-left">Purchases</th>
              <th className="px-2 py-1 text-right">Cost</th>
            </tr>
          </thead>
          <tbody>
            <GroupHeader label="Duro-Last" />
            <ItemRows rows={ledger.purchases.duroLast} />
            <GroupHeader label="Insulation" />
            <ItemRows rows={ledger.purchases.insulation} />
            <GroupHeader label="Non-DuroLast" />
            <ItemRows rows={ledger.purchases.nonDuroLast} />
            <GroupHeader label="Totals" />
            <tr className="border-t">
              <td className="py-0.5 pl-5 pr-2 text-muted-foreground">Materials</td>
              <td className="px-2 py-0.5 text-right tabular-nums">
                {usd(ledger.purchases.materials)}
              </td>
            </tr>
            <tr className="border-t">
              <td className="py-0.5 pl-5 pr-2 text-muted-foreground">Tax</td>
              <td className="px-2 py-0.5 text-right tabular-nums">{usd(est.money.taxCharged)}</td>
            </tr>
            <tr className="border-t">
              <td className="py-0.5 pl-5 pr-2 text-muted-foreground">Shipping (DL)</td>
              <td className="px-2 py-0.5 text-right tabular-nums">
                {usd(ledger.purchases.shippingDl)}
              </td>
            </tr>
            <tr className="border-t">
              <td className="py-0.5 pl-5 pr-2">Shipping (Other)</td>
              <td className={`px-2 py-0.5 text-right ${EDIT_CELL}`}>
                <ClickEdit
                  display={usd(props.extraShipping.value)}
                  value={props.extraShipping.value}
                  onCommit={props.extraShipping.onChange}
                  title="Extra shipping $ — click to edit"
                />
              </td>
            </tr>
          </tbody>
        </table>

        {/* ── Labor & Services (Cost ⇄ Man Hours) ───────────────────────── */}
        <table className="h-fit w-full border text-xs">
          <thead>
            <tr className="border-b bg-muted">
              <th className="px-2 py-1 text-left">Labor &amp; Services</th>
              <th className="px-2 py-1 text-right">{laborView ? "Man Hours" : "Cost"}</th>
            </tr>
          </thead>
          <tbody>
            <GroupHeader label="Duro-Last" />
            <ItemRows rows={ledger.labor.duroLast} labor={laborView} />
            <GroupHeader label="Insulation" />
            <ItemRows rows={ledger.labor.insulation} labor={laborView} />
            <GroupHeader label="Non-DuroLast" />
            <ItemRows rows={ledger.labor.nonDuroLast} labor={laborView} />
            <ItemRows
              rows={[ledger.labor.setup, ledger.labor.inspection, ledger.labor.tearOff]}
              labor={laborView}
            />
            <tr className="border-t font-semibold">
              <td className="px-2 py-0.5">Total Labor</td>
              <td className="px-2 py-0.5 text-right tabular-nums">
                {laborView
                  ? hrs(ledger.labor.totalLabor.hours ?? 0)
                  : usd(ledger.labor.totalLabor.cost)}
              </td>
            </tr>
            <GroupHeader label="Subcontractors" />
            <ItemRows rows={ledger.labor.subcontractors} labor={laborView} />
            <GroupHeader label="Services" />
            <ItemRows rows={ledger.labor.services} labor={laborView} />
            <tr className="border-t font-semibold">
              <td className="px-2 py-0.5">Total Subs. &amp; Svc</td>
              <td className="px-2 py-0.5 text-right tabular-nums">
                {laborView ? "0" : usd(ledger.labor.totalSubsSvc)}
              </td>
            </tr>
          </tbody>
        </table>

        {/* ── Totals ────────────────────────────────────────────────────── */}
        <table className="h-fit w-full border text-xs">
          <thead>
            <tr className="border-b bg-muted">
              <th className="px-2 py-1 text-left">Totals</th>
              <th className="w-8 px-1 py-1 text-center">Use</th>
              <th className="px-2 py-1 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            <TotalRowU label="Total DuroLast" value={usd(v(0))} />
            {discountRow("Prepay Discount", 1, props.discounts.prepay, props.discounts.onPrepay)}
            {discountRow(
              "Standard Sheet Size Discount",
              2,
              props.discounts.std,
              props.discounts.onStd,
            )}
            {discountRow(
              "100,000 sf Discount",
              3,
              props.discounts.volume,
              props.discounts.onVolume,
            )}
            <TotalRowU label="After Selected Discounts" value={usd(v(4))} bold />
            <tr className="border-t">
              <td className={`px-2 py-0.5 ${EDIT_CELL}`}>
                <button
                  type="button"
                  className={EDIT_LINK}
                  onClick={props.onOpenSettings}
                  title="Pick the warranty in the settings panel"
                >
                  <span aria-hidden className="mr-1 text-[10px] opacity-70">
                    ✎
                  </span>
                  Warranty Cost
                </button>
              </td>
              <td />
              <td className="px-2 py-0.5 text-right tabular-nums">{usd(v(5))}</td>
            </tr>
            <TotalRowU label="Insulation & Underlayment" value={usd(v(6))} />
            <TotalRowU label="Other Purchases" value={usd(v(7))} />
            <TotalRowU label="Sales Tax" value={usd(est.money.taxCharged)} />
            <TotalRowU label="Total Purchases" value={usd(v(8))} />
            <TotalRowU label="Total Shipping" value={usd(v(9))} />
            <TotalRowU label="Total Labor" value={usd(v(10))} />
            <TotalRowU label="Total Services" value={usd(v(11))} />
            <TotalRowU label="Subtotal 1" value={usd(est.money.subtotal1)} bold />
            <tr className="border-t">
              <td className="px-2 py-0.5">Dollar Markup</td>
              <td className={`text-center ${EDIT_CELL}`} title="Pick the markup method">
                <input
                  type="radio"
                  title="$ per man-day markup"
                  checked={props.markup.mode === 1}
                  onChange={() => props.markup.onChange(1, props.markup.value)}
                />
              </td>
              <td className={`px-2 py-0.5 text-right ${props.markup.mode === 1 ? EDIT_CELL : ""}`}>
                {props.markup.mode === 1 ? (
                  <ClickEdit
                    display={`${usd(est.money.markupValue)} (@ ${usd(props.markup.value)}/day)`}
                    value={props.markup.value}
                    onCommit={(n) => props.markup.onChange(1, n)}
                    title="$ per man-day — click to edit"
                  />
                ) : (
                  <span className="tabular-nums">{usd(est.money.markupValue)}</span>
                )}
              </td>
            </tr>
            <tr className="border-t">
              <td className="px-2 py-0.5">Markup percentage</td>
              <td className={`text-center ${EDIT_CELL}`} title="Pick the markup method">
                <input
                  type="radio"
                  title="Percentage markup (gross profit)"
                  checked={props.markup.mode !== 1}
                  onChange={() => props.markup.onChange(2, props.markup.value)}
                />
              </td>
              <td className={`px-2 py-0.5 text-right ${props.markup.mode !== 1 ? EDIT_CELL : ""}`}>
                {props.markup.mode !== 1 ? (
                  <ClickEdit
                    display={`${num2(props.markup.value)}%`}
                    value={props.markup.value}
                    onCommit={(n) => props.markup.onChange(props.markup.mode, n)}
                    title="Markup % — click to edit"
                  />
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </td>
            </tr>
            <TotalRowU label="Subtotal 2" value={usd(est.money.subtotal2)} bold />
            <tr className="border-t">
              <td className="px-2 py-0.5">Per-Diem Charge</td>
              <td />
              <td className={`px-2 py-0.5 text-right ${EDIT_CELL}`}>
                <button
                  type="button"
                  className={`w-full text-right tabular-nums ${EDIT_LINK}`}
                  title="Per Diem Charge calculator — enter a flat total or a $/man-day rate"
                  onClick={() => setPerDiemOpen(true)}
                >
                  <span aria-hidden className="mr-1 text-[10px] opacity-70">
                    ✎
                  </span>
                  {usd(est.money.perDiemValue)}
                </button>
                {(props.perDiem.chartAddOn ?? 0) > 0 && (
                  <div className="text-right text-[11px] text-muted-foreground">
                    incl. {usd(props.perDiem.chartAddOn!)} from the per diem chart
                  </div>
                )}
                {perDiemOpen && (
                  <PerDiemCalcDialog
                    open
                    onClose={() => setPerDiemOpen(false)}
                    estManDays={est.money.totalManDays}
                    rate={props.perDiem.rate}
                    onCommit={props.perDiem.onChange}
                  />
                )}
              </td>
            </tr>
            <tr className="border-t">
              <td className="px-2 py-0.5">Sales Commission</td>
              <td />
              <td className={`px-2 py-0.5 text-right ${EDIT_CELL}`}>
                <ClickEdit
                  display={usd(est.money.commissionValue)}
                  value={props.commission.pct}
                  onCommit={props.commission.onChange}
                  title="Commission % — click to edit"
                />
              </td>
            </tr>
            <TotalRowU label="Bid Total" value={usd(g)} bold />
            <tr>
              <td colSpan={3} className="py-1" />
            </tr>
            <TotalRowU label="Total Man Days" value={num2(est.money.totalManDays)} />
            <TotalRowU
              label="Price per roof sqft"
              value={props.stats.roofSqFt > 0 ? num2(g / props.stats.roofSqFt) : "0"}
            />
            <TotalRowU
              label="Price per membrane sqft"
              value={props.stats.membraneSqFt > 0 ? num2(g / props.stats.membraneSqFt) : "0"}
            />
            <TotalRowU
              label="Labor per roof sqft"
              value={
                props.stats.roofSqFt > 0 ? num2(est.laborSubtotal1 / props.stats.roofSqFt) : "0"
              }
            />
            <TotalRowU
              label="Labor per membrane sqft"
              value={
                props.stats.membraneSqFt > 0
                  ? num2(est.laborSubtotal1 / props.stats.membraneSqFt)
                  : "0"
              }
            />
            <TotalRowU label="Roof area sqft" value={num2(props.stats.roofSqFt)} />
            <TotalRowU
              label="Parapet vertical wall sqft"
              value={num2(props.stats.parapetVertSqFt)}
            />
            <TotalRowU label="Parapet total wall sqft" value={num2(props.stats.parapetWallSqFt)} />
            <TotalRowU label="Total Membrane sqft" value={num2(props.stats.membraneSqFt)} />
          </tbody>
        </table>
      </div>

      <p className="flex items-center justify-center gap-2 text-[11px] text-muted-foreground">
        <span className={`inline-block h-3 w-5 rounded-sm border ${EDIT_CELL}`} aria-hidden />
        Green cells can be changed here — click a value (✎) to edit it, tick a discount to apply it,
        pick the markup method with the radios.
      </p>
      {/* The legacy bottom radio: flips the Labor & Services column between $ and man-hours. */}
      <div className="flex justify-center gap-6 border-t pt-2 text-xs">
        <label className="flex items-center gap-1">
          <input type="radio" checked={!laborView} onChange={() => setLaborView(false)} />
          Cost
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" checked={laborView} onChange={() => setLaborView(true)} />
          Labor
        </label>
      </div>
    </div>
  );

  function TotalRowU({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
    return (
      <tr className={`border-t ${bold ? "font-semibold" : ""}`}>
        <td className="px-2 py-0.5">{label}</td>
        <td />
        <td className="px-2 py-0.5 text-right tabular-nums">{value}</td>
      </tr>
    );
  }
}
