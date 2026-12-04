/**
 * Roof Care plans, step 2: the server side of a property's plan (owner, Nov 18;
 * docs/roof-care-plans.md, lib/roof-care-plan.ts, 20261118240000_roof_care_plans.sql).
 *
 *  - roofCareOffer: the drive from the office to a property and, with a roof size, what each
 *    plan costs the customer there. Prices only: the database works them out
 *    (roof_care_price) and hands back no cost, so anyone who may sign a customer up can ask.
 *  - signUpRoofCare: the sign-up. The drive is worked out again here, never taken from the
 *    form, and the database works the price out again from it.
 *  - roofCareMapSize: the size of the building our map shows at a property's address, offered
 *    beside the sign-up's roof size box. Read only: it saves nothing.
 *  - listRoofCarePlans: the plans of some properties with their inspections and tickets.
 *  - pushBackRoofCareVisit, addRoofCareStorm, endRoofCarePlan.
 *  - roofCareRenewalOffer, renewRoofCarePlan: the next plan year (Nov 19).
 *
 * Every write is the database's own function, called with the caller's sign-in: who may do
 * what is decided there, and said back in its words.
 */
import { autoRenewDiscount } from "@/lib/roof-care-auto-renew";
import type { PlanKey } from "@/lib/roof-care-price";
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import type { Database } from "@/integrations/supabase/types";
import { isFieldOnly, managesTickets, seesInvoices } from "@/lib/access";
import { chunkIds } from "@/lib/chunk-ids";
import { databaseRpc } from "@/lib/database-rpc";
import { readProfile } from "@/lib/profile-cache.server";
import { sameDayRefusalFor } from "@/lib/roof-care-same-day.functions";
import { allowanceLineSource, allowancePlanOf } from "@/lib/roof-care-allowance";
import {
  EMAIL_BAD,
  looksLikeEmail,
  readBenefits,
  type BenefitNumbers,
} from "@/lib/roof-care-benefits";
import {
  asPayMethod,
  asPlanKey,
  asPlanStatus,
  asRenewalChoice,
  cardBackOf,
  carePlanLineSource,
  endRefusalWords,
  FIRST_VISIT_CHOICES,
  mapRoofSize,
  ownStormCount,
  PAY_METHOD_NEEDED,
  PAY_METHODS,
  priceChangedLine,
  readFieldPlans,
  readPriceAnswer,
  readSizeChange,
  readPagePrice,
  readSizeChanges,
  SIZE_CORRECT_MANAGERS,
  sizeOwed,
  readSizeRefunds,
  type PlanSizeBalance,
  type SizeRefund,
  readSizeOffer,
  readUnskip,
  type UnskipResult,
  SIZE_REFUND_RELOAD,
  type SizeOffer,
  readRefundChanges,
  readsPlanTables,
  readRefundWorked,
  REFUND_CHANGE_REASON_NEEDED,
  readRenewalOffer,
  RENEWAL_CHOICE_NEEDED,
  RENEWAL_CHOICES,
  ROOF_CARE_TERMS_VERSION,
  shownPrice,
  SIZE_NEEDED,
  sizeAgainstMap,
  sizeSmallerLine,
  SKIP_REASON_NEEDED,
  TERMS_NOT_AGREED,
  VISIT_KINDS,
  type AllowanceUse,
  type FirstVisit,
  type MapRoofSize,
  type PlanCardBack,
  type PlanInvoiceRef,
  type PlanNoAccess,
  type PlanVisit,
  type PriceEstimate,
  type RefundWorked,
  type RenewalOffer,
  type PlanPagePrice,
  type PlanSizeChange,
  type RoofCarePlan,
  type ShownPrice,
  type VisitKind,
  type VisitTicket,
} from "@/lib/roof-care-plan";
import { priceNotTold, readTimedChanges, type TimedChange } from "@/lib/roof-care-price-told";
import {
  CARE_SIGNED_NOT_READ,
  CARE_START_FIRST_VISIT,
  CARE_START_NOT_A_PLAN,
  CARE_START_OTHER_ADDRESS,
  REQUEST_HAS_PLAN,
  REQUEST_OTHER_PROPERTY,
  REQUEST_SAY_WHO_FIRST,
  carePickStands,
  carePrefill,
  carePrefillNote,
  carePriceAsk,
  carePriceAskFromRefusal,
  carePriceAskWords,
  carePriceMovedWords,
  careStartsItself,
  requestBuilding,
  sameBuilding,
  siteBuilding,
  type CarePriceAsk,
  type CarePriceChoice,
  type PublicRequestRow,
} from "@/lib/public-requests";
import { requestSizeTells, sizeSmallerAtRequest } from "@/lib/request-size-told";
import {
  QUOTED_BAD,
  QUOTED_MANAGERS,
  QUOTED_NOT_CUSTOM,
  quotedPriceOk,
  readQuoted,
  RENEW_QUOTED,
  SIZE_QUOTED,
  type PlanQuoted,
} from "@/lib/roof-care-quoted";
import { NOT_PLACED_LINE, placedRoughly } from "@/lib/roof-care-locate";
import { PLAN_KEYS } from "@/lib/roof-care-price";
import { isTripLine, tripLineSource } from "@/lib/roof-care-no-access";
import { readStormOffer, type StormOffer } from "@/lib/roof-care-storm";
import { isTravelWaiverLine, travelLineSource } from "@/lib/roof-care-travel";
import { OPPORTUNITY_NEW_KIND, onSiteRequestNotice } from "@/lib/work-steps";
import { driveTo, officeOrigin, type RoofCareDrive } from "@/lib/roof-care.functions";
import { aerialForAddress } from "@/lib/service-aerial.functions";

type Sb = SupabaseClient<Database>;
type Ctx = { supabase: Sb; userId: string };

const nameOf = (p: { full_name: string | null; email: string } | null) =>
  (p?.full_name ?? "").trim() || p?.email || null;

async function signedIn(ctx: Ctx) {
  const p = await readProfile(ctx.supabase, ctx.userId);
  if (!p) throw new Error("Sign in first");
  return p;
}

export const SITE_NOT_YOURS = "That property was not found, or it is not yours to open";
export const NO_ADDRESS_FOR_PRICE =
  "This property has no street address, so the drive cannot be worked out. Add the address first.";

const SITE_SELECT =
  "id, account_id, name, address1, address2, city, state, zip, lat, lng, map_roof_sqft" as const;

async function siteOf(sb: Sb, siteId: string) {
  const { data, error } = await sb
    .from("crm_sites")
    .select(SITE_SELECT)
    .eq("id", siteId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(SITE_NOT_YOURS);
  return data;
}
type Site = Awaited<ReturnType<typeof siteOf>>;

/**
 * The round trip from the office to a property: to the point on its record when it has one,
 * else by its address (the building, the street, the zip code, the town). Null when it cannot
 * be placed at all.
 */
export async function siteDrive(
  sb: Sb,
  site: Site,
  fetcher?: (url: string, timeoutMs: number) => Promise<unknown>,
): Promise<RoofCareDrive | null> {
  const known = site.lat != null && site.lng != null ? { lat: site.lat, lng: site.lng } : null;
  const street = (site.address1 ?? "").trim();
  if (!known && !street) throw new Error(NO_ADDRESS_FOR_PRICE);
  return driveTo(
    sb,
    await officeOrigin(sb),
    {
      address: street,
      ...(site.city ? { city: site.city } : {}),
      ...(site.state ? { state: site.state } : {}),
      ...(site.zip ? { zip: site.zip } : {}),
    },
    fetcher,
    known,
  );
}

/**
 * What the sign-up screen is told. The drive, the list price and what the distance adds stay on
 * the server (owner, Nov 19: "they shouldn't know they're paying more for distance neither the
 * customer or tech"): the screen gets the price of each plan and nothing of how it was made.
 */
export interface RoofCareOffer {
  site: { id: string; name: string | null };
  /** False when neither the address nor its town is on the map: no price then. */
  placed: boolean;
  /** Why the price is an estimate: placed by its town, or the road route was not read just now. */
  estimate: PriceEstimate;
  /** Null until a roof size is given and the property is placed. */
  price: ShownPrice | null;
  /**
   * The roof size the map has for the property (Nov 20), which the sign-up checks the typed
   * size against; null when the map has none. Absent on an older answer.
   */
  map_sqft?: number | null;
  /**
   * Dec 4, 2026: the Setup box "Automatic renewal discount, %", read with the server's key so
   * a technician's window shows the same offer the server keeps (roof-care-auto-renew.ts).
   */
  auto_renew_pct?: number | null;
  /** Each plan's automatic renewal discount in dollars (Dec 4, 2026). */
  auto_renew_off?: Partial<Record<PlanKey, number>>;
}

// Any number: a size that cannot be right is answered in words by the handler and by the
// database (Nov 20), never by a list of what the program expected.
const sqftInput = z.number().finite();

export const roofCareOffer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ site_id: z.string().uuid(), sqft: sqftInput.nullable().optional() }).parse(d),
  )
  .handler(async ({ data, context }): Promise<RoofCareOffer> => {
    await signedIn(context);
    const sb = context.supabase;
    const site = await siteOf(sb, data.site_id);
    const drive = await siteDrive(sb, site);
    let price: ShownPrice | null = null;
    let full: ReturnType<typeof readPriceAnswer> | null = null;
    if (data.sqft != null && !(data.sqft > 0)) throw new Error(SIZE_NEEDED);
    if (drive && data.sqft != null) {
      const { data: answer, error } = await sb.rpc("roof_care_price", {
        p_sqft: data.sqft,
        p_hours: drive.hours,
        p_miles: drive.miles,
      });
      if (error) throw new Error(error.message);
      full = readPriceAnswer(answer);
      price = shownPrice(full);
    }
    const estimate: PriceEstimate = !drive
      ? null
      : placedRoughly(drive.placed_by)
        ? "rough"
        : drive.source === "estimated"
          ? "just-now"
          : null;
    const map = site.map_roof_sqft == null ? null : Number(site.map_roof_sqft);
    let autoRenewPctNow: number | null = null;
    try {
      const [{ serverClient }, { autoRenewPct }] = await Promise.all([
        import("@/lib/notify.server"),
        import("@/lib/roof-care-auto-renew.server"),
      ]);
      autoRenewPctNow = await autoRenewPct(await serverClient(sb));
    } catch (e) {
      console.error("Roof Care offer: the automatic renewal discount was not read —", e);
    }
    // Each plan's discount in dollars: worked from the price before travel here, so the window
    // shows the discount without being told the drive's part of the price.
    const autoRenewOff: Partial<Record<PlanKey, number>> = {};
    if (full?.ready && !full.custom_quote)
      for (const o of full.plans) autoRenewOff[o.plan] = autoRenewDiscount(o.list, autoRenewPctNow);
    return {
      site: { id: site.id, name: site.name },
      placed: !!drive,
      estimate,
      price,
      map_sqft: sizeAgainstMap(1, map) === "unchecked" ? null : map,
      auto_renew_pct: autoRenewPctNow,
      auto_renew_off: autoRenewOff,
    };
  });

/** How long the sign-up waits for the map before it goes on without a size to offer. */
export const MAP_SIZE_WAIT_MS = 10_000;

/**
 * The building our map shows at a property's address, as a roof size to offer: the size kept on
 * the property when there is one, else a lookup now. Null when the
 * map has no outline there, the state's map server is slow or down, or the address cannot be
 * read: the sign-up then simply has nothing to offer, and the size is typed as before.
 */
export async function siteMapSize(
  sb: Sb,
  site: Site,
  find: typeof aerialForAddress = aerialForAddress,
  waitMs: number = MAP_SIZE_WAIT_MS,
): Promise<MapRoofSize | null> {
  // The size kept on the property by an earlier lookup: said at once, with no wait on the map.
  const kept = mapRoofSize({ areaSqFt: site.map_roof_sqft }, null);
  if (kept) return kept;
  const street = (site.address1 ?? "").trim();
  if (!street) return null;
  const tail = [site.city, [site.state, site.zip].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  const line = [street, tail].filter(Boolean).join(", ");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const a = await Promise.race([
      find(sb, line, { stateHint: site.state, propertyName: site.name }),
      new Promise<null>((done) => {
        timer = setTimeout(() => done(null), waitMs);
      }),
    ]);
    return a ? mapRoofSize(a.found, a.note) : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const roofCareMapSize = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ site_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<MapRoofSize | null> => {
    await signedIn(context);
    const sb = context.supabase;
    return siteMapSize(sb, await siteOf(sb, data.site_id));
  });

/**
 * When the "Your roof measurement" email last went for each of these plans, by plan
 * (roof_care_plans.size_told_at; Nov 30, 2026). The column is newer than the generated types,
 * so it is read loose. Null when it could not be read at all: the caller then calls no price
 * "not told", so a database from before the column never shows a button that cannot clear.
 */
export async function sizeToldTimes(
  sb: unknown,
  planIds: readonly string[],
): Promise<Map<string, string> | null> {
  try {
    const loose = sb as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          in: (
            c: string,
            v: string[],
          ) => Promise<{ data: { id: string; size_told_at?: unknown }[] | null; error: unknown }>;
        };
      };
    };
    const { data, error } = await loose
      .from("roof_care_plans")
      .select("id, size_told_at")
      .in("id", [...planIds]);
    if (error || !data) return null;
    const out = new Map<string, string>();
    for (const r of data) if (typeof r.size_told_at === "string") out.set(r.id, r.size_told_at);
    return out;
  } catch {
    return null;
  }
}

/**
 * Whose skip was undone, and when, by inspection (roof_care_visits.skip_undone_on and
 * skip_undone_by_name; Dec 2, 2026, 20261202910000). The columns are newer than the generated
 * types, so they are read loose and on their own: a read that fails (a database from before
 * the columns) leaves the line off the row and nothing else.
 */
export async function skipsUndone(
  sb: unknown,
  planIds: readonly string[],
): Promise<Map<string, { on: string; by_name: string }>> {
  const out = new Map<string, { on: string; by_name: string }>();
  if (!planIds.length) return out;
  try {
    const loose = sb as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          in: (
            c: string,
            v: string[],
          ) => {
            not: (
              c: string,
              op: string,
              v: null,
            ) => Promise<{
              data:
                { id: string; skip_undone_on?: unknown; skip_undone_by_name?: unknown }[] | null;
              error: unknown;
            }>;
          };
        };
      };
    };
    const { data, error } = await loose
      .from("roof_care_visits")
      .select("id, skip_undone_on, skip_undone_by_name")
      .in("plan_id", [...planIds])
      .not("skip_undone_on", "is", null);
    if (error || !data) return out;
    for (const r of data)
      if (typeof r.skip_undone_on === "string")
        out.set(r.id, {
          on: r.skip_undone_on,
          by_name: typeof r.skip_undone_by_name === "string" ? r.skip_undone_by_name : "",
        });
  } catch {
    // Left out.
  }
  return out;
}

/**
 * The plans signed at a quoted price, by plan (roof_care_plans.quoted_price; Dec 2, 2026,
 * 20261202930000). The column is newer than the generated types, so it is read loose and on its
 * own. `null`: it could not be read at all (a database from before the column), which the plan's
 * page reads as "none is quoted" and the two guards below read as "cannot tell".
 */
export async function plansQuoted(
  sb: unknown,
  planIds: readonly string[],
): Promise<Map<string, PlanQuoted> | null> {
  const out = new Map<string, PlanQuoted>();
  if (!planIds.length) return out;
  try {
    const loose = sb as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          in: (
            c: string,
            v: string[],
          ) => Promise<{ data: { id: string; quoted_price?: unknown }[] | null; error: unknown }>;
        };
      };
    };
    const { data, error } = await loose
      .from("roof_care_plans")
      .select("id, quoted_price")
      .in("id", [...planIds]);
    if (error || !data) return null;
    for (const r of data) {
      const q = readQuoted(r.quoted_price);
      if (q) out.set(r.id, q);
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * A plan signed at a quoted price is never re-priced from the price list (Dec 2, 2026; owner:
 * "10. go"): Correct the roof size and Renew are refused for it here, each in one sentence that
 * says what to do, before the database is asked. Nothing is refused when the mark cannot be
 * read: a database from before the column holds no quoted plan.
 */
async function refuseIfQuoted(sb: Sb, planId: string, why: string): Promise<void> {
  if ((await plansQuoted(sb, [planId]))?.has(planId)) throw new Error(why);
}

const PLAN_SELECT =
  "id, account_id, site_id, plan, status, pay_first, plan_number, first_visit, first_days, starts_on, signed_on, renews_on, roof_sqft, price, price_estimated, repair_allowance, free_travel_calls, storm_included, pay_method, pay_note, refund_due, refund_sent_on, refund_ref, refund_changes, closed_out_on, closed_out_reason, renewed_from, renewal_choice, renewal_credit, agreed_by, sold_by_name, notes, ended_on, ended_reason, customer_email, agreement_sent_at, agreement_error, receipt_sent_at, receipt_error, forecast_sent_on, card_paid_on, card_paid_amount, card_paid_ref, size_map_sqft, size_unchecked, size_confirmed_on, size_confirmed_by_name, pay_link_sent_at" as const;
const VISIT_SELECT =
  "id, plan_id, kind, due_from, due_by, first_due_by, amount, push_reason, pushed_by_name, customer_asked, lost_on, skipped_on, skip_reason, skipped_by_name, drains_cleaned, gutters_cleaned, cleaning_note, cleaning_by_name, cleaning_at" as const;
const TICKET_SELECT =
  "id, number, stage, scheduled_date, completed_at, invoice_id, roof_care_visit_id" as const;

// One owed from last plan year leads: it is the one with the clock on it.
const ORDER: Record<VisitKind, number> = { carried: -1, visit1: 0, visit2: 1, storm: 2 };

/** An invoice made for a roof size corrected after the plan was paid. */
export interface SizeInvoice {
  id: string;
  number: string;
  status: string;
}

/**
 * The invoices of size differences (invoices.plan_part = 'size'), by plan, void ones left out.
 * The column is newer than the generated types, so the read is loose; a read that fails is no
 * invoices, and nothing else is held up by it.
 */
export async function sizeInvoicesOf(
  sb: Sb,
  planIds: readonly string[],
): Promise<Map<string, SizeInvoice[]>> {
  const out = new Map<string, SizeInvoice[]>();
  if (!planIds.length) return out;
  try {
    const loose = sb as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          in: (
            c: string,
            v: string[],
          ) => Promise<{
            data:
              | {
                  id: string;
                  roof_care_plan_id: string | null;
                  display_number: string | null;
                  status: string;
                  plan_part?: string | null;
                }[]
              | null;
          }>;
        };
      };
    };
    for (const chunk of chunkIds([...planIds])) {
      const { data } = await loose
        .from("invoices")
        .select("id, roof_care_plan_id, display_number, status, plan_part")
        .in("roof_care_plan_id", chunk);
      for (const i of data ?? []) {
        if (i.plan_part !== "size" || !i.roof_care_plan_id || i.status === "void") continue;
        const list = out.get(i.roof_care_plan_id) ?? [];
        list.push({ id: i.id, number: i.display_number ?? "", status: i.status });
        out.set(i.roof_care_plan_id, list);
      }
    }
  } catch {
    return new Map();
  }
  return out;
}

/** The `balance` of a plan's size block: absent when no paid plan's size was ever corrected. */
function sizeBalanceOf(
  price: number,
  s: { paidPrice: number | null; refunds: SizeRefund[] } | undefined,
  invoices: SizeInvoice[] | undefined,
): { balance?: PlanSizeBalance } {
  if (!s || (s.paidPrice == null && !s.refunds.length)) return {};
  const open = (invoices ?? []).find((i) => i.status === "draft" || i.status === "final");
  return {
    balance: {
      owed: sizeOwed(price, s.paidPrice),
      invoice: open ?? null,
      refunds: s.refunds,
    },
  };
}

/**
 * What the plans' own lines on invoices say (Nov 19): which inspections have their share of the
 * plan on a live invoice, and what each plan's minor repairs allowance has taken. A void invoice
 * counts for nothing. Read with the caller's sign-in, so only for someone who sees invoices.
 */
async function planMoney(
  sb: Sb,
  visitIds: readonly string[],
  planIds: readonly string[],
  /** The no access records whose return trip may be on an invoice. */
  tripIds: readonly string[] = [],
) {
  const billed = new Set<string>();
  const uses = new Map<string, AllowanceUse[]>();
  // The invoice each charged return trip is on.
  const trips = new Map<string, { id: string; number: string }>();
  const sources = [
    ...visitIds.map(carePlanLineSource),
    ...planIds.map(allowanceLineSource),
    ...planIds.map(travelLineSource),
    ...tripIds.map(tripLineSource),
  ];
  const lines: { source: string | null; total: number; invoice_id: string }[] = [];
  for (const chunk of chunkIds(sources)) {
    const { data, error } = await sb
      .from("invoice_lines")
      .select("source, total, invoice_id")
      .in("source", chunk);
    if (error) throw new Error(`The plans' invoices: ${error.message}`);
    lines.push(...(data ?? []));
  }
  const live = new Map<string, string>();
  for (const chunk of chunkIds([...new Set(lines.map((l) => l.invoice_id))])) {
    const { data, error } = await sb
      .from("invoices")
      .select("id, status, display_number")
      .in("id", chunk);
    if (error) throw new Error(`The plans' invoices: ${error.message}`);
    for (const i of data ?? []) if (i.status !== "void") live.set(i.id, i.display_number ?? "");
  }
  // The invoices that hold one of each plan's leak calls with no travel charge.
  const calls = new Map<string, Set<string>>();
  for (const l of lines) {
    const number = live.get(l.invoice_id);
    if (number === undefined || !l.source) continue;
    if (isTripLine(l)) {
      trips.set(l.source.slice(tripLineSource("").length), { id: l.invoice_id, number });
      continue;
    }
    if (isTravelWaiverLine(l)) {
      const id = l.source.slice(travelLineSource("").length);
      calls.set(id, (calls.get(id) ?? new Set()).add(l.invoice_id));
      continue;
    }
    const planId = allowancePlanOf(l);
    if (!planId) {
      billed.add(l.source.slice(carePlanLineSource("").length));
      continue;
    }
    const list = uses.get(planId) ?? [];
    const amount = -Number(l.total) || 0;
    const same = list.find((u) => u.invoice_id === l.invoice_id);
    if (same) same.amount = Math.round((same.amount + amount) * 100) / 100;
    else list.push({ invoice_id: l.invoice_id, number, amount });
    uses.set(planId, list);
  }
  // Each plan's own invoice for the year (Nov 19): the newest that is not void. Not the
  // invoice of a roof size corrected after payment (Nov 24), which is the plan's too.
  const sizes = await sizeInvoicesOf(sb, planIds);
  const sizeIds = new Set([...sizes.values()].flat().map((i) => i.id));
  const own = new Map<string, PlanInvoiceRef>();
  for (const chunk of chunkIds([...planIds])) {
    const { data, error } = await sb
      .from("invoices")
      .select("id, roof_care_plan_id, display_number, status, total, paid_amount, created_at")
      .in("roof_care_plan_id", chunk)
      .neq("status", "void")
      .order("created_at", { ascending: false });
    if (error) throw new Error(`The plans' invoices: ${error.message}`);
    for (const i of data ?? []) {
      if (!i.roof_care_plan_id || own.has(i.roof_care_plan_id) || sizeIds.has(i.id)) continue;
      own.set(i.roof_care_plan_id, {
        id: i.id,
        number: i.display_number ?? "",
        status: i.status,
        total: Number(i.total) || 0,
        paid_amount: Number(i.paid_amount) || 0,
      });
    }
  }
  return { billed, uses, own, calls, trips, sizes };
}

/**
 * What each plan includes, in numbers (roof_care_benefits() in the database): the minor repairs
 * each year, the leak calls with no trip charge, the storm inspections. Null when they cannot
 * be read: the descriptions then say it without the numbers.
 */
export async function readPlanBenefits(sb: Sb): Promise<BenefitNumbers | null> {
  try {
    const { data, error } = await sb.rpc("roof_care_benefits");
    return error ? null : readBenefits(data);
  } catch {
    return null;
  }
}

export const roofCareBenefits = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BenefitNumbers | null> => {
    await signedIn(context);
    return readPlanBenefits(context.supabase);
  });

/**
 * The plans of `siteIds`, newest first, each with its inspections and their tickets. `money`:
 * also what is billed and what the allowance has taken, for a reader who sees invoices.
 */
export async function plansOfSites(
  sb: Sb,
  siteIds: readonly string[],
  opts: {
    money?: boolean;
    /**
     * Also the times the crew could not get on the roof: for the office, who read all of them.
     * A technician reads only their own, so no list is given to one.
     */
    noAccess?: boolean;
    /**
     * The reader is not answered by the plan tables (a technician: Nov 20): the plans come
     * from roof_care_field_plans(), with no money in them, and each inspection's ticket
     * whoever it is with.
     */
    field?: boolean;
  } = {},
): Promise<RoofCarePlan[]> {
  if (!siteIds.length) return [];
  if (opts.field) {
    const { data: answer, error: fErr } = await sb.rpc("roof_care_field_plans", {
      p_sites: [...siteIds],
    });
    if (fErr) throw new Error(fErr.message);
    const raw = Array.isArray(answer) ? answer : [];
    const numbers = raw.some((r) => (r as { plan?: unknown } | null)?.plan === "guard")
      ? await readPlanBenefits(sb)
      : null;
    return readFieldPlans(answer, numbers ? { guard: numbers.guard.storm } : {});
  }
  const { data: plans, error } = await sb
    .from("roof_care_plans")
    .select(PLAN_SELECT)
    .in("site_id", [...siteIds])
    .order("signed_on", { ascending: false });
  if (error) throw new Error(error.message);
  if (!plans?.length) return [];
  // Every correction of a plan's roof size (Nov 24). Its column is newer than the generated
  // types, so it is read on its own; a read that fails leaves the list out and nothing else.
  const changes = new Map<string, PlanSizeChange[]>();
  const settled = new Map<string, { paidPrice: number | null; refunds: SizeRefund[] }>();
  // Nov 26: a plan year paid online from a bank account, not by card (roof_care_plans.paid_by_bank).
  const byBank = new Set<string>();
  // Nov 30: the price the public page showed, when it was not the plan's (page_price).
  const pagePrices = new Map<string, PlanPagePrice>();
  const autoRenews = new Map<string, NonNullable<RoofCarePlan["auto_renew"]>>();
  // Nov 30 (the audit's 3): each correction with its time, and when the customer was last
  // emailed a price, for "the price changed and the customer has not been told".
  const timed = new Map<string, TimedChange[]>();
  {
    const loose = sb as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          in: (
            c: string,
            v: string[],
          ) => Promise<{
            data:
              | {
                  id: string;
                  size_changes: unknown;
                  size_paid_price?: unknown;
                  size_refunds?: unknown;
                  paid_by_bank?: unknown;
                  page_price?: unknown;
                  auto_renew?: unknown;
                  card_brand?: unknown;
                  card_last4?: unknown;
                  auto_renew_off_at?: unknown;
                  auto_renew_agreed_by?: unknown;
                  auto_renew_agreed_how?: unknown;
                }[]
              | null;
            error: unknown;
          }>;
        };
      };
    };
    const { data: rows } = await loose
      .from("roof_care_plans")
      .select(
        "id, size_changes, size_paid_price, size_refunds, paid_by_bank, page_price, auto_renew, card_brand, card_last4, auto_renew_off_at, auto_renew_agreed_by, auto_renew_agreed_how",
      )
      .in(
        "id",
        plans.map((p) => p.id),
      );
    for (const r of rows ?? []) {
      changes.set(r.id, readSizeChanges(r.size_changes));
      timed.set(r.id, readTimedChanges(r.size_changes));
      if (r.paid_by_bank === true) byBank.add(r.id);
      const page = readPagePrice(r.page_price);
      if (page) pagePrices.set(r.id, page);
      // Dec 4, 2026: automatic renewal.
      const str = (v: unknown) => (typeof v === "string" && v ? v : null);
      autoRenews.set(r.id, {
        on: r.auto_renew === true,
        card_brand: str(r.card_brand),
        card_last4: str(r.card_last4),
        off_at: str(r.auto_renew_off_at),
        agreed_by: str(r.auto_renew_agreed_by),
        agreed_how: str(r.auto_renew_agreed_how),
      });
      const paid = r.size_paid_price == null ? null : Number(r.size_paid_price);
      settled.set(r.id, {
        paidPrice: paid != null && Number.isFinite(paid) ? paid : null,
        refunds: readSizeRefunds(r.size_refunds),
      });
    }
  }
  // When the "Your roof measurement" email last went (roof_care_plans.size_told_at, Nov 30).
  // Asked only for a plan that waits and has a correction on record, and on its own: a read
  // that fails leaves the mark out and nothing else, and no price is then called "not told".
  const waitingCorrected = plans
    .filter((p) => p.status === "awaiting_payment" && (timed.get(p.id)?.length ?? 0) > 0)
    .map((p) => p.id);
  const told = waitingCorrected.length
    ? await sizeToldTimes(sb, waitingCorrected)
    : new Map<string, string>();
  // Dec 2, 2026: a skip that was undone, read beside the inspections (skipsUndone never throws).
  // Dec 2, 2026: the plans signed at a quoted price, read the same way (plansQuoted never throws).
  const [{ data: visits, error: vErr }, undone, quoted] = await Promise.all([
    sb
      .from("roof_care_visits")
      .select(VISIT_SELECT)
      .in(
        "plan_id",
        plans.map((p) => p.id),
      ),
    skipsUndone(
      sb,
      plans.map((p) => p.id),
    ),
    plansQuoted(
      sb,
      plans.map((p) => p.id),
    ),
  ]);
  if (vErr) throw new Error(vErr.message);
  const visitIds = (visits ?? []).map((v) => v.id);
  const { data: jobs, error: jErr } = visitIds.length
    ? await sb
        .from("service_jobs")
        .select(TICKET_SELECT)
        .in("roof_care_visit_id", visitIds)
        .is("deleted_at", null)
    : { data: [], error: null };
  if (jErr) throw new Error(jErr.message);
  const ticketOf = new Map<string, VisitTicket>();
  for (const j of jobs ?? []) {
    if (!j.roof_care_visit_id) continue;
    ticketOf.set(j.roof_care_visit_id, {
      id: j.id,
      number: j.number,
      stage: j.stage,
      scheduled_date: j.scheduled_date,
      completed_at: j.completed_at,
      invoice_id: j.invoice_id,
    });
  }
  const { data: missed, error: nErr } = opts.noAccess
    ? await sb
        .from("roof_care_no_access")
        .select("id, plan_id, visit_id, on_date, note, by_name, charged, amount, at")
        .in(
          "plan_id",
          plans.map((p) => p.id),
        )
        .order("at", { ascending: true })
    : { data: null, error: null };
  if (nErr) throw new Error(nErr.message);
  const money = opts.money
    ? await planMoney(
        sb,
        visitIds,
        plans.map((p) => p.id),
        (missed ?? []).filter((n) => n.charged).map((n) => n.id),
      )
    : null;
  // Card money that has to go back, sent or not (Nov 20). The office reads the table; anyone
  // else is answered with no rows.
  const cardBackOfPlan = new Map<string, PlanCardBack[]>();
  if (money) {
    const { data: cards, error: cErr } = await sb
      .from("roof_care_card_payments")
      .select(
        "id, plan_id, outcome, reason, amount, over, owed, ref, paid_on, sent_back_on, sent_back_ref, sent_back_by_name",
      )
      .in(
        "plan_id",
        plans.map((p) => p.id),
      )
      .order("paid_on", { ascending: true });
    if (cErr) throw new Error(`The plans' card payments: ${cErr.message}`);
    for (const c of cards ?? []) {
      const back = cardBackOf(c);
      if (back) cardBackOfPlan.set(c.plan_id, [...(cardBackOfPlan.get(c.plan_id) ?? []), back]);
    }
  }
  const noAccessOf = new Map<string, PlanNoAccess[]>();
  for (const n of missed ?? []) {
    const list = noAccessOf.get(n.plan_id) ?? [];
    const invoice = money ? (money.trips.get(n.id) ?? null) : null;
    list.push({
      id: n.id,
      visit_id: n.visit_id,
      on: n.on_date,
      note: n.note,
      by_name: n.by_name,
      charged: !!n.charged,
      amount: n.amount == null ? null : Number(n.amount),
      invoice,
      billed: money && n.charged ? !!invoice : null,
    });
    noAccessOf.set(n.plan_id, list);
  }
  const byPlan = new Map<string, PlanVisit[]>();
  for (const v of visits ?? []) {
    const kind = (VISIT_KINDS as readonly string[]).includes(v.kind) ? (v.kind as VisitKind) : null;
    if (!kind) continue;
    const list = byPlan.get(v.plan_id) ?? [];
    list.push({
      id: v.id,
      kind,
      due_from: v.due_from,
      due_by: v.due_by,
      first_due_by: v.first_due_by,
      amount: Number(v.amount),
      push_reason: v.push_reason,
      pushed_by_name: v.pushed_by_name,
      customer_asked: !!v.customer_asked,
      lost_on: v.lost_on,
      skipped_on: v.skipped_on ?? null,
      skip_reason: v.skip_reason ?? null,
      skipped_by_name: v.skipped_by_name ?? null,
      skip_undone_on: undone.get(v.id)?.on ?? null,
      skip_undone_by_name: undone.get(v.id)?.by_name ?? null,
      ticket: ticketOf.get(v.id) ?? null,
      billed: money ? money.billed.has(v.id) : null,
      drains_cleaned: v.drains_cleaned ?? null,
      gutters_cleaned: v.gutters_cleaned ?? null,
      cleaning_note: v.cleaning_note ?? null,
      cleaning_by_name: v.cleaning_by_name ?? null,
      cleaning_at: v.cleaning_at ?? null,
    });
    byPlan.set(v.plan_id, list);
  }
  // The storm inspections a plan includes are not kept on the plan: the settings say.
  const benefits = plans.some((p) => p.plan === "guard") ? await readPlanBenefits(sb) : null;
  const out: RoofCarePlan[] = [];
  for (const p of plans) {
    const plan = asPlanKey(p.plan);
    if (!plan) continue;
    out.push({
      id: p.id,
      account_id: p.account_id,
      site_id: p.site_id,
      plan,
      status: asPlanStatus(p.status),
      pay_first: !!p.pay_first,
      plan_number: p.plan_number,
      first_visit: (FIRST_VISIT_CHOICES as readonly string[]).includes(p.first_visit)
        ? (p.first_visit as FirstVisit)
        : "window",
      first_days: p.first_days,
      starts_on: p.starts_on,
      invoice: money ? (money.own.get(p.id) ?? null) : null,
      pay_method: asPayMethod(p.pay_method),
      pay_note: p.pay_note,
      free_travel_calls: Number(p.free_travel_calls) || 0,
      free_travel_used: money ? (money.calls.get(p.id)?.size ?? 0) : null,
      refund:
        money && p.refund_due != null
          ? {
              due: Number(p.refund_due) || 0,
              sent_on: p.refund_sent_on,
              ref: p.refund_ref,
              changes: readRefundChanges(p.refund_changes),
            }
          : null,
      card_back: money ? (cardBackOfPlan.get(p.id) ?? []) : null,
      closed_out: p.closed_out_on
        ? { on: p.closed_out_on, reason: (p.closed_out_reason ?? "").trim() }
        : null,
      renewed_from: p.renewed_from,
      renewal_choice: asRenewalChoice(p.renewal_choice),
      renewal_credit: Number(p.renewal_credit) || 0,
      signed_on: p.signed_on,
      renews_on: p.renews_on,
      roof_sqft: Number(p.roof_sqft),
      price: Number(p.price),
      price_estimated: !!p.price_estimated,
      repair_allowance: Number(p.repair_allowance) || 0,
      allowance_used: money
        ? Math.round((money.uses.get(p.id) ?? []).reduce((n, u) => n + u.amount, 0) * 100) / 100
        : null,
      allowance_uses: money ? (money.uses.get(p.id) ?? []) : [],
      agreed_by: p.agreed_by,
      sold_by_name: p.sold_by_name,
      notes: p.notes,
      ended_on: p.ended_on,
      ended_reason: p.ended_reason,
      visits: (byPlan.get(p.id) ?? []).sort(
        (a, b) => ORDER[a.kind] - ORDER[b.kind] || a.due_from.localeCompare(b.due_from),
      ),
      // The plan's own number, as signed (Nov 20): a change of the setting does not reach a
      // plan already sold. One from before the number was kept reads the setting.
      storm_included: ownStormCount(p.storm_included, benefits?.[plan].storm),
      no_access: opts.noAccess ? (noAccessOf.get(p.id) ?? []) : null,
      forecast_sent_on: p.forecast_sent_on ?? null,
      // Dollars: for those who see invoices only, as every other amount on the plan.
      page_price: money ? (pagePrices.get(p.id) ?? null) : null,
      auto_renew: autoRenews.get(p.id) ?? null,
      // Dec 2, 2026: signed at a quoted price, and by whom. For those who see invoices.
      quoted: money ? (quoted?.get(p.id) ?? null) : null,
      card_paid: p.card_paid_on
        ? {
            on: p.card_paid_on,
            amount: money ? Number(p.card_paid_amount) || 0 : null,
            ref: p.card_paid_ref ?? null,
            bank: byBank.has(p.id),
          }
        : null,
      email: {
        to: p.customer_email ?? null,
        agreement_sent_at: p.agreement_sent_at ?? null,
        agreement_error: p.agreement_error ?? null,
        receipt_sent_at: p.receipt_sent_at ?? null,
        receipt_error: p.receipt_error ?? null,
      },
      size: {
        unchecked: !!p.size_unchecked,
        map_sqft: p.size_map_sqft == null ? null : Number(p.size_map_sqft),
        confirmed: p.size_confirmed_on
          ? { on: p.size_confirmed_on, by_name: (p.size_confirmed_by_name ?? "").trim() }
          : null,
        changes: changes.get(p.id) ?? [],
        ...sizeBalanceOf(Number(p.price) || 0, settled.get(p.id), money?.sizes.get(p.id)),
        // Nov 30: a price a correction changed that the customer has not been emailed.
        untold: told
          ? priceNotTold({
              status: p.status,
              changes: timed.get(p.id) ?? [],
              told: [p.pay_link_sent_at, told.get(p.id)],
            })
          : null,
      },
    });
  }
  return out;
}

export const listRoofCarePlans = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ site_ids: z.array(z.string().uuid()).max(300) }).parse(d))
  .handler(async ({ data, context }): Promise<RoofCarePlan[]> => {
    const p = await signedIn(context);
    // What is billed and what the allowance has taken: for those who see invoices.
    // The times we could not get on the roof: the office reads them all.
    return plansOfSites(context.supabase, data.site_ids, {
      money: seesInvoices(p),
      noAccess: !isFieldOnly(p),
      field: !readsPlanTables(p),
    });
  });

const signUpInput = z.object({
  site_id: z.string().uuid(),
  plan: z.enum(PLAN_KEYS),
  sqft: sqftInput,
  first: z.enum(FIRST_VISIT_CHOICES),
  days: z.number().int().min(1).max(365).nullable().optional(),
  // How they pay for the year (owner, Nov 19: "by check or card either one during sign up"),
  // and a note with it: the number of a check handed over.
  pay_method: z.enum(PAY_METHODS, { errorMap: () => ({ message: PAY_METHOD_NEEDED }) }),
  pay_note: z.string().trim().max(120).optional(),
  agreed_by: z
    .string()
    .trim()
    .min(1, "Type the name of the person who agreed to the plan")
    .max(120),
  notes: z.string().trim().max(2000).optional(),
  // Where the agreement and the receipt are emailed (owner, Nov 19); blank when they gave none.
  email: z
    .string()
    .trim()
    .max(254)
    .refine((v) => v === "" || looksLikeEmail(v), EMAIL_BAD)
    .optional(),
  // The customer agreed to the plan's terms (owner, Nov 18): the form's tick, and no plan
  // without it. The database refuses it too.
  terms_agreed: z.literal(true, { errorMap: () => ({ message: TERMS_NOT_AGREED }) }),
  // The yearly price the form showed for this plan (Nov 19): the plan is saved at that price
  // or not at all.
  shown_price: z.number().finite().positive(),
  // A manager or an admin ticked that the typed size is right, though the map shows a roof
  // more than 20% larger (Nov 20). Anyone else's tick is refused by the database.
  size_ok: z.boolean().optional(),
  // Dec 2, 2026 (owner: "10. go"): the price a manager or an admin quoted for a roof the price
  // list has no price for. A whole number of dollars. Anyone else's is refused, here and by the
  // database (roof_care_sign_up_quoted); for a roof with a price of its own it is refused too.
  quoted_price: z.number().refine(quotedPriceOk, `${QUOTED_BAD}.`).optional(),
  // The ticket the sign-up was opened on (Dec 1, 2026): for the same day inspection, it is not
  // one of the person's "other jobs" today. Checked on the server against the property.
  job_id: z.string().uuid().optional(),
  // Dec 4, 2026 (owner: "go with option A"): the customer ticked automatic renewal in the
  // window, beside its terms. Only with Card and a price from the price list; the server keeps
  // the words the box showed, worked out again from the saved plan (roof-care-auto-renew.ts).
  auto_renew: z.boolean().optional(),
});

/**
 * The tickets a plan's inspections have, to announce the ones made when it is paid. Not the
 * ticket of an inspection carried in from last plan year: that one was announced when it was made.
 */
export async function ticketIdsOfPlan(sb: Sb, planId: string): Promise<string[]> {
  const { data: visits } = await sb
    .from("roof_care_visits")
    .select("id")
    .eq("plan_id", planId)
    .neq("kind", "carried");
  const ids = (visits ?? []).map((v) => v.id);
  if (!ids.length) return [];
  const { data: jobs } = await sb
    .from("service_jobs")
    .select("id")
    .in("roof_care_visit_id", ids)
    .is("deleted_at", null);
  return (jobs ?? []).map((j) => j.id);
}

export const signUpRoofCare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => signUpInput.parse(d))
  .handler(({ data, context }): Promise<RoofCarePlan> => signUpPlan(context, data));

/**
 * The sign-up itself: every rule of it, for the sign-up window and for a plan started straight
 * from a public request (startPlanFromRequest). One place, so the two cannot drift apart.
 */
async function signUpPlan(
  context: Ctx,
  data: z.infer<typeof signUpInput>,
  /**
   * Nov 26: the public request the plan is started from. The database then signs the plan and
   * points the request at it in one step, refuses a request that already has its plan, and
   * marks a size the map does not agree with "not checked" (roof_care_sign_up_from_request).
   *
   * Nov 30, 2026 (the audit of that day, numbers 1 and 16): the request itself is handed over,
   * as it was read for this press, so the price question is asked here, in one place, for the
   * Start button and for the sign-up window alike. `price_seen`: the two numbers the screen
   * showed with the pick. `drive`: the drive the caller already worked out for this press, so
   * it is worked out once and the price cannot move between two lookups.
   */
  from?: {
    request: PublicRequestRow;
    price_choice?: CarePriceChoice;
    price_seen?: CarePriceAsk;
    drive?: RoofCareDrive;
  },
): Promise<RoofCarePlan> {
  {
    const p = await signedIn(context);
    const sb = context.supabase;
    const site = await siteOf(sb, data.site_id);
    // The drive is worked out here, not sent by the form: it is what the price hangs on.
    if (!(data.sqft > 0)) throw new Error(SIZE_NEEDED);
    // The typed size against the map's (Nov 20): one more than 20% smaller is not signed,
    // unless a manager or an admin ticked that it is right. The database checks it again.
    const mapSqft = site.map_roof_sqft == null ? null : Number(site.map_roof_sqft);
    if (mapSqft != null && sizeAgainstMap(data.sqft, mapSqft) === "smaller") {
      const boss = managesTickets(p);
      if (!boss || !data.size_ok) throw new Error(sizeSmallerLine(mapSqft, data.sqft, boss));
    }
    // The same day inspection (owner, Dec 1, 2026: "the same day inspection on the care plan
    // should only be offered with the technician that is offering it has no other jobs assigned
    // to them that day or the other jobs are completed and its not past noon. if it is the same
    // day inspection should not be offered."). The window does not draw the choice then; here
    // it is refused, for every door a plan is signed through, with a fresh read of the person's
    // jobs and the server's own clock (roof-care-same-day.ts). Nothing is signed.
    if (data.first === "now") {
      const refused = await sameDayRefusalFor(context, p, {
        site_id: site.id,
        job_id: data.job_id,
      });
      if (refused) throw new Error(refused);
    }
    const drive = from?.drive ?? (await siteDrive(sb, site));
    if (!drive) throw new Error(NOT_PLACED_LINE);
    // The price the plan would be saved at, against the one the customer was shown.
    const { data: priced, error: pErr } = await sb.rpc("roof_care_price", {
      p_sqft: data.sqft,
      p_hours: drive.hours,
      p_miles: drive.miles,
    });
    if (pErr) throw new Error(pErr.message);
    const answer = readPriceAnswer(priced);
    const now = answer.ready ? answer.plans.find((o) => o.plan === data.plan) : undefined;
    // Dec 2, 2026 (owner: "10. go"): signed at a quoted price. Only a manager or an admin, and
    // only a roof the price list itself calls a custom quote: one with a price of its own is
    // signed at that price. The database's own door asks both again.
    const quoted = data.quoted_price ?? null;
    if (quoted != null) {
      if (!managesTickets(p)) throw new Error(QUOTED_MANAGERS);
      if (!(answer.ready && answer.custom_quote)) throw new Error(QUOTED_NOT_CUSTOM);
    }
    if (quoted == null && now && now.price !== Math.round(data.shown_price))
      throw new Error(priceChangedLine(data.shown_price, now.price));
    // Nov 30 (owner: "go on 16"): the price the page showed them against today's. When the two
    // differ the plan does not start by itself: both are answered, and the office picks one.
    // Only for the plan and the size the request itself names, as the database asks it: another
    // plan or size typed in the window is a price the office is choosing. The database asks the
    // same question again and signs nothing without the pick.
    let priceChoice: CarePriceChoice | undefined;
    if (from && now) {
      const q = from.request;
      const own =
        q.plan === data.plan && q.sqft != null && Math.round(q.sqft) === Math.round(data.sqft);
      const priceAsk = own ? carePriceAsk(q.shown_price, now.price) : null;
      if (priceAsk && !from.price_choice) throw new PlanPriceQuestion(priceAsk);
      // The pick came with the two numbers that were on the buttons. When the one that was
      // pressed is no longer the price the plan would start at, nothing is signed.
      if (
        from.price_choice &&
        !carePickStands(from.price_choice, from.price_seen, priceAsk, now.price)
      )
        throw new PlanPriceQuestion(priceAsk, carePriceMovedWords(priceAsk, now.price));
      if (priceAsk) priceChoice = from.price_choice;
    }
    // Signed, and waiting for its payment (Nov 19): no inspection is made until the plan's
    // invoice is paid. The older roof_care_sign_up is left for a page published before this.
    const signing = {
      p_site: site.id,
      p_plan: data.plan,
      p_sqft: data.sqft,
      p_hours: drive.hours,
      p_miles: drive.miles,
      // An estimate when the address was placed by its zip or town, or the road router did not
      // answer and the straight line was used.
      // A quoted price is the price: the drive has no part in it, so it is no estimate.
      p_estimated:
        quoted == null && (placedRoughly(drive.placed_by) || drive.source === "estimated"),
      p_first: data.first,
      p_days: data.first === "days" ? (data.days ?? 0) : 0,
      p_agreed_by: data.agreed_by,
      p_notes: data.notes ?? "",
      p_terms: ROOF_CARE_TERMS_VERSION,
      p_pay_method: data.pay_method,
      p_pay_note: data.pay_note ?? "",
      // The database checks it again (Nov 20): saved at the price shown, or not at all.
      p_shown_price: data.shown_price,
    };
    const { data: planId, error } =
      quoted != null
        ? await signQuoted(sb, signing, quoted, {
            request: from?.request.id ?? null,
            size_ok: data.size_ok === true,
          })
        : from
          ? await signFromRequest(sb, {
              p_request: from.request.id,
              ...signing,
              // Nov 30: only when the office picked a price, so a page that did not ask sends none.
              ...(priceChoice ? { p_price_choice: priceChoice } : {}),
              // Nov 30, 2026: a manager's "the typed size is right" tick in the sign-up window,
              // which now signs through this door too. The Start button never sends one.
              ...(data.size_ok ? { p_size_ok: true } : {}),
            })
          : await sb.rpc("roof_care_sign_up_await_payment", {
              ...signing,
              ...(data.size_ok ? { p_size_ok: true } : {}),
            });
    if (error) throw new Error(error.message);
    if (!planId) throw new Error("The plan was not signed. Reload the page and try again.");
    // Dec 4, 2026: automatic renewal, agreed in person beside its terms. Kept before the
    // agreement goes, so the agreement carries it. A failure does not undo the sign-up: the
    // plan then shows no automatic renewal, and the window says so (AUTO_RENEW_NOT_KEPT).
    if (data.auto_renew === true && data.pay_method === "card" && quoted == null) {
      try {
        const { serverClient } = await import("@/lib/notify.server");
        const { keepAutoRenew } = await import("@/lib/roof-care-auto-renew.server");
        await keepAutoRenew(await serverClient(sb), planId, "in_person", data.agreed_by);
      } catch (e) {
        console.error("Plan sign-up: plan", planId, "automatic renewal was not kept —", e);
      }
    }
    // Where the agreement and the receipt go. A failure here does not undo the sign-up: the
    // plan then says it has no email address, and the office adds it.
    const email = (data.email ?? "").trim();
    if (email) {
      try {
        await sb.rpc("roof_care_set_email", { p_plan: planId, p_email: email });
      } catch {
        // Said on the plan.
      }
    }
    // Its invoice for the year, at once when the person signing may make invoices. A technician
    // may not: the plan then waits for the office, which makes it from the plan. A failure here
    // does not undo the sign-up; the plan says it has no invoice yet.
    const money = seesInvoices(p);
    if (money) {
      try {
        const { makePlanInvoice } = await import("@/lib/roof-care-plan-invoice.functions");
        await makePlanInvoice(sb, planId, { id: context.userId, name: nameOf(p) });
      } catch {
        // Said on the plan: "No invoice has been made for this plan yet."
      }
    }
    // The agreement, to the customer, now: they are standing there. What cannot go now (email
    // not set up, no service key on this server) goes with the scheduled run.
    if (email) await sendPlanEmailsNow(sb, planId);
    // Nov 24 (owner: "will they get an notification when there is a sign up but no payement?
    // they should"): the admins and the managers, now. It is told again every two days while
    // it waits (roof-care-pay-notice.ts).
    await tellSignedNotPaid(sb, planId, context.userId);
    // Nov 26: the plan is signed by now, whatever the read back does. A read that fails is
    // said as what it is, and never as "the plan was not started".
    let made: RoofCarePlan | undefined;
    try {
      made = (await plansOfSites(sb, [site.id], { money, field: !readsPlanTables(p) })).find(
        (x) => x.id === planId,
      );
    } catch (e) {
      console.error("Plan sign-up: plan", planId, "was not read back —", e);
    }
    if (!made) throw new PlanSignedNotRead(planId);
    return made;
  }
}

/**
 * Close the card payment pages still open for a plan (Nov 26; expirePlanCardPages in
 * roof-care-checkout.server.ts). With the server's key when there is one; without it the pages
 * are read with the caller's own sign-in and close by themselves within 75 minutes. Never throws.
 */
export async function closeCardPages(sb: Sb, planId: string): Promise<void> {
  try {
    const { expirePlanCardPages } = await import("@/lib/roof-care-checkout.server");
    const { serverClient } = await import("@/lib/notify.server");
    await expirePlanCardPages(await serverClient(sb), planId);
  } catch (e) {
    console.error("Roof Care: plan", planId, "its card pages were not closed —", e);
  }
}

/** The plan is signed and the page could not read it back. Carries the plan, so it is tied. */
export class PlanSignedNotRead extends Error {
  constructor(readonly planId: string) {
    super(CARE_SIGNED_NOT_READ);
    this.name = "PlanSignedNotRead";
  }
}

/**
 * Nothing was signed (Nov 30, 2026): the price the page showed is not today's, and the office
 * has to pick one. `ask`: the two prices as they stand, null when they are now the same.
 * `moved`: said when a pick came and the number on its button was no longer right.
 */
export class PlanPriceQuestion extends Error {
  constructor(
    readonly ask: CarePriceAsk | null,
    readonly moved?: string,
  ) {
    super(moved ?? (ask ? carePriceAskWords(ask) : "The price changed. Press again."));
    this.name = "PlanPriceQuestion";
  }
}

/**
 * The database's door for a plan at a quoted price (Dec 2, 2026; 20261202930000): the sign-up's
 * own arguments without the price the screen showed, and the quoted price. With a request, the
 * door that also ties the request. Newer than the generated types, so called loose.
 */
function signQuoted(
  sb: Sb,
  signing: Record<string, unknown>,
  quoted: number,
  o: { request: string | null; size_ok: boolean },
): Promise<{ data: string | null; error: { message: string } | null }> {
  const args: Record<string, unknown> = { ...signing, p_size_ok: o.size_ok, p_quoted: quoted };
  // A quoted plan has no price of the price list's to compare with.
  delete args["p_shown_price"];
  const loose = sb as unknown as {
    rpc: (
      fn: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: string | null; error: { message: string } | null }>;
  };
  return o.request
    ? loose.rpc("roof_care_sign_up_quoted_from_request", { p_request: o.request, ...args })
    : loose.rpc("roof_care_sign_up_quoted", args);
}

/** roof_care_sign_up_from_request (20261125300000): not in the generated types. */
type SignFromRequest = (
  fn: "roof_care_sign_up_from_request",
  args: Record<string, unknown>,
) => Promise<{ data: string | null; error: { message: string } | null }>;
const signFromRequest = (sb: Sb, args: Record<string, unknown>) =>
  (sb as unknown as { rpc: SignFromRequest }).rpc("roof_care_sign_up_from_request", args);

/** What starting a plan from a request answers. */
export interface StartedFromRequest {
  /** Null when the plan is signed and could not be read back (`unread`): the page reloads. */
  plan: RoofCarePlan | null;
  /** False when the plan is signed and the request could not be pointed at it. */
  tied: boolean;
  /** True when the plan is signed and the page could not read it back. */
  unread?: boolean;
  /**
   * Nov 30: nothing was signed. The price the page showed them is not today's price for this
   * property, and the office picks which one the plan starts at.
   */
  price?: CarePriceAsk;
  /**
   * Nov 30, 2026: nothing was signed. A pick came, and the number on its button was no longer
   * the price the plan would start at. Said to the office; `price` then holds the two prices
   * as they stand now, or is absent when they are the same again.
   */
  price_changed?: string;
}

/** The two numbers the screen showed with a price pick. */
const priceSeenInput = z.object({
  shown: z.number().finite().positive(),
  today: z.number().finite().positive(),
});

/**
 * The drive to a property and today's price there for one plan and size, worked out once for
 * a press (Nov 30, 2026; the audit's number 16). It was worked out by the Start button and then
 * again by the sign-up: when a map lookup fell back between the two, the prices differed and
 * the press failed, or the plan was signed at a number that was not the one on the button.
 * `price`: null when the office's prices have no plain price for that roof.
 */
async function driveAndPrice(
  sb: Sb,
  site: Site,
  sqft: number,
  plan: (typeof PLAN_KEYS)[number],
): Promise<{ drive: RoofCareDrive; price: number | null }> {
  const drive = await siteDrive(sb, site);
  if (!drive) throw new Error(NOT_PLACED_LINE);
  const { data: priced, error } = await sb.rpc("roof_care_price", {
    p_sqft: sqft,
    p_hours: drive.hours,
    p_miles: drive.miles,
  });
  if (error) throw new Error(error.message);
  const answer = readPriceAnswer(priced);
  const now = answer.ready ? answer.plans.find((o) => o.plan === plan) : undefined;
  return { drive, price: now ? now.price : null };
}

/**
 * A request as it stands this moment, ready for its plan to be signed at one property, or the
 * plain reason it is not (Nov 26; the audit's number 15). For the Start button and, since
 * Nov 30, 2026, for the sign-up window opened from a request: an answer somebody else gave
 * while the page sat open is seen here, before anything is signed.
 */
async function requestAtSite(
  context: Ctx,
  r: PublicRequestRow,
  siteId: string,
): Promise<PublicRequestRow> {
  const sb = context.supabase;
  if (r.roof_care_plan_id) {
    const { data: has, error: hErr } = await sb
      .from("roof_care_plans")
      .select("status")
      .eq("id", r.roof_care_plan_id)
      .maybeSingle();
    if (hErr) throw new Error(hErr.message);
    if (has?.status === "awaiting_payment" || has?.status === "active")
      throw new Error(REQUEST_HAS_PLAN);
  }
  let q = r;
  // Nov 30, 2026 (the audit's number 7): its plan was ended before it was ever paid, and its
  // opportunity was put on this property in the meantime. The request moves here, so the plan
  // can be started again (public_request_handle allows exactly this).
  if (q.site_id !== siteId) {
    const { requestOpenAgainAt, handleRequest } = await import("@/lib/public-requests.functions");
    const again = await requestOpenAgainAt(context, q);
    if (again && again.site_id === siteId)
      q = await handleRequest(context, {
        id: q.id,
        status: "matched",
        account_id: again.account_id,
        site_id: siteId,
      });
  }
  if (q.status !== "matched" || !q.account_id) throw new Error(REQUEST_SAY_WHO_FIRST);
  if (q.site_id !== siteId) throw new Error(REQUEST_OTHER_PROPERTY);
  return q;
}

/**
 * Signs the plan a request asks for through the one door (signUpPlan with its request), and
 * answers what the page needs: the plan, or the price question when nothing was signed.
 */
async function signForRequest(
  context: Ctx,
  data: z.infer<typeof signUpInput>,
  from: NonNullable<Parameters<typeof signUpPlan>[2]>,
): Promise<StartedFromRequest> {
  try {
    return { plan: await signUpPlan(context, data, from), tied: true };
  } catch (e) {
    // The plan is signed and tied; only the read back failed. Said as that.
    if (e instanceof PlanSignedNotRead) return { plan: null, tied: true, unread: true };
    if (e instanceof PlanPriceQuestion)
      return {
        plan: null,
        tied: false,
        ...(e.ask ? { price: e.ask } : {}),
        ...(e.moved ? { price_changed: e.moved } : {}),
      };
    // The database is the judge of the price: where it found two prices and this page found
    // one, its refusal is read and the office is asked all the same.
    const asked = carePriceAskFromRefusal(e instanceof Error ? e.message : "");
    if (asked) return { plan: null, tied: false, price: asked };
    throw e;
  }
}

/**
 * The sign-up window opened from a public Roof Care request (Nov 30, 2026; the audit's number
 * 1). It signed through the office's own door and tied the request in a second step, so the
 * price the page showed was never compared, the pick was never kept and the agreement never
 * explained it. Now it signs through the same door as Start the plan: the request is read
 * fresh, the price question is asked when the plan and the size in the window are the ones
 * the request names, and the plan is signed and tied in one step of the database. Everything
 * the window asks (the first inspection, a changed size or plan, a manager's tick) is kept.
 * The window opened with no request still calls signUpRoofCare, exactly as before.
 */
export const signUpRoofCareFromRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    signUpInput
      .extend({
        request_id: z.string().uuid(),
        price_choice: z.enum(["shown", "today"]).optional(),
        price_seen: priceSeenInput.optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<StartedFromRequest> => {
    await signedIn(context);
    const { readRequest } = await import("@/lib/public-requests.functions");
    const read = await readRequest(context, data.request_id);
    if (!read || read.status === "dismissed" || !carePrefill(read))
      throw new Error(CARE_START_NOT_A_PLAN);
    const r = await requestAtSite(context, read, data.site_id);
    // What the window itself asked, with nothing of the request's in it.
    return signForRequest(context, signUpInput.parse(data), {
      request: r,
      ...(data.price_choice ? { price_choice: data.price_choice } : {}),
      ...(data.price_seen ? { price_seen: data.price_seen } : {}),
    });
  });

/**
 * Start the plan a customer picked on the public Roof Care page, with no sign-up window (owner,
 * Nov 24: "it should just ask us to confirm the roof size, then send the payment link and once
 * paid the opp should flip to won"). The customer already picked the plan, typed the size, said
 * how they pay and ticked the terms, so the office is asked nothing again.
 *
 * Every rule of the sign-up still runs (signUpPlan): the price is read fresh, the size is
 * checked against the map, one plan to a property. The first inspection is the usual choice,
 * the inspection window. What cannot be started this way (no size typed, older terms) is
 * refused in plain words, and the sign-up window is still there for it.
 */
export const startPlanFromRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        request_id: z.string().uuid(),
        site_id: z.string().uuid(),
        // Nov 26: the office looked at both addresses and pressed "Start the plan at this
        // property". Without it a plan starts only at the building the request names.
        address_ok: z.boolean().optional(),
        // Nov 30 (the audit's number 16): the office's pick when the price the page showed is
        // not today's. Without it, and with two different prices, nothing is signed.
        price_choice: z.enum(["shown", "today"]).optional(),
        // Nov 30, 2026 (the audit of that day, number 16): the two numbers the box showed with
        // the pick. When the one on the pressed button is no longer right, nothing is signed.
        price_seen: priceSeenInput.optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<StartedFromRequest> => {
    const p = await signedIn(context);
    const sb = context.supabase;
    const { readRequest, handleRequest } = await import("@/lib/public-requests.functions");
    // The request as it stands this moment (Nov 26; the audit's number 15): an answer somebody
    // else gave while this page sat open is seen here, before anything is signed.
    const read = await readRequest(context, data.request_id);
    if (!read || read.status === "dismissed") throw new Error(CARE_START_NOT_A_PLAN);
    const can = careStartsItself(carePrefill(read), ROOF_CARE_TERMS_VERSION);
    if (!can.ok) throw new Error(can.why);
    const ask = carePrefill(read)!;
    const r = await requestAtSite(context, read, data.site_id);
    const site = await siteOf(sb, data.site_id);
    // Number 17: by itself only at the building they wrote. At an address that is only alike,
    // a person looks at both and presses once more.
    if (!data.address_ok && !sameBuilding(requestBuilding(r), siteBuilding(site)))
      throw new Error(CARE_START_OTHER_ADDRESS);
    // A try that failed half way, pressed again: the plan this request already made here is
    // found by its note and the request is pointed at it. Nothing is signed a second time.
    const { data: here, error: lErr } = await sb
      .from("roof_care_plans")
      .select("id, notes, status")
      .eq("site_id", data.site_id)
      .in("status", ["awaiting_payment", "active"]);
    if (lErr) throw new Error(lErr.message);
    const mine = (here ?? []).find((x) => (x.notes ?? "").includes(carePrefillNote(ask)));
    if (mine) {
      const tied = await tieRequest(context, handleRequest, data, mine.id);
      return { ...(await readSignedPlan(sb, p, data.site_id, mine.id)), tied };
    }
    // Dec 2, 2026 (owner: "13. go"): the size they typed is more than 20% under the map's, so
    // only a manager or an admin signs it, with a tick that is in the sign-up window. Until
    // that day the request was answered, nothing started and nobody who can sign it was told.
    // Now the admins and the managers are told, once for a request (request-size-told.ts), and
    // the sentence says where the tick is. Nothing is signed here, as before.
    const mapSqft = site.map_roof_sqft == null ? null : Number(site.map_roof_sqft);
    if (mapSqft != null && sizeAgainstMap(ask.sqft!, mapSqft) === "smaller") {
      const boss = managesTickets(p);
      const told = requestSizeTells(boss)
        ? await tellRequestSizeWaits(sb, r, { map: mapSqft, typed: ask.sqft! })
        : false;
      throw new Error(sizeSmallerAtRequest(mapSqft, ask.sqft!, boss, told));
    }
    // The price today, for the size they typed: the plan is saved at it or not at all.
    // Nov 30, 2026 (the audit's number 16): the drive is worked out here, once, and handed to
    // the sign-up, which worked it out a second time.
    const { drive, price: today } = await driveAndPrice(sb, site, ask.sqft!, ask.plan);
    if (today == null) throw new Error(CARE_START_NO_PRICE);
    // Nov 30 (owner: "go on 16"): the price the page showed them against today's. When the two
    // differ the plan does not start by itself: both are answered, and the office picks one
    // (signUpPlan asks, for this button and for the sign-up window alike). Then it is signed
    // and pointed at by the request in one step of the database, so the opportunity turns Won
    // by itself the day the plan is paid (Nov 23) and no second press signs again.
    return signForRequest(
      context,
      {
        site_id: data.site_id,
        plan: ask.plan,
        sqft: ask.sqft!,
        first: CARE_START_FIRST_VISIT,
        pay_method: ask.pay_method,
        agreed_by: ask.agreed_by,
        notes: carePrefillNote(ask),
        email: looksLikeEmail(ask.customer_email) ? ask.customer_email : "",
        terms_agreed: true,
        shown_price: today,
      },
      {
        request: r,
        drive,
        ...(data.price_choice ? { price_choice: data.price_choice } : {}),
        ...(data.price_seen ? { price_seen: data.price_seen } : {}),
      },
    );
  });

/** Points a request at the plan it became. False, never a throw, when that did not go. */
async function tieRequest(
  context: Ctx,
  handle: (
    c: Ctx,
    d: { id: string; status: "matched"; site_id: string; plan_id: string },
  ) => Promise<unknown>,
  data: { request_id: string; site_id: string },
  planId: string,
): Promise<boolean> {
  try {
    await handle(context, {
      id: data.request_id,
      status: "matched",
      site_id: data.site_id,
      plan_id: planId,
    });
    return true;
  } catch (e) {
    console.error("Plan from a request: request", data.request_id, "was not tied —", e);
    return false;
  }
}

/** A plan that is already signed, read for the page; `unread` when it could not be. */
async function readSignedPlan(
  sb: Sb,
  p: Awaited<ReturnType<typeof signedIn>>,
  siteId: string,
  planId: string,
): Promise<{ plan: RoofCarePlan | null; unread?: boolean }> {
  try {
    const plan = (
      await plansOfSites(sb, [siteId], { money: seesInvoices(p), field: !readsPlanTables(p) })
    ).find((x) => x.id === planId);
    if (plan) return { plan };
  } catch (e) {
    console.error("Plan from a request: plan", planId, "was not read back —", e);
  }
  return { plan: null, unread: true };
}

/** A roof the page priced, but the office's prices have no plain price for today. */
export const CARE_START_NO_PRICE =
  "This roof has no plain price today, so the plan was not started. Open the sign-up to see why.";

/**
 * A request whose typed size is far under the map's: the admins and the managers, once for the
 * request (Dec 2, 2026). True when they have been told, now or before. Never throws.
 */
async function tellRequestSizeWaits(
  sb: Sb,
  r: PublicRequestRow,
  sizes: { map: number; typed: number },
): Promise<boolean> {
  try {
    const { tellRequestSizeNeedsManager } = await import("@/lib/roof-care-notify.server");
    return await tellRequestSizeNeedsManager(sb, r, sizes);
  } catch (e) {
    console.error("Request size notice:", r.reference, "—", e instanceof Error ? e.message : e);
    return false;
  }
}

/** "Signed, not paid" to the admins and the managers. Never throws: the sign-up stands. */
async function tellSignedNotPaid(sb: Sb, planId: string, actorId: string): Promise<void> {
  try {
    const { tellPlanSignedNotPaid } = await import("@/lib/roof-care-notify.server");
    await tellPlanSignedNotPaid(sb, planId, actorId);
  } catch (e) {
    console.error("Plan not paid notice: plan", planId, "—", e instanceof Error ? e.message : e);
  }
}

/** The agreement and the receipt of one plan, sent at once when they can be. Never throws. */
async function sendPlanEmailsNow(sb: Sb, planId: string): Promise<void> {
  try {
    const { dispatchPlanEmails } = await import("@/lib/roof-care-email.server");
    await dispatchPlanEmails(sb, { planId });
  } catch (e) {
    console.error("Roof Care plan email: plan", planId, "—", e instanceof Error ? e.message : e);
  }
}

/** Give or correct the email on a plan. A changed address gets the agreement (and receipt) again. */
export const setRoofCareEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        plan_id: z.string().uuid(),
        email: z
          .string()
          .trim()
          .max(254)
          .refine((v) => v === "" || looksLikeEmail(v), EMAIL_BAD),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    await signedIn(context);
    const sb = context.supabase;
    const { error } = await sb.rpc("roof_care_set_email", {
      p_plan: data.plan_id,
      p_email: data.email,
    });
    if (error) throw new Error(error.message);
    if (data.email) await sendPlanEmailsNow(sb, data.plan_id);
    return { ok: true };
  });

export interface PushBackResult {
  due_by: string;
  days_past_first: number;
  /** The ticket's day moved with it, when it had one. */
  ticket_moved_to: string | null;
}

export const pushBackRoofCareVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        visit_id: z.string().uuid(),
        days: z.number().int().min(1).max(365),
        reason: z.string().trim().max(500).optional(),
        // The customer asked for it (Nov 19): it decides the renewal when the year closes
        // with this inspection still owed.
        customer: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<PushBackResult> => {
    const p = await signedIn(context);
    const sb = context.supabase;
    const { data: res, error } = await sb.rpc("roof_care_push_back", {
      p_visit: data.visit_id,
      p_days: data.days,
      p_reason: data.reason ?? "",
      ...(data.customer ? { p_customer: true } : {}),
    });
    if (error) throw new Error(error.message);
    const r = (res ?? {}) as Record<string, unknown>;
    const jobId = typeof r["job_id"] === "string" ? r["job_id"] : null;
    const dateTo = typeof r["date_to"] === "string" ? r["date_to"] : null;
    if (jobId && dateTo) {
      const { moveCarePlanTicketDate } = await import("@/lib/service.functions");
      try {
        await moveCarePlanTicketDate(sb, jobId, dateTo, { id: context.userId, name: nameOf(p) });
      } catch (e) {
        throw new Error(
          `The inspection was pushed back, but its ticket's day was not moved: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
    return {
      due_by: String(r["due_by"] ?? ""),
      days_past_first: Number(r["days_past_first"] ?? 0),
      ticket_moved_to: jobId && dateTo ? dateTo : null,
    };
  });

/**
 * Where the plan stands before Storm inspection is pressed (Nov 19, late): one the plan
 * includes, or a further one that is billed, with what it costs after what is left of the minor
 * repairs. The office's; the database refuses anyone else.
 */
export const roofCareStormOffer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ plan_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<StormOffer> => {
    const { data: answer, error } = await context.supabase.rpc("roof_care_storm_offer", {
      p_plan: data.plan_id,
    });
    if (error) throw new Error(error.message);
    const offer = readStormOffer(answer);
    if (!offer) throw new Error("The storm inspection's answer could not be read");
    return offer;
  });

export const addRoofCareStorm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        plan_id: z.string().uuid(),
        // The screen said this one is billed, and what it costs, before it was pressed.
        billed_ok: z.boolean().default(false),
        // One was already added today, and the box's tick says a second is wanted (Nov 20).
        again_ok: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ job_id: string | null }> => {
    const p = await signedIn(context);
    const sb = context.supabase;
    const { data: jobId, error } = await sb.rpc("roof_care_add_storm", {
      p_plan: data.plan_id,
      p_billed_ok: data.billed_ok,
      ...(data.again_ok ? { p_again_ok: true } : {}),
    });
    if (error) throw new Error(error.message);
    if (jobId) {
      const { announceCarePlanTickets } = await import("@/lib/service.functions");
      await announceCarePlanTickets(sb, [jobId], { id: context.userId, name: nameOf(p) });
    }
    return { job_id: jobId ?? null };
  });

/**
 * Take off a storm inspection added by mistake (Nov 20): a manager's or an admin's, while its
 * ticket is not started and nothing of it is invoiced. `made_included`: a billed one that
 * became the one the plan includes, with its ticket's number when it has one.
 */
export const removeRoofCareStorm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ visit_id: z.string().uuid() }).parse(d))
  .handler(
    async ({ data, context }): Promise<{ made_included: boolean; number: number | null }> => {
      const { data: res, error } = await context.supabase.rpc("roof_care_remove_storm", {
        p_visit: data.visit_id,
      });
      if (error) throw new Error(error.message);
      const r = (res ?? {}) as Record<string, unknown>;
      const n = Number(r["made_included_number"]);
      return {
        made_included: r["made_included"] === true,
        number: Number.isFinite(n) && n > 0 ? n : null,
      };
    },
  );

/**
 * Skip an inspection (Nov 20): a manager or an admin says we will not do it, with a reason.
 * Its ticket comes off the board and is not made again; it still counts as an inspection owed.
 */
export const skipRoofCareVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        visit_id: z.string().uuid(),
        reason: z.string().trim().min(1, SKIP_REASON_NEEDED).max(500),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ticket: number | null }> => {
    const { data: res, error } = await context.supabase.rpc("roof_care_skip_visit", {
      p_visit: data.visit_id,
      p_reason: data.reason,
    });
    if (error) throw new Error(error.message);
    const n = Number((res as { number?: unknown } | null)?.number);
    return { ticket: Number.isFinite(n) && n > 0 ? n : null };
  });

/**
 * Undo a skip (owner, Dec 2, 2026: "15. go"): a manager or an admin, on a plan in force. The
 * database does all of it (roof_care_unskip, 20261202910000): the inspection is no longer
 * skipped, the ticket the skip took off the board comes back, and with none the site makes it
 * as its morning run would. A ticket that came back gets the same quiet sync a ticket put back
 * from Deleted gets (its technician's timer, with no second "assigned" notice). The function is
 * newer than the generated types, so it is called through database-rpc.ts.
 */
export const unskipRoofCareVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ visit_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<UnskipResult> => {
    const p = await signedIn(context);
    const sb = context.supabase;
    const { data: res, error } = await databaseRpc(sb)("roof_care_unskip", {
      p_visit: data.visit_id,
    });
    if (error) throw new Error(error.message);
    const out = readUnskip(res);
    const jobId = (res as { job_id?: unknown } | null)?.job_id;
    if (out.restored && typeof jobId === "string") {
      try {
        const { resyncRestoredCareTicket } = await import("@/lib/service.functions");
        await resyncRestoredCareTicket(sb, jobId, { id: context.userId, name: nameOf(p) });
      } catch (e) {
        // The skip is undone and the ticket is back either way.
        console.error("Undo skip: ticket", jobId, "was not synced —", e);
      }
    }
    return out;
  });

/** A manager or an admin confirms a roof size that was not checked against the map (Nov 20). */
export const confirmRoofCareSize = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ plan_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    const { error } = await context.supabase.rpc("roof_care_confirm_size", {
      p_plan: data.plan_id,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ── Correcting a plan's roof size (owner, Nov 24) ───────────────────────────────────────────

export type { SizeOffer };

/** A manager's or an admin's, said in plain words before the database says it. */
async function sizeManager(ctx: Ctx) {
  const p = await signedIn(ctx);
  if (!managesTickets(p)) throw new Error(SIZE_CORRECT_MANAGERS);
  return p;
}

/**
 * What a corrected roof size would do to a plan, before anything is saved. The database
 * answers it (roof_care_size_offer, Nov 26): the same arithmetic and the same refusals as Save,
 * so the price shown is the price Save keeps. Until then this asked today's price list for the
 * whole year at the new size, and a change of the list since the sign-up was billed or refunded
 * with the size. Now only the part that comes from the size moves the price (owner, Nov 25).
 * What Save would refuse is said here, in the database's own words: a renewal that waits, a
 * year renewed with a credit, a payment on the invoice, a bank payment on its way.
 */
export const roofCareSizeOffer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ plan_id: z.string().uuid(), sqft: sqftInput }).parse(d))
  .handler(async ({ data, context }): Promise<SizeOffer> => {
    await sizeManager(context);
    if (!(data.sqft > 0)) throw new Error(SIZE_NEEDED);
    // Dec 2, 2026: a plan signed at a quoted price is not re-priced from the price list.
    await refuseIfQuoted(context.supabase, data.plan_id, SIZE_QUOTED);
    const { data: answer, error } = await databaseRpc(context.supabase)("roof_care_size_offer", {
      p_plan: data.plan_id,
      p_sqft: data.sqft,
    });
    if (error) throw new Error(error.message);
    const offer = readSizeOffer(answer);
    if (!offer) throw new Error("The new price could not be read. Press Show the new price again.");
    return offer;
  });

/** What saving a corrected size answers. */
export interface SizeCorrected {
  change: PlanSizeChange;
  /** A plan that waits for its payment: whether its invoice was made again at the new price. */
  invoice_made: boolean;
  /** The address the customer was emailed at, or null. */
  emailed_to: string | null;
  /** Why the email did not go, when it was asked for and did not. */
  email_reason: string | null;
}

/**
 * Save a corrected roof size. The database does the whole of it in one step (the size, the
 * price of a plan that waits, the record of the change, the old unpaid invoice gone). Then the
 * new invoice is made, and the customer is emailed the new price when the manager ticked so,
 * with the payment link for a card plan (owner: "can it be combined with the new price
 * payment?"). A failure after the database's step never undoes it: the answer says what did
 * not happen.
 */
export const correctRoofCareSize = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        plan_id: z.string().uuid(),
        sqft: sqftInput,
        shown_price: z.number().finite().positive(),
        note: z.string().trim().max(500).optional(),
        email: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<SizeCorrected> => {
    const p = await sizeManager(context);
    const sb = context.supabase;
    if (!(data.sqft > 0)) throw new Error(SIZE_NEEDED);
    // Dec 2, 2026: a plan signed at a quoted price is not re-priced from the price list. Asked
    // before anything is closed or written.
    await refuseIfQuoted(sb, data.plan_id, SIZE_QUOTED);
    // Nov 26 (the audit of Nov 25, number 1): a card payment page opened before the correction
    // asks for the old price. It is closed before the price changes, so nobody pays the old
    // amount on it. It never throws; a page it could not close still closes by itself.
    await closeCardPages(sb, data.plan_id);
    const { data: answer, error } = await databaseRpc(sb)("roof_care_correct_size", {
      p_plan: data.plan_id,
      p_sqft: data.sqft,
      p_shown_price: data.shown_price,
      p_note: data.note ?? null,
    });
    if (error) throw new Error(error.message);
    const change = readSizeChange(answer);
    if (!change)
      throw new Error("The size was saved, but the answer could not be read. Reload the page.");
    let invoice_made = false;
    const who = { id: context.userId, name: nameOf(p) };
    if (change.paid) {
      // A plan year already paid: a bigger roof is billed the difference on its own invoice.
      if ((change.owed ?? 0) > 0 && seesInvoices(p)) {
        try {
          const { makeSizeInvoice } = await import("@/lib/roof-care-plan-invoice.functions");
          await makeSizeInvoice(sb, data.plan_id, who, change.from_sqft);
          invoice_made = true;
        } catch (e) {
          // Said on the plan, with a button to make it.
          console.error("Corrected size: plan", data.plan_id, "has no size invoice —", e);
        }
      }
    } else if (change.repriced && seesInvoices(p)) {
      try {
        const { makePlanInvoice } = await import("@/lib/roof-care-plan-invoice.functions");
        await makePlanInvoice(sb, data.plan_id, who);
        invoice_made = true;
      } catch (e) {
        // Said on the plan: "No invoice has been made for this plan yet."
        console.error("Corrected size: plan", data.plan_id, "has no new invoice —", e);
      }
    }
    let emailed_to: string | null = null;
    let email_reason: string | null = null;
    if (data.email && change.repriced) {
      try {
        const { emailSizeCorrected } = await import("@/lib/roof-care-pay-link.functions");
        emailed_to = (await emailSizeCorrected(context, data.plan_id, change)).to;
      } catch (e) {
        email_reason = e instanceof Error ? e.message : String(e);
      }
    }
    // Nov 30, 2026 (the audit's 14d): a plan that waits took a new price. The opportunity of
    // the request it came from says the plan's price, so it is not Won at the old number.
    if (!change.paid && change.repriced)
      await opportunityTakesPlanPrice(sb, data.plan_id, change.to_price);
    return { change, invoice_made, emailed_to, email_reason };
  });

/**
 * The opportunity a plan's public request made says the plan's price (Nov 30, 2026; the audit's
 * 14d). It was left at the price the public page showed when the plan was corrected to another
 * size. The sign-up does the same in the database, in its own step
 * (roof_care_sign_up_from_request). A plan that came from no request has no such opportunity,
 * and nothing is written. Never throws: the correction stands.
 */
async function opportunityTakesPlanPrice(sb: Sb, planId: string, price: number): Promise<void> {
  try {
    if (!(price > 0)) return;
    const { data: asked, error } = await sb
      .from("public_requests")
      .select("opportunity_id")
      .eq("roof_care_plan_id", planId);
    if (error) throw new Error(error.message);
    const ids = [...new Set((asked ?? []).flatMap((q) => q.opportunity_id ?? []))];
    if (!ids.length) return;
    const { error: uErr } = await sb
      .from("crm_opportunities")
      .update({ est_value: price })
      .in("id", ids)
      .is("deleted_at", null);
    if (uErr) throw new Error(uErr.message);
  } catch (e) {
    console.error("Corrected size: plan", planId, "its opportunity kept the old amount —", e);
  }
}

/**
 * The refund for a smaller roof was sent (Nov 24). The database works what is owed, keeps the
 * day and the reference, and settles the plan (roof_care_size_refund_sent): no amount is typed.
 * `shown` is the amount the screen said was owed back (Nov 26): the database refuses when that
 * is no longer what is owed, so a size corrected again after the refund was mailed is not
 * recorded at the wrong amount from a screen left open.
 */
export const recordRoofCareSizeRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        plan_id: z.string().uuid(),
        on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        ref: z.string().trim().max(80).optional(),
        // A page left open from before this was asked for sends none: said in plain words.
        shown: z
          .number({ required_error: SIZE_REFUND_RELOAD, invalid_type_error: SIZE_REFUND_RELOAD })
          .finite(SIZE_REFUND_RELOAD)
          .positive(SIZE_REFUND_RELOAD),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ amount: number }> => {
    await sizeManager(context);
    const { data: entry, error } = await databaseRpc(context.supabase)(
      "roof_care_size_refund_sent",
      {
        p_plan: data.plan_id,
        p_on: data.on,
        p_ref: data.ref ?? null,
        p_shown_amount: data.shown,
      },
    );
    if (error) throw new Error(error.message);
    const amount = Number((entry as { amount?: unknown } | null)?.amount);
    return { amount: Number.isFinite(amount) ? amount : 0 };
  });

export const endRoofCarePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        plan_id: z.string().uuid(),
        reason: z.string().trim().min(1, "Type why the plan is ending").max(500),
        refund: z.number().finite().min(0).max(10_000_000).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true; refund: number }> => {
    await signedIn(context);
    // Ended with its refund (Nov 19): the database works the sum and keeps the amount the
    // manager confirmed. Left out, the worked amount is taken.
    const { data: worked, error } = await context.supabase.rpc("roof_care_end_refund", {
      p_plan: data.plan_id,
      p_reason: data.reason,
      ...(data.refund == null ? {} : { p_refund: data.refund }),
    });
    // Dec 2, 2026 (owner: "20. go"): "End the renewal first" is said as the button is named,
    // "Cancel the renewal first" (endRefusalWords). Every other refusal passes as it is.
    if (error) throw new Error(endRefusalWords(error.message));
    // Nov 26: an ended plan takes no payment, so a card page still open for it is closed.
    await closeCardPages(context.supabase, data.plan_id);
    const confirmed = Number((worked as { confirmed?: unknown } | null)?.confirmed);
    return { ok: true, refund: Number.isFinite(confirmed) ? confirmed : 0 };
  });

/** What ending the plan today would refund, for the End plan box. The office's alone. */
export const roofCareRefund = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ plan_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<RefundWorked> => {
    await signedIn(context);
    const { data: worked, error } = await context.supabase.rpc("roof_care_refund", {
      p_plan: data.plan_id,
    });
    if (error) throw new Error(error.message);
    const w = readRefundWorked(worked);
    if (!w) throw new Error("The refund could not be worked out");
    return w;
  });

/** The refund was sent to the customer. */
export const markRoofCareRefundSent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        plan_id: z.string().uuid(),
        on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        ref: z.string().trim().max(80).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    await signedIn(context);
    const { error } = await context.supabase.rpc("roof_care_refund_sent", {
      p_plan: data.plan_id,
      p_on: data.on,
      p_ref: data.ref ?? "",
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * A manager changes a refund that is owed (owner, Nov 20). The database decides who may, checks
 * the amount against what was paid, and keeps the change (roof_care_change_refund).
 */
export const changeRoofCareRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        plan_id: z.string().uuid(),
        amount: z.number().finite().min(0, "Type the refund: 0 or more").max(100_000_000),
        reason: z.string().trim().min(1, REFUND_CHANGE_REASON_NEEDED).max(300),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    await signedIn(context);
    const { error } = await context.supabase.rpc("roof_care_change_refund", {
      p_plan: data.plan_id,
      p_amount: data.amount,
      p_reason: data.reason,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Card money that had to go back was sent back (owner, Nov 20). A manager's or an admin's. */
export const markRoofCareCardSentBack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        payment_id: z.string().uuid(),
        on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        ref: z.string().trim().max(80).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    await signedIn(context);
    const { error } = await context.supabase.rpc("roof_care_card_sent_back", {
      p_payment: data.payment_id,
      p_on: data.on,
      p_ref: data.ref ?? "",
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Close out an expired plan that will not be renewed (owner, Nov 19: "do we ever have the
 * ability to dismiss that? say its owed and been 6 months and they just dont seem interested").
 * A manager's. `dropped`: how many inspections still owed were dropped with it.
 */
export const closeOutRoofCarePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        plan_id: z.string().uuid(),
        reason: z.string().trim().min(1, "Type why it is closed out").max(500),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true; dropped: number }> => {
    await signedIn(context);
    const { data: n, error } = await context.supabase.rpc("roof_care_close_out", {
      p_plan: data.plan_id,
      p_reason: data.reason,
    });
    if (error) throw new Error(error.message);
    return { ok: true, dropped: Number(n) || 0 };
  });

// ── Renewal (owner, Nov 19) ─────────────────────────────────────────────────────────────────

/** What renewing the plan today would be, for the Renew box. The office's alone. */
export const roofCareRenewalOffer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ plan_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<RenewalOffer> => {
    await signedIn(context);
    // Dec 2, 2026: a plan signed at a quoted price is not renewed at the price list's price.
    await refuseIfQuoted(context.supabase, data.plan_id, RENEW_QUOTED);
    const { data: answer, error } = await context.supabase.rpc("roof_care_renewal_offer", {
      p_plan: data.plan_id,
    });
    if (error) throw new Error(error.message);
    const offer = readRenewalOffer(answer);
    if (!offer) throw new Error("The renewal could not be worked out");
    return offer;
  });

/**
 * Renew the plan: the database makes next year's plan, waiting for its payment, and this makes
 * its invoice when the person renewing may make invoices. `invoice_id`: the invoice to open;
 * null when there is none (nobody here makes invoices, or the renewal is at no charge and
 * started by itself: `started`).
 */
export const renewRoofCarePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        plan_id: z.string().uuid(),
        // What happens with an inspection still owed; left out when none is.
        choice: z
          .enum(RENEWAL_CHOICES, { errorMap: () => ({ message: RENEWAL_CHOICE_NEEDED }) })
          .nullable()
          .optional(),
        pay_method: z.enum(PAY_METHODS, { errorMap: () => ({ message: PAY_METHOD_NEEDED }) }),
        pay_note: z.string().trim().max(120).optional(),
        // The yearly price the box showed: the renewal is saved at that price or not at all.
        shown_price: z.number().finite().positive(),
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ plan_id: string; invoice_id: string | null; started: boolean }> => {
      const p = await signedIn(context);
      const sb = context.supabase;
      // Dec 2, 2026: a plan signed at a quoted price is not renewed at the price list's price.
      await refuseIfQuoted(sb, data.plan_id, RENEW_QUOTED);
      const { data: planId, error } = await sb.rpc("roof_care_renew", {
        p_plan: data.plan_id,
        ...(data.choice ? { p_choice: data.choice } : {}),
        p_pay_method: data.pay_method,
        p_pay_note: data.pay_note ?? "",
        p_shown_price: data.shown_price,
      });
      if (error) throw new Error(error.message);
      // The renewal's agreement and receipt go where last year's went.
      try {
        const { data: old } = await sb
          .from("roof_care_plans")
          .select("customer_email")
          .eq("id", data.plan_id)
          .maybeSingle();
        if (old?.customer_email) {
          await sb.rpc("roof_care_set_email", { p_plan: planId, p_email: old.customer_email });
          await sendPlanEmailsNow(sb, planId);
        }
      } catch {
        // The office adds the address on the plan.
      }
      const { data: made } = await sb
        .from("roof_care_plans")
        .select("status")
        .eq("id", planId)
        .maybeSingle();
      // At no charge (neither inspection was done): the database started the year by itself.
      if (made?.status === "active") {
        const { announceCarePlanTickets } = await import("@/lib/service.functions");
        await announceCarePlanTickets(sb, await ticketIdsOfPlan(sb, planId), {
          id: context.userId,
          name: nameOf(p),
        });
        return { plan_id: planId, invoice_id: null, started: true };
      }
      let invoiceId: string | null = null;
      if (seesInvoices(p)) {
        try {
          const { makePlanInvoice } = await import("@/lib/roof-care-plan-invoice.functions");
          invoiceId = (await makePlanInvoice(sb, planId, { id: context.userId, name: nameOf(p) }))
            .id;
        } catch {
          // Said on the plan: "No invoice has been made for this plan yet."
        }
      }
      // Nov 24: a renewal that waits for its payment is told like a sign-up.
      await tellSignedNotPaid(sb, planId, context.userId);
      return { plan_id: planId, invoice_id: invoiceId, started: false };
    },
  );

/**
 * An additional service asked for on site (owner, Nov 18: "they should be able to sign others up
 * for a plan or additional service and get credit"; the credit "is just a name"). Typed in
 * words until the list of services is settled. The database makes the opportunity, with nobody
 * on it yet and the signed-in person's name as who took it down: a technician cannot write
 * opportunities themselves.
 */
export const requestAdditionalService = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        site_id: z.string().uuid(),
        services: z.string().trim().min(1, "Type what the customer is asking for").max(180),
        details: z.string().trim().max(2000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    const p = await signedIn(context);
    const { data: id, error } = await context.supabase.rpc("request_additional_service", {
      p_site: data.site_id,
      p_services: data.services,
      p_details: data.details ?? "",
    });
    if (error) throw new Error(error.message);
    // Nov 24 (owner: "we also need notifications for a new opportunity"): this made an
    // opportunity and told nobody. The people on the "New opportunity" line on Admin ›
    // Reminders are told now, and anyone on "Each step", once. Never fails the request.
    const { tellStep } = await import("@/lib/work-steps.server");
    const step = {
      kind: OPPORTUNITY_NEW_KIND,
      notice: onSiteRequestNotice({ services: data.services, who: nameOf(p) ?? "Someone" }),
      url: `/opportunities?id=${id}`,
      actorId: context.userId,
      sb: context.supabase,
    };
    const told = await tellStep({ ...step, key: "opportunity.opened" });
    await tellStep({ ...step, key: "opportunity.steps", skip: told });
    return { id };
  });
