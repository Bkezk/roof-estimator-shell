/**
 * Turning automatic renewal off (Dec 4, 2026; roof-care-auto-renew.ts). The office's button on
 * the plan, and the customer's own renewal page (/renewal/<token>), online: Kentucky and
 * Tennessee ask that a customer who agreed online can cancel online. Either way a confirmation
 * the customer can keep goes by email.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import type { Client } from "@/lib/notify.server";
import { PUBLIC_NOT_READY, PUBLIC_TOO_MANY, PUBLIC_TRY_AGAIN } from "@/lib/public-forms";
import {
  AUTO_RENEW_ALREADY_OFF,
  AUTO_RENEW_OFF_DONE,
  autoRenewLine,
  cleanRenewalToken,
} from "@/lib/roof-care-auto-renew";
import { asPlanKey, planNumberLabel, readsPlanTables } from "@/lib/roof-care-plan";
import { PLAN_NAMES } from "@/lib/roof-care-price";

export const AUTO_RENEW_OFFICE_ONLY = "Only the office can turn automatic renewal off here.";
export const RENEWAL_PAGE_CLOSED =
  "This renewal link is not in use. Reply to any email about your plan, or call us.";

type Row = Record<string, unknown>;
const looseFrom = (c: Client) =>
  c as unknown as {
    from: (t: string) => {
      select: (s: string) => {
        eq: (
          k: string,
          v: string,
        ) => {
          maybeSingle: () => PromiseLike<{ data: Row | null; error: { message: string } | null }>;
        };
      };
    };
  };

const PLAN_COLS =
  "id, plan, plan_number, site_id, status, renews_on, agreed_by, customer_email, auto_renew, auto_renew_off_at, card_brand, card_last4";

/** Email the customer that it is off. Best effort: a failure is logged, never thrown. */
async function emailOff(admin: Client, plan: Row): Promise<boolean> {
  try {
    const to = String(plan["customer_email"] ?? "").trim();
    const key = asPlanKey(plan["plan"]);
    if (!to || !key) return false;
    const [{ sendEmail }, { autoRenewOffEmail }] = await Promise.all([
      import("@/lib/notify.server"),
      import("@/lib/roof-care-email"),
    ]);
    const [{ data: site }, { data: company }] = await Promise.all([
      admin
        .from("crm_sites")
        .select("name, address1, city, state, zip")
        .eq("id", String(plan["site_id"]))
        .maybeSingle(),
      admin.from("company_settings").select("company_name, phone, email").limit(1),
    ]);
    const co = company?.[0];
    const mail = autoRenewOffEmail({
      plan: key,
      plan_number: plan["plan_number"] == null ? null : Number(plan["plan_number"]),
      site: (site?.name ?? "").trim(),
      address: [site?.address1, site?.city, [site?.state, site?.zip].filter(Boolean).join(" ")]
        .map((x) => (x ?? "").trim())
        .filter(Boolean)
        .join(", "),
      agreed_by: String(plan["agreed_by"] ?? ""),
      renews_on: plan["renews_on"] ? String(plan["renews_on"]) : null,
      company: (co?.company_name ?? "").trim() || "JBK Commercial Roofing",
      contact: [co?.phone, co?.email]
        .map((x) => (x ?? "").trim())
        .filter(Boolean)
        .join(" or "),
    });
    const r = await sendEmail({
      to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      kind: "customer",
    });
    if (!r.ok) console.error("Automatic renewal: the confirmation did not go —", r.error);
    return r.ok;
  } catch (e) {
    console.error("Automatic renewal: the confirmation did not go —", e);
    return false;
  }
}

/** The office's Turn off on the plan. */
export const turnOffAutoRenew = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ plan_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<{ message: string; emailed: boolean }> => {
    const { readProfile } = await import("@/lib/profile-cache.server");
    const me = await readProfile(context.supabase, context.userId);
    if (!readsPlanTables(me)) throw new Error(AUTO_RENEW_OFFICE_ONLY);
    const { data: seen, error: sErr } = await context.supabase.rpc("roof_care_plan_seen", {
      p_plan: data.plan_id,
    });
    if (sErr) throw new Error(sErr.message);
    if (seen !== true) throw new Error("That plan was not found");
    const [{ serverClient }, { stopAutoRenew }] = await Promise.all([
      import("@/lib/notify.server"),
      import("@/lib/roof-care-auto-renew.server"),
    ]);
    const admin = await serverClient(context.supabase);
    const who =
      String(me?.full_name ?? "").trim() || String(me?.email ?? "").trim() || "The office";
    if (!(await stopAutoRenew(admin, data.plan_id, `${who} (office)`)))
      return { message: AUTO_RENEW_ALREADY_OFF, emailed: false };
    const { data: plan } = await looseFrom(admin)
      .from("roof_care_plans")
      .select(PLAN_COLS)
      .eq("id", data.plan_id)
      .maybeSingle();
    return { message: AUTO_RENEW_OFF_DONE, emailed: plan ? await emailOff(admin, plan) : false };
  });

/** What the customer's renewal page shows. */
export interface RenewalPageFacts {
  state: "on" | "off" | "closed";
  plan_name: string;
  plan_label: string;
  site: string;
  renews_on: string | null;
  card: string | null;
}
const CLOSED: RenewalPageFacts = {
  state: "closed",
  plan_name: "",
  plan_label: "",
  site: "",
  renews_on: null,
  card: null,
};

async function publicPlan(tokenIn: unknown): Promise<{ admin: Client; plan: Row } | null> {
  const token = cleanRenewalToken(tokenIn);
  if (!token) return null;
  const [server, { getRequest }] = await Promise.all([
    import("@/lib/public-forms.server"),
    import("@tanstack/react-start/server"),
  ]);
  const admin = await server.publicAdmin();
  if (!admin) throw new Error(PUBLIC_NOT_READY);
  const { data: plan, error } = await looseFrom(admin)
    .from("roof_care_plans")
    .select(PLAN_COLS)
    .eq("renewal_token", token)
    .maybeSingle();
  if (error) {
    console.error("Renewal page: the plan could not be read —", error.message);
    throw new Error(PUBLIC_TRY_AGAIN);
  }
  if (!plan) return null;
  // Counted like a payment link's page: only a real plan's page uses the shared count.
  const { data: ok, error: lErr } = await (
    admin as unknown as {
      rpc: (f: string, a: Row) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
    }
  ).rpc("public_form_take", { p_kind: "pay", p_key: server.connectionKey(getRequest().headers) });
  if (lErr) {
    console.error("Renewal page: the limit could not be read —", lErr.message);
    throw new Error(PUBLIC_TRY_AGAIN);
  }
  if (ok !== true) throw new Error(PUBLIC_TOO_MANY);
  return { admin, plan };
}

function factsOf(plan: Row, site: string): RenewalPageFacts {
  const key = asPlanKey(plan["plan"]);
  if (!key || plan["status"] === "ended") return CLOSED;
  return {
    state: plan["auto_renew"] === true ? "on" : "off",
    plan_name: PLAN_NAMES[key],
    plan_label: plan["plan_number"] != null ? planNumberLabel(Number(plan["plan_number"])) : "",
    site,
    renews_on: plan["renews_on"] ? String(plan["renews_on"]) : null,
    card:
      autoRenewLine({
        auto_renew: plan["auto_renew"] === true,
        card_brand: (plan["card_brand"] as string | null) ?? null,
        card_last4: (plan["card_last4"] as string | null) ?? null,
      })?.replace(/^Automatic renewal: on, /, "") ?? null,
  };
}

async function siteName(admin: Client, siteId: unknown): Promise<string> {
  const { data } = await admin
    .from("crm_sites")
    .select("name")
    .eq("id", String(siteId))
    .maybeSingle();
  return (data?.name ?? "").trim();
}

export const publicRenewalPage = createServerFn({ method: "POST" })
  .validator((d: unknown) => d)
  .handler(async ({ data }): Promise<RenewalPageFacts> => {
    const read = await publicPlan((data as { token?: unknown } | null)?.token);
    if (!read) return CLOSED;
    return factsOf(read.plan, await siteName(read.admin, read.plan["site_id"]));
  });

/** The customer's Turn off, online. */
export const publicRenewalOff = createServerFn({ method: "POST" })
  .validator((d: unknown) => d)
  .handler(async ({ data }): Promise<{ facts: RenewalPageFacts; message: string }> => {
    const read = await publicPlan((data as { token?: unknown } | null)?.token);
    if (!read || read.plan["status"] === "ended") throw new Error(RENEWAL_PAGE_CLOSED);
    const { stopAutoRenew } = await import("@/lib/roof-care-auto-renew.server");
    const id = String(read.plan["id"]);
    const was = await stopAutoRenew(read.admin, id, "The customer, online");
    if (was) await emailOff(read.admin, read.plan);
    const site = await siteName(read.admin, read.plan["site_id"]);
    return {
      facts: factsOf({ ...read.plan, auto_renew: false }, site),
      message: was ? AUTO_RENEW_OFF_DONE : AUTO_RENEW_ALREADY_OFF,
    };
  });
