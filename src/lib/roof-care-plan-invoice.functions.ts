/**
 * The invoice of a Roof Care plan year (owner, Nov 19: "we are going to do payment up front
 * rather than at time of service", "they can pay up front by check").
 *
 * A plan that is signed waits for its payment. One invoice for the year belongs to the plan
 * itself (invoices.roof_care_plan_id), numbered after the plan: plan 1001 is invoice RC-1001.
 * It is made as a draft, as a trade bid's is, with one line at the plan's price. The office
 * finalises it and sends it like any invoice. The day it is marked paid in full, the database
 * starts the plan (20261119600000_roof_care_pay_first.sql).
 *
 * Only someone who makes invoices can make it: the rule on invoices is the database's. A
 * technician who signs a customer up on site leaves the plan waiting, and the office makes the
 * invoice from the plan.
 */
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import type { Database, Json } from "@/integrations/supabase/types";
import { longDay } from "@/lib/followup-rules";
import {
  PLAN_INVOICE_NOT_AWAITING,
  planInvoiceLineWords,
  planName,
  planNumberLabel,
  renewalCreditSource,
  renewalStartsOn,
  renewalCreditWords,
} from "@/lib/roof-care-plan";
import { everythingIncluded, type PlanBenefitNumbers } from "@/lib/roof-care-benefits";
import { footnotesFor } from "@/lib/roof-care-email";
import { PLAN_KEYS } from "@/lib/roof-care-price";
import { accountBillTo } from "@/lib/vendors";

type Sb = SupabaseClient<Database>;

/** The one line of a plan year's invoice. A service, as labor is: not taxed. */
export function planInvoiceLine(plan: unknown, price: number) {
  const amount = Math.max(0, Number(price) || 0);
  return {
    sort: 1,
    kind: "other",
    description: planInvoiceLineWords(plan),
    qty: 1,
    unit: "ea",
    rate: amount,
    total: amount,
    // The year's cost is on the inspections' own invoices, which bill nothing.
    cost_rate: 0,
    cost_total: 0,
    on_date: null,
    source: null,
    taxable: false,
    // It prints on the customer's invoice in its own words.
    show_on_invoice: true,
  };
}

/**
 * The second line of a renewal's invoice (Nov 19): what is taken off for the inspections of
 * last plan year we did not get to. Null when nothing is.
 */
export function renewalCreditLine(planId: string, credit: number, owed: number) {
  const amount = Math.round((Number(credit) || 0) * 100) / 100;
  if (!(amount > 0)) return null;
  return {
    sort: 2,
    kind: "other",
    description: renewalCreditWords(owed),
    qty: 1,
    unit: "ea",
    rate: -amount,
    total: -amount,
    cost_rate: 0,
    cost_total: 0,
    on_date: null,
    source: renewalCreditSource(planId),
    taxable: false,
    show_on_invoice: true,
  };
}

/**
 * The words at the foot of a plan year's invoice.
 *
 * Nov 30, 2026 (owner, reading his test plan's invoice: "it doesnt say which roof care plan
 * they chose and the details dont say whats included"). It read "Roof Care plan RC-1005, for
 * one year, ...": "Roof Care" is the name of one plan and of all three together, so it did not
 * say which. Now the plan chosen is named as one of the three, and what it includes is listed
 * under it, in the words the agreement and the public page use (everythingIncluded), with the
 * plan's own numbers when they are handed in.
 */
export function planInvoiceDescription(p: {
  plan: unknown;
  plan_number: number;
  roof_sqft: number;
  /** For a renewal: the first day of the new plan year, the day after the old year's last. */
  renews_from?: string | null;
  /** The plan's own numbers (its minor repairs, leak calls, storm inspections), when known. */
  benefits?: PlanBenefitNumbers | null;
}): string {
  const size = Math.round(Number(p.roof_sqft) || 0).toLocaleString("en-US");
  const name = planName(p.plan);
  const what = `Plan ${planNumberLabel(p.plan_number)}: the ${name} plan, one of our three Roof Care plans`;
  const first = p.renews_from
    ? `${what}, renewed for one year, on about ${size} sq ft of roof. The new plan year starts ${longDay(p.renews_from)}, or the day this invoice is paid when that is later.`
    : `${what}, for one year, on about ${size} sq ft of roof. The plan year starts the day this invoice is paid.`;
  const key = PLAN_KEYS.find((k) => k === p.plan);
  if (!key) return first;
  const included = everythingIncluded(key, p.benefits ?? null);
  const notes = footnotesFor(included);
  return (
    [
      first,
      "",
      `What the ${name} plan includes:`,
      ...included.map((line) => `- ${line}`),
      ...(notes.length ? ["", ...notes] : []),
    ]
      .join("\n")
      // The printed invoice's letters have no dagger (invoices.server.ts `clean` would print a
      // question mark): the storm inspection's mark is two stars here.
      .replaceAll("†", "**")
  );
}

/**
 * The plan's invoice, made if it has none: `made` says which. Refused in plain words for a plan
 * that is not waiting for its payment. Called with the caller's sign-in.
 */
export async function makePlanInvoice(
  sb: Sb,
  planId: string,
  who: { id: string; name: string | null },
): Promise<{ id: string; made: boolean }> {
  const { data: plan, error } = await sb
    .from("roof_care_plans")
    .select(
      "id, plan, status, pay_first, plan_number, price, roof_sqft, account_id, site_id, renewed_from, renewal_credit, renewal_owed, repair_allowance, free_travel_calls, storm_included",
    )
    .eq("id", planId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!plan) throw new Error("That plan was not found");
  if (plan.status !== "awaiting_payment" || !plan.pay_first || plan.plan_number == null)
    throw new Error(PLAN_INVOICE_NOT_AWAITING);
  // The plan year's own invoices, in the order they were made (Nov 26): never the invoice of a
  // size difference, which is the plan's too (invoices.plan_part, read loose: it is newer than
  // the generated types).
  const own = async () => {
    const loose = sb as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          eq: (
            c: string,
            v: string,
          ) => Promise<{
            data: Record<string, unknown>[] | null;
            error: { message: string } | null;
          }>;
        };
      };
    };
    const { data, error: lErr } = await loose
      .from("invoices")
      .select("id, status, plan_part, created_at")
      .eq("roof_care_plan_id", plan.id);
    if (lErr) throw new Error(lErr.message);
    return (data ?? [])
      .filter((i) => i["plan_part"] !== "size")
      .sort((a, b) => String(a["created_at"] ?? "").localeCompare(String(b["created_at"] ?? "")));
  };
  const live = async () => {
    const one = (await own()).find((i) => i["status"] !== "void");
    return one ? String(one["id"]) : null;
  };
  const before = await own();
  const already = before.find((i) => i["status"] !== "void");
  if (already) return { id: String(already["id"]), made: false };
  // Only a finalised invoice is ever void (a draft is deleted), so each void one is a number a
  // customer may hold.
  const voided = before.filter((i) => i["status"] === "void").length;

  const [{ data: account, error: aErr }, { data: site, error: sErr }] = await Promise.all([
    sb.from("crm_accounts").select("*").eq("id", plan.account_id).maybeSingle(),
    sb.from("crm_sites").select("*").eq("id", plan.site_id).maybeSingle(),
  ]);
  if (aErr) throw new Error(aErr.message);
  if (sErr) throw new Error(sErr.message);
  const { loadSettings, totals } = await import("@/lib/invoices.server");
  const { siteAddressLine } = await import("@/lib/crm.functions");
  const settings = await loadSettings(sb);
  const line = planInvoiceLine(plan.plan, Number(plan.price));
  // A renewal (Nov 19): what is taken off for last year's inspections not done, and the day
  // the year it renews runs out.
  const credit = plan.renewed_from
    ? renewalCreditLine(plan.id, Number(plan.renewal_credit), Number(plan.renewal_owed))
    : null;
  const lines = credit ? [line, credit] : [line];
  let renewsFrom: string | null = null;
  if (plan.renewed_from) {
    const { data: old } = await sb
      .from("roof_care_plans")
      .select("renews_on")
      .eq("id", plan.renewed_from)
      .maybeSingle();
    renewsFrom = old?.renews_on ? renewalStartsOn(old.renews_on) : null;
  }
  // A plan is a service: no sales tax. The Tax % box on the draft is still the office's.
  const taxRate = 0;
  const { data: made, error: insErr } = await sb
    .from("invoices")
    .insert({
      roof_care_plan_id: plan.id,
      service_job_id: null,
      bid_id: null,
      number: null,
      display_number: planInvoiceNumber(plan.plan_number, voided),
      status: "draft",
      bill_to: accountBillTo(account, null) as unknown as Json,
      bill_to_vendor_id: null,
      property: { name: site?.name ?? "", address: siteAddressLine(site) } as unknown as Json,
      description: planInvoiceDescription({
        plan: plan.plan,
        plan_number: plan.plan_number,
        roof_sqft: Number(plan.roof_sqft),
        renews_from: renewsFrom,
        // The plan's own numbers, as it was signed.
        benefits: {
          allowance: Math.max(0, Number(plan.repair_allowance) || 0),
          leak_calls: Math.max(0, Math.round(Number(plan.free_travel_calls) || 0)),
          storm: Math.max(0, Math.round(Number(plan.storm_included) || 0)),
        },
      }),
      payment_terms: settings.payment_terms,
      tax_rate: taxRate,
      ...totals(lines, taxRate),
      created_by: who.id,
      updated_by_name: who.name,
    })
    .select("id")
    .single();
  if (insErr || !made) {
    // Two made at once: the database keeps one invoice for a plan. The other one's is the answer.
    const other = insErr?.code === "23505" ? await live() : null;
    if (other) return { id: other, made: false };
    throw new Error(insErr?.message ?? "The invoice was not created");
  }
  const { error: lErr } = await sb
    .from("invoice_lines")
    .insert(lines.map((l) => ({ ...l, invoice_id: made.id })));
  if (lErr) {
    // No draft is left without its line: it would hold the plan's number at no amount.
    await sb.from("invoices").delete().eq("id", made.id);
    throw new Error(lErr.message);
  }
  return { id: made.id, made: true };
}

/**
 * The number of a plan year's own invoice (Nov 26). The first is the plan's number, "RC-1001".
 * One made again after a finalised invoice was voided is "RC-1001-R1", then "-R2": until now it
 * took "RC-1001" again at a new amount (a corrected roof size re-prices a plan that waits), so
 * a customer could hold two different invoices with one number. `voided`: how many of the
 * plan's own invoices are void. A draft that was deleted was never sent, and frees its number.
 */
export const planInvoiceNumber = (planNumber: number, voided: number): string =>
  planNumberLabel(planNumber) + (voided > 0 ? "-R" + String(Math.round(voided)) : "");

/** "RC-1001-S1": the plan's number, then which size invoice of the plan it is. */
export const sizeInvoiceNumber = (planNumber: number, nth: number): string =>
  planNumberLabel(planNumber) + "-S" + String(Math.max(1, Math.round(nth)));

/** What a size invoice says it is for. */
export function sizeInvoiceDescription(p: {
  plan: unknown;
  plan_number: number;
  from_sqft: number | null;
  to_sqft: number;
}): string {
  const n = (v: number) => Math.round(Number(v) || 0).toLocaleString("en-US");
  const what = planName(p.plan) + " plan " + planNumberLabel(p.plan_number);
  const sizes =
    p.from_sqft != null && p.from_sqft > 0
      ? "from about " + n(p.from_sqft) + " to about " + n(p.to_sqft) + " sq ft"
      : "to about " + n(p.to_sqft) + " sq ft";
  return (
    what +
    ": the roof was measured and its size corrected " +
    sizes +
    ". This invoice is the difference in the plan's price for this plan year."
  );
}

/** The one line of a size invoice. A service, as the plan is: not taxed. */
export function sizeInvoiceLine(planId: string, amount: number) {
  const total = Math.round(Math.max(0, Number(amount) || 0) * 100) / 100;
  return {
    sort: 1,
    kind: "other",
    description: SIZE_INVOICE_LINE,
    qty: 1,
    unit: "ea",
    rate: total,
    total,
    cost_rate: 0,
    cost_total: 0,
    on_date: null,
    source: SIZE_LINE_SOURCE + planId,
    taxable: false,
    show_on_invoice: true,
  };
}

export const SIZE_INVOICE_LINE = "Roof Care plan: price difference for the measured roof size";
export const SIZE_LINE_SOURCE = "roof-care-size:";
export const SIZE_INVOICE_NOTHING_OWED =
  "Nothing is owed for this plan's roof size, so there is no invoice to make.";

/**
 * The invoice for a roof found bigger after the plan was paid (owner, Nov 24: "then build the
 * rest"). It is the plan's, marked as its size invoice (invoices.plan_part), so the plan year's
 * own invoice stays the one the plan runs on. A draft for exactly what is owed
 * (price - size_paid_price), read from the plan and never from the caller. One open at a time:
 * the database keeps that, and an open one is the answer when it is there.
 */
export async function makeSizeInvoice(
  sb: Sb,
  planId: string,
  who: { id: string; name: string | null },
  from_sqft: number | null = null,
): Promise<{ id: string; made: boolean }> {
  // The settled price and the marker are newer than the generated types: read and written loose.
  const loose = sb as unknown as {
    from: (t: string) => {
      select: (c: string) => {
        eq: (
          c: string,
          v: string,
        ) => Promise<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>;
      };
    };
  };
  const { data: rows, error } = await loose
    .from("roof_care_plans")
    .select("id, plan, status, plan_number, price, size_paid_price, roof_sqft, account_id, site_id")
    .eq("id", planId);
  if (error) throw new Error(error.message);
  const plan = rows?.[0];
  if (!plan) throw new Error("That plan was not found");
  const number = Number(plan["plan_number"]);
  const paidPrice = plan["size_paid_price"] == null ? null : Number(plan["size_paid_price"]);
  const owed = paidPrice == null ? 0 : Math.round((Number(plan["price"]) - paidPrice) * 100) / 100;
  // A plan in force, or one whose year is over with the difference still owed (Nov 26): ended,
  // renewed or run out, it was refused here and the difference could no longer be billed.
  const billable = plan["status"] === "active" || plan["status"] === "ended";
  if (!billable || !Number.isFinite(number) || !(owed > 0))
    throw new Error(SIZE_INVOICE_NOTHING_OWED);

  const { data: mine, error: mErr } = await loose
    .from("invoices")
    .select("id, status, plan_part")
    .eq("roof_care_plan_id", planId);
  if (mErr) throw new Error(mErr.message);
  const sizeOnes = (mine ?? []).filter((i) => i["plan_part"] === "size");
  const open = sizeOnes.find((i) => i["status"] === "draft" || i["status"] === "final");
  if (open) return { id: String(open["id"]), made: false };

  const [{ data: account, error: aErr }, { data: site, error: sErr }] = await Promise.all([
    sb.from("crm_accounts").select("*").eq("id", String(plan["account_id"])).maybeSingle(),
    sb.from("crm_sites").select("*").eq("id", String(plan["site_id"])).maybeSingle(),
  ]);
  if (aErr) throw new Error(aErr.message);
  if (sErr) throw new Error(sErr.message);
  const { loadSettings, totals } = await import("@/lib/invoices.server");
  const { siteAddressLine } = await import("@/lib/crm.functions");
  const settings = await loadSettings(sb);
  const lines = [sizeInvoiceLine(planId, owed)];
  const taxRate = 0;
  const row = {
    roof_care_plan_id: planId,
    plan_part: "size",
    service_job_id: null,
    bid_id: null,
    number: null,
    display_number: sizeInvoiceNumber(number, sizeOnes.length + 1),
    status: "draft",
    bill_to: accountBillTo(account, null) as unknown as Json,
    bill_to_vendor_id: null,
    property: { name: site?.name ?? "", address: siteAddressLine(site) } as unknown as Json,
    description: sizeInvoiceDescription({
      plan: plan["plan"],
      plan_number: number,
      from_sqft,
      to_sqft: Number(plan["roof_sqft"]),
    }),
    payment_terms: settings.payment_terms,
    tax_rate: taxRate,
    ...totals(lines, taxRate),
    created_by: who.id,
    updated_by_name: who.name,
  };
  const { data: made, error: insErr } = await sb
    .from("invoices")
    .insert(row as never)
    .select("id")
    .single();
  if (insErr || !made) throw new Error(insErr?.message ?? "The invoice was not created");
  const { error: lErr } = await sb
    .from("invoice_lines")
    .insert(lines.map((l) => ({ ...l, invoice_id: made.id })));
  if (lErr) {
    await sb.from("invoices").delete().eq("id", made.id);
    throw new Error(lErr.message);
  }
  return { id: made.id, made: true };
}

/** The office makes the size invoice from the plan, when it was not made at the correction. */
export const createRoofCareSizeInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ plan_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<{ id: string; made: boolean }> => {
    const { nameOf, office } = await import("@/lib/invoices.functions");
    const p = await office(context);
    return makeSizeInvoice(context.supabase, data.plan_id, {
      id: context.userId,
      name: nameOf(p),
    });
  });

export const createRoofCarePlanInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ plan_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<{ id: string; made: boolean }> => {
    const { nameOf, office } = await import("@/lib/invoices.functions");
    const p = await office(context);
    return makePlanInvoice(context.supabase, data.plan_id, {
      id: context.userId,
      name: nameOf(p),
    });
  });
