/**
 * The card payment page of a Roof Care plan year — the server functions
 * (roof-care-checkout.ts, roof-care-checkout.server.ts).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import { isFieldOnly } from "@/lib/access";
import type { Client } from "@/lib/notify.server";
import {
  CARD_RETURN_NOT_YOURS,
  cardPlanState,
  cardReturnPath,
  type CardPlanState,
  type CardReturn,
} from "@/lib/roof-care-card-return";
import {
  BANK_PENDING_OFFICE,
  bankPendingNow,
  CHECKOUT_FROM_TICKET,
  CHECKOUT_NO_SITE_ADDRESS,
  CHECKOUT_NOT_SET_UP,
  CHECKOUT_NOT_WAITING,
  CHECKOUT_NOTHING_OWED,
} from "@/lib/roof-care-checkout";
import { PAY_HELD_SIZE } from "@/lib/roof-care-pay-link";
import { readsPlanTables } from "@/lib/roof-care-plan";

/** Is paying by card online set up on this server? */
export const roofCareCheckoutReady = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<boolean> => {
    const { stripeConfigured } = await import("@/lib/roof-care-checkout.server");
    const { appUrl } = await import("@/lib/notify.server");
    return stripeConfigured() && !!appUrl();
  });

/**
 * Is this a ticket the signed-in person can open, not deleted and not closed, at this property?
 * Asked with their own sign-in, so a technician passes only with a ticket of their own (Nov 26,
 * the audit's number 18). Until then the browser said "on a ticket" and nothing checked it.
 */
export async function liveTicketAt(sb: Client, jobId: string, siteId: string): Promise<boolean> {
  const { data, error } = await sb
    .from("service_jobs")
    .select("id, site_id, stage, deleted_at")
    .eq("id", jobId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return !!data && data.site_id === siteId && data.stage !== "closed";
}

/**
 * Make the plan's card payment page and hand back its address. `url` null with why when it
 * cannot be made: online payment not set up, nothing owed, the plan not waiting.
 */
export const startPlanCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        plan_id: z.string().uuid(),
        // Opened on a ticket: the technician is on the roof and can measure it (owner, Nov 24),
        // so the card page opens though the roof size is not confirmed yet. Nov 26: the ticket
        // itself is named and checked here. The browser's own word for it is no longer taken.
        job_id: z.string().uuid().optional(),
        // Dec 2, 2026: the card page was opened from the workflow's own Care Plan button, so
        // the person comes back to the workflow and not to the ticket page. A yes or no that
        // only picks between the two addresses of the ticket the server checked.
        workflow: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ url: string | null; reason: string | null }> => {
    const { stripeConfigured, openPlanCardPage, planOwedCents, planCardState } =
      await import("@/lib/roof-care-checkout.server");
    const { appUrl, serverClient } = await import("@/lib/notify.server");
    const { readProfile } = await import("@/lib/profile-cache.server");
    if (!stripeConfigured()) return { url: null, reason: CHECKOUT_NOT_SET_UP };
    const base = appUrl();
    if (!base) return { url: null, reason: CHECKOUT_NO_SITE_ADDRESS };
    // The signed-in person has to be able to see the plan. A technician no longer reads the
    // plans table (Nov 20, it holds money), so the database is asked whether they see this
    // plan, and the plan is then read with the server's own key. Before, a technician's card
    // sign-up found no plan here.
    const { data: seen, error: sErr } = await context.supabase.rpc("roof_care_plan_seen", {
      p_plan: data.plan_id,
    });
    if (sErr) throw new Error(sErr.message);
    if (seen !== true) throw new Error("That plan was not found");
    const admin = await serverClient(context.supabase);
    const { data: plan, error } = await admin
      .from("roof_care_plans")
      .select(
        "id, plan, plan_number, site_id, status, price, renewal_credit, customer_email, size_unchecked",
      )
      .eq("id", data.plan_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!plan) throw new Error("That plan was not found");
    // Nov 26 (the audit's number 18): the office opens the card page from the plan. A
    // technician opens it only from a ticket of theirs at the plan's property.
    const [me, onSite] = await Promise.all([
      readProfile(context.supabase, context.userId),
      data.job_id ? liveTicketAt(context.supabase, data.job_id, plan.site_id) : false,
    ]);
    if (!readsPlanTables(me) && !onSite) throw new Error(CHECKOUT_FROM_TICKET);
    if (plan.status !== "awaiting_payment") return { url: null, reason: CHECKOUT_NOT_WAITING };
    // No payment is taken until the roof size is confirmed (owner, Nov 24), except on a ticket.
    if (plan.size_unchecked === true && !onSite) return { url: null, reason: PAY_HELD_SIZE };
    // Nov 26: a payment from the customer's bank account is on its way. No second one is asked.
    const state = await planCardState(admin, plan.id);
    if (bankPendingNow(state.bank_pending?.at)) return { url: null, reason: BANK_PENDING_OFFICE };
    // The invoice decides the amount when it is final (planOwedCents, shared with the
    // customer's own payment link since Nov 23).
    const [cents, { data: site }] = await Promise.all([
      planOwedCents(admin, plan),
      admin.from("crm_sites").select("name").eq("id", plan.site_id).maybeSingle(),
    ]);
    if (cents == null) return { url: null, reason: CHECKOUT_NOTHING_OWED };
    // Where the card page comes back to. Dec 2, 2026 (owner: "6. go"): opened from a ticket, it
    // comes back to that ticket, with a marker that says whether it was paid or left
    // (roof-care-card-return.ts). It used to come back to the property's page either way, which
    // a technician-only login may not open, so the technician was quietly sent to My tickets.
    // `onSite` is the ticket this server checked with the person's own sign-in, and the plan is
    // the one read above: nothing of the address is text the browser sent. Opened from
    // anywhere else, both come back to the property as before.
    const back = planCardBack(base, {
      plan_id: plan.id,
      site_id: plan.site_id,
      job_id: onSite && data.job_id ? data.job_id : null,
      workflow: data.workflow === true || isFieldOnly(me),
    });
    // Nov 26: made through the one door that keeps the page on its plan, so it can be closed.
    const made = await openPlanCardPage(admin, {
      plan_id: plan.id,
      plan: plan.plan,
      plan_number: plan.plan_number,
      site_name: site?.name ?? "",
      cents,
      email: plan.customer_email ?? null,
      success_url: back.success_url,
      cancel_url: back.cancel_url,
    });
    return { url: made.url, reason: null };
  });

/**
 * The two addresses a plan's card page comes back to (Dec 2, 2026). With a ticket: that ticket,
 * marked paid or left. With none: the property's page for both, as it always was.
 */
export function planCardBack(
  base: string,
  a: { plan_id: string; site_id: string; job_id: string | null; workflow: boolean },
): { success_url: string; cancel_url: string } {
  const root = base.replace(/\/+$/, "");
  if (!a.job_id) {
    const property = `${root}/properties/${a.site_id}`;
    return { success_url: property, cancel_url: property };
  }
  const to = (card: CardReturn) =>
    `${root}${cardReturnPath({ job_id: a.job_id!, plan_id: a.plan_id, card, workflow: a.workflow })}`;
  return { success_url: to("paid"), cancel_url: to("back") };
}

/**
 * Back on the ticket from the card page (Dec 2, 2026; owner: "6. go"): where the plan stands,
 * so the ticket's one line is true. "Payment received" is said only of a plan that has started.
 *
 * The ticket is read with the person's own sign-in (a technician reads only their own), and the
 * plan has to be at that ticket's property. Then the plan is read with the server's key, as the
 * card page's own door does: a technician does not read the plans table.
 */
export const planCardReturn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ job_id: z.string().uuid(), plan_id: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }): Promise<{ state: CardPlanState }> => {
    const { planCardState } = await import("@/lib/roof-care-checkout.server");
    const { serverClient } = await import("@/lib/notify.server");
    const { data: job, error: jErr } = await context.supabase
      .from("service_jobs")
      .select("id, site_id")
      .eq("id", data.job_id)
      .maybeSingle();
    if (jErr) throw new Error(jErr.message);
    if (!job?.site_id) throw new Error(CARD_RETURN_NOT_YOURS);
    const admin = await serverClient(context.supabase);
    const { data: plan, error } = await admin
      .from("roof_care_plans")
      .select("id, site_id, status")
      .eq("id", data.plan_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!plan || plan.site_id !== job.site_id) throw new Error(CARD_RETURN_NOT_YOURS);
    let bank = false;
    if (plan.status === "awaiting_payment") {
      try {
        bank = bankPendingNow((await planCardState(admin, plan.id)).bank_pending?.at);
      } catch (e) {
        // Said as waiting: the line then says "not confirmed yet", which is true either way.
        console.error("Card return: the bank payment could not be read —", e);
      }
    }
    return { state: cardPlanState(plan.status, bank) };
  });
