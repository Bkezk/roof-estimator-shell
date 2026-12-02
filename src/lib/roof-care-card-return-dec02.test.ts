/**
 * Back on the ticket from the card payment page (owner, Dec 2, 2026: "6. go"; what he was told
 * and approved: "No new buttons. Today his phone lands on My tickets with nothing said. With the
 * fix it comes back to the ticket he was on, with one line at the top. In green: 'Payment
 * received. The plan has started.' In amber if the customer backed out: 'The card payment was
 * not finished. Nothing was charged.'").
 *
 * Until that day a plan's card page came back to the property's page, paid or not. A
 * technician-only login may not open that page, so the gate sent them home to My tickets with
 * nothing said.
 *
 * Four parts: the rule and its words (roof-care-card-return.ts), the address the server builds,
 * the server's answer about the plan, and a reading of the ticket's route and the line. None of
 * it passes on the code before: the rule file, the marker and the server's answer did not
 * exist, and both addresses were the property's.
 *
 * Every name and number below is made up.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const pages: { success_url: string; cancel_url: string }[] = [];
const bank = { pending: null as null | { ref: string; amount: number | null; at: string } };
vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (sb: unknown) => sb,
  appUrl: () => "https://portal.example.com",
  hasServiceRole: () => true,
  notify: async () => 0,
}));
vi.mock("@/lib/roof-care-checkout.server", () => ({
  stripeConfigured: () => true,
  planOwedCents: async () => 234500,
  openPlanCardPage: async (_admin: unknown, ask: { success_url: string; cancel_url: string }) => {
    pages.push(ask);
    return { id: "cs_test_1", url: "https://card.example.com/pay/cs_test_1" };
  },
  planCardState: async () => ({ sessions: [], bank_pending: bank.pending, paid_by_bank: false }),
}));

import { pageForPath } from "@/lib/access";
import {
  CARD_BACK_LINE,
  CARD_BANK_LINE,
  CARD_CONFIRMING_LINE,
  CARD_NOT_CONFIRMED_LINE,
  CARD_PAID_LINE,
  CARD_QUICK_LOOKS_MS,
  CARD_RETURN_NOT_YOURS,
  CARD_RETURN_WORDS,
  CARD_SLOW_LOOK_MS,
  CARD_SLOW_LOOKS,
  cardPlanState,
  cardReturnLooks,
  cardReturnNextLook,
  cardReturnPath,
  cardReturnTone,
  cardReturnUnread,
  cardReturnView,
  readCardReturn,
  withoutCardReturn,
} from "@/lib/roof-care-card-return";
import {
  planCardBack,
  planCardReturn,
  startPlanCheckout,
} from "@/lib/roof-care-checkout.functions";
import { PAID_LOOKS_MS } from "@/lib/roof-care-pay-link";
import { parseServiceSearch } from "@/lib/service-search";
import { fakeSupabase } from "@/test/fake-supabase";

const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(p, "utf8"));

const PLAN = "3d6a3c1e-1111-4222-8333-444455552626";
const OTHER_PLAN = "3d6a3c1e-1111-4222-8333-444455552627";
const SITE = "2b6a3c1e-1111-4222-8333-444455552626";
const ELSEWHERE = "2b6a3c1e-1111-4222-8333-44445555ffff";
const JOB = "5e6a3c1e-1111-4222-8333-444455552626";
const JOB_ELSEWHERE = "5e6a3c1e-1111-4222-8333-444455552629";
const BASE = "https://portal.example.com";

// ── The marker and the address ──────────────────────────────────────────────────────────────

describe("the marker in the ticket's address", () => {
  it("the workflow's address, paid and left", () => {
    expect(cardReturnPath({ job_id: JOB, plan_id: PLAN, card: "paid", workflow: true })).toBe(
      `/service?id=${JOB}&closeout=1&card=paid&plan=${PLAN}`,
    );
    expect(cardReturnPath({ job_id: JOB, plan_id: PLAN, card: "back", workflow: true })).toBe(
      `/service?id=${JOB}&closeout=1&card=back&plan=${PLAN}`,
    );
  });
  it("the ticket page's address, for the office", () => {
    expect(cardReturnPath({ job_id: JOB, plan_id: PLAN, card: "paid", workflow: false })).toBe(
      `/service?id=${JOB}&card=paid&plan=${PLAN}`,
    );
  });
  it("is read strictly: both parts, or nothing", () => {
    expect(readCardReturn("paid", PLAN)).toEqual({ card: "paid", plan: PLAN });
    expect(readCardReturn("back", PLAN)).toEqual({ card: "back", plan: PLAN });
    expect(readCardReturn("paid", undefined)).toBeNull();
    expect(readCardReturn("paid", "not-a-plan")).toBeNull();
    expect(readCardReturn("yes", PLAN)).toBeNull();
    expect(readCardReturn(1, PLAN)).toBeNull();
    expect(readCardReturn(undefined, undefined)).toBeNull();
  });
  it("the ticket's route reads it, and a ticket's address with no marker is as it was", () => {
    expect(parseServiceSearch({ id: JOB, closeout: "1", card: "paid", plan: PLAN })).toEqual({
      id: JOB,
      closeout: 1,
      card: "paid",
      plan: PLAN,
    });
    expect(parseServiceSearch({ id: JOB, card: "back", plan: PLAN })).toEqual({
      id: JOB,
      card: "back",
      plan: PLAN,
    });
    expect(parseServiceSearch({ id: JOB, closeout: 1 })).toEqual({ id: JOB, closeout: 1 });
    // Half a marker, or one made up, is nothing.
    expect(parseServiceSearch({ id: JOB, card: "paid" })).toEqual({ id: JOB });
    expect(parseServiceSearch({ id: JOB, card: "won", plan: PLAN })).toEqual({ id: JOB });
    // The list never carries one.
    expect(parseServiceSearch({ card: "paid", plan: PLAN })).toEqual({});
  });
  it("is taken out of the address, and everything else stays", () => {
    expect(withoutCardReturn({ id: JOB, closeout: 1, card: "paid", plan: PLAN })).toEqual({
      id: JOB,
      closeout: 1,
    });
    expect(withoutCardReturn({ id: JOB, from: "board", week: "2026-11-30" })).toEqual({
      id: JOB,
      from: "board",
      week: "2026-11-30",
    });
  });
  it("a ticket's address is one a technician-only login may open; the property's is not theirs", () => {
    expect(pageForPath("/service")).toBe("service");
    expect(pageForPath(`/properties/${SITE}`)).toBe("customers");
  });
});

// ── The line ────────────────────────────────────────────────────────────────────────────────

describe("the one line, and when each is said", () => {
  it("the two sentences the owner approved, word for word", () => {
    expect(CARD_PAID_LINE).toBe("Payment received. The plan has started.");
    expect(CARD_BACK_LINE).toBe("The card payment was not finished. Nothing was charged.");
  });
  it("Payment received is said only of a plan that has started", () => {
    expect(cardReturnView("paid", "started", false)).toBe("started");
    expect(cardReturnView("paid", "started", true)).toBe("started");
    for (const state of [null, "waiting", "bank", "over"] as const)
      for (const done of [false, true])
        expect(cardReturnView("paid", state, done), `${state} ${done}`).not.toBe("started");
  });
  it("back at the success address with the plan still waiting: being confirmed, then not confirmed yet", () => {
    expect(cardReturnView("paid", null, false)).toBe("confirming");
    expect(cardReturnView("paid", "waiting", false)).toBe("confirming");
    expect(cardReturnView("paid", "waiting", true)).toBe("unconfirmed");
    expect(CARD_CONFIRMING_LINE).toBe(
      "The payment is being confirmed. This line will say so in a moment.",
    );
    expect(CARD_NOT_CONFIRMED_LINE).toBe(
      "The payment is not confirmed yet. If the customer paid, give it a few minutes.",
    );
  });
  it("the customer backed out: said once the plan is known to be waiting still", () => {
    expect(cardReturnView("back", null, false)).toBeNull();
    expect(cardReturnView("back", "waiting", false)).toBe("back");
    expect(cardReturnView("back", "over", false)).toBe("back");
  });
  it("they came back by the cancel address, and the plan has started all the same: green", () => {
    expect(cardReturnView("back", "started", false)).toBe("started");
  });
  it("a bank payment on its way is said as that, whichever way they came back", () => {
    expect(cardReturnView("paid", "bank", false)).toBe("bank");
    expect(cardReturnView("back", "bank", false)).toBe("bank");
    expect(CARD_BANK_LINE).toBe(
      "A payment from the customer's bank account is on its way. It takes a few business days, and there is nothing more to do.",
    );
  });
  it("a plan that is over was not paid by this page: not confirmed", () => {
    expect(cardReturnView("paid", "over", false)).toBe("unconfirmed");
  });
  it("green for a plan that has started, amber for the rest, plain while it is confirmed", () => {
    expect(cardReturnTone("started")).toBe("green");
    expect(cardReturnTone("confirming")).toBe("plain");
    for (const v of ["unconfirmed", "bank", "back"] as const)
      expect(cardReturnTone(v)).toBe("amber");
  });
  it("each view has its sentence, with no dash, no arrow and nobody sent to the office", () => {
    expect(CARD_RETURN_WORDS).toEqual({
      started: CARD_PAID_LINE,
      confirming: CARD_CONFIRMING_LINE,
      unconfirmed: CARD_NOT_CONFIRMED_LINE,
      bank: CARD_BANK_LINE,
      back: CARD_BACK_LINE,
    });
    for (const s of [...Object.values(CARD_RETURN_WORDS), cardReturnUnread("x")]) {
      expect(s).not.toMatch(/[—–→]|->/);
      expect(s.toLowerCase()).not.toContain("office");
      expect(s.toLowerCase()).not.toContain("call us");
    }
  });
  it("a plan that could not be read is said, with what to do", () => {
    expect(cardReturnUnread(CARD_RETURN_NOT_YOURS)).toBe(
      "The card payment could not be checked: that ticket's plan was not found. Open Care Plan on this ticket to see where the plan stands.",
    );
  });
});

describe("the plan's state, from its row", () => {
  it("in force is started; waiting is waiting, or a bank payment on its way; anything else is over", () => {
    expect(cardPlanState("active", false)).toBe("started");
    expect(cardPlanState("active", true)).toBe("started");
    expect(cardPlanState("awaiting_payment", false)).toBe("waiting");
    expect(cardPlanState("awaiting_payment", true)).toBe("bank");
    expect(cardPlanState("ended", false)).toBe("over");
    expect(cardPlanState(null, false)).toBe("over");
  });
});

describe("when the plan is asked about again", () => {
  it("only back at the success address, while the plan may still start", () => {
    expect(cardReturnLooks("paid", null)).toBe(true);
    expect(cardReturnLooks("paid", "waiting")).toBe(true);
    for (const s of ["started", "bank", "over"] as const)
      expect(cardReturnLooks("paid", s)).toBe(false);
    for (const s of [null, "waiting", "started", "bank", "over"] as const)
      expect(cardReturnLooks("back", s)).toBe(false);
  });
  it("soon at first, as the customer's own payment page does", () => {
    expect([...CARD_QUICK_LOOKS_MS]).toEqual([...PAID_LOOKS_MS]);
    expect(cardReturnNextLook(0)).toEqual({ wait: 1500, looksDone: false });
    expect(cardReturnNextLook(CARD_QUICK_LOOKS_MS.length - 1)).toEqual({
      wait: 4000,
      looksDone: false,
    });
  });
  it("then every ten seconds for five minutes, saying it is not confirmed yet, and then no more", () => {
    const first = CARD_QUICK_LOOKS_MS.length;
    expect(cardReturnNextLook(first)).toEqual({ wait: 10_000, looksDone: true });
    expect(CARD_SLOW_LOOK_MS * CARD_SLOW_LOOKS).toBe(5 * 60 * 1000);
    expect(cardReturnNextLook(first + CARD_SLOW_LOOKS - 1)).toEqual({
      wait: 10_000,
      looksDone: true,
    });
    expect(cardReturnNextLook(first + CARD_SLOW_LOOKS)).toEqual({ wait: null, looksDone: true });
  });
});

// ── The address the server builds ───────────────────────────────────────────────────────────

const world = (over: Record<string, unknown> = {}) =>
  fakeSupabase(
    {
      roof_care_plans: [
        {
          id: PLAN,
          plan: "care",
          plan_number: 1077,
          site_id: SITE,
          status: "awaiting_payment",
          price: 2345,
          renewal_credit: 0,
          customer_email: "pat@example.com",
          size_unchecked: true,
          ...over,
        },
        { id: OTHER_PLAN, plan: "watch", site_id: ELSEWHERE, status: "active" },
      ],
      crm_sites: [{ id: SITE, name: "Main plant" }],
      profiles: [
        { id: "office", role: "user", access: ["customers"], technician: false, email: "o@x.co" },
        { id: "tech", role: "user", access: ["service"], technician: true, email: "t@x.co" },
      ],
      service_jobs: [
        { id: JOB, site_id: SITE, stage: "scheduled", deleted_at: null },
        { id: JOB_ELSEWHERE, site_id: ELSEWHERE, stage: "open", deleted_at: null },
      ],
    },
    { rpcs: { roof_care_plan_seen: () => true } },
  );
const run = <T>(fn: unknown, db: unknown, data: unknown, userId: string) =>
  (fn as (a: unknown) => Promise<T>)({ data, context: { supabase: db, userId } });

beforeEach(() => {
  pages.length = 0;
  bank.pending = null;
});

describe("where the card page comes back to", () => {
  it("from a ticket: that ticket, marked paid and marked left", () => {
    expect(
      planCardBack(BASE, { plan_id: PLAN, site_id: SITE, job_id: JOB, workflow: true }),
    ).toEqual({
      success_url: `${BASE}/service?id=${JOB}&closeout=1&card=paid&plan=${PLAN}`,
      cancel_url: `${BASE}/service?id=${JOB}&closeout=1&card=back&plan=${PLAN}`,
    });
  });
  it("from anywhere else: the property's page for both, as before", () => {
    expect(
      planCardBack(`${BASE}/`, { plan_id: PLAN, site_id: SITE, job_id: null, workflow: false }),
    ).toEqual({
      success_url: `${BASE}/properties/${SITE}`,
      cancel_url: `${BASE}/properties/${SITE}`,
    });
  });
  it("a technician on a ticket of theirs comes back to the workflow of that ticket", async () => {
    const env = world();
    await run(startPlanCheckout, env.db, { plan_id: PLAN, job_id: JOB }, "tech");
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({
      success_url: `${BASE}/service?id=${JOB}&closeout=1&card=paid&plan=${PLAN}`,
      cancel_url: `${BASE}/service?id=${JOB}&closeout=1&card=back&plan=${PLAN}`,
    });
    // Never the property's page, which they may not open.
    expect(pages[0]!.success_url).not.toContain("/properties/");
    expect(pages[0]!.cancel_url).not.toContain("/properties/");
  });
  it("the office from the ticket page comes back to the ticket page; from the workflow, to the workflow", async () => {
    const env = world();
    await run(startPlanCheckout, env.db, { plan_id: PLAN, job_id: JOB }, "office");
    expect(pages[0]).toMatchObject({
      success_url: `${BASE}/service?id=${JOB}&card=paid&plan=${PLAN}`,
      cancel_url: `${BASE}/service?id=${JOB}&card=back&plan=${PLAN}`,
    });
    await run(startPlanCheckout, env.db, { plan_id: PLAN, job_id: JOB, workflow: true }, "office");
    expect(pages[1]!.success_url).toBe(
      `${BASE}/service?id=${JOB}&closeout=1&card=paid&plan=${PLAN}`,
    );
  });
  it("opened from the property, with no ticket: the property's page, as before", async () => {
    const env = world({ size_unchecked: false });
    await run(startPlanCheckout, env.db, { plan_id: PLAN }, "office");
    expect(pages[0]).toMatchObject({
      success_url: `${BASE}/properties/${SITE}`,
      cancel_url: `${BASE}/properties/${SITE}`,
    });
  });
  it("a ticket the server did not accept is never in the address", async () => {
    const env = world({ size_unchecked: false });
    // A ticket at another property: for the office the card page still opens, from the plan.
    await run(startPlanCheckout, env.db, { plan_id: PLAN, job_id: JOB_ELSEWHERE }, "office");
    expect(pages[0]).toMatchObject({
      success_url: `${BASE}/properties/${SITE}`,
      cancel_url: `${BASE}/properties/${SITE}`,
    });
    expect(JSON.stringify(pages[0])).not.toContain(JOB_ELSEWHERE);
  });
  it("only ids the server checked go into it: the browser sends no address", () => {
    const fn = read("src/lib/roof-care-checkout.functions.ts");
    expect(fn).toContain("job_id: onSite && data.job_id ? data.job_id : null,");
    expect(fn).toContain("workflow: z.boolean().optional(),");
    expect(fn).not.toContain("return_to");
    expect(fn).not.toContain("z.string().url()");
  });
});

// ── Where the plan stands ───────────────────────────────────────────────────────────────────

describe("the server says where the plan stands, so the line is true", () => {
  const ask = (env: ReturnType<typeof world>, data: unknown, who = "tech") =>
    run<{ state: string }>(planCardReturn, env.db, data, who);
  it("still waiting: the payment company has not told the site yet", async () => {
    expect(await ask(world(), { job_id: JOB, plan_id: PLAN })).toEqual({ state: "waiting" });
  });
  it("started, once the plan is in force", async () => {
    expect(await ask(world({ status: "active" }), { job_id: JOB, plan_id: PLAN })).toEqual({
      state: "started",
    });
  });
  it("a bank payment on its way", async () => {
    bank.pending = {
      ref: "pi_1",
      amount: 2345,
      at: new Date(Date.now() - 3_600_000).toISOString(),
    };
    expect(await ask(world(), { job_id: JOB, plan_id: PLAN })).toEqual({ state: "bank" });
  });
  it("a plan that ended", async () => {
    expect(await ask(world({ status: "ended" }), { job_id: JOB, plan_id: PLAN })).toEqual({
      state: "over",
    });
  });
  it("a plan that is not at the ticket's property is refused: nothing of it is said", async () => {
    await expect(ask(world(), { job_id: JOB, plan_id: OTHER_PLAN })).rejects.toThrow(
      CARD_RETURN_NOT_YOURS,
    );
    await expect(ask(world(), { job_id: JOB_ELSEWHERE, plan_id: PLAN })).rejects.toThrow(
      CARD_RETURN_NOT_YOURS,
    );
  });
  it("a ticket the person cannot read is refused", async () => {
    await expect(
      ask(world(), { job_id: "5e6a3c1e-1111-4222-8333-4444555500aa", plan_id: PLAN }),
    ).rejects.toThrow(CARD_RETURN_NOT_YOURS);
  });
  it("the ticket is read with the person's own sign-in, the plan with the server's key", () => {
    const fn = read("src/lib/roof-care-checkout.functions.ts");
    const part = fn.slice(fn.indexOf("export const planCardReturn"));
    expect(part).toContain(
      'await context.supabase .from("service_jobs") .select("id, site_id") .eq("id", data.job_id) .maybeSingle();',
    );
    expect(part).toContain("const admin = await serverClient(context.supabase);");
    expect(part).toContain(
      "if (!plan || plan.site_id !== job.site_id) throw new Error(CARD_RETURN_NOT_YOURS);",
    );
  });
});

// ── The ticket's route, the line and the plan card ──────────────────────────────────────────

describe("the ticket says the line once", () => {
  const route = read("src/routes/service.tsx");
  const line = read("src/components/roof-care/card-return-line.tsx");
  const card = read("src/components/roof-care/plan-card.tsx");
  it("above the ticket and above the workflow, whichever this person opens", () => {
    expect(route).toContain(
      "{search.id && ( <CardReturnLine key={search.id} jobId={search.id} card={search.card} plan={search.plan} narrow={search.closeout === 1 || isFieldOnly(profile)}",
    );
    expect(route.indexOf("<CardReturnLine")).toBeLessThan(route.indexOf("<ServicePage"));
  });
  it("the marker is taken out of the address, in place, so a reload says nothing", () => {
    expect(route).toContain(
      "onRead={() => void navigate({ search: (prev) => withoutCardReturn(prev), replace: true })}",
    );
    expect(line).toContain("setBack({ card, plan });");
    expect(line).toContain("onRead();");
  });
  it("nothing is said of a payment before the server has answered", () => {
    expect(line).toContain("readFn({ data: { job_id: jobId, plan_id: back.plan } })");
    expect(line).toContain("const view = cardReturnView(back.card, state, looksDone);");
    expect(line).toContain("{CARD_RETURN_WORDS[view]}");
    // The line's words come from the rule alone.
    expect(line).not.toContain("Payment received");
  });
  it("it asks again by the rule's own times, and a failed read is said", () => {
    expect(line).toContain("const next = cardReturnNextLook(n);");
    expect(line).toContain("if (!cardReturnLooks(back.card, r.state)) return;");
    expect(line).toContain("{cardReturnUnread(problem)}");
  });
  it("it has no button", () => {
    expect(line).not.toContain("<Button");
    expect(line).not.toContain("<button");
    expect(line).not.toContain("onClick");
  });
  it("it can be found: data-card-return says which line it is", () => {
    expect(line).toContain("data-card-return={view}");
    expect(line).toContain('data-card-return="unread"');
  });
  it("the plan card says when the card page was opened from the workflow", () => {
    expect(card).toContain("<InWorkflow.Provider value={big}>");
    expect(card).toContain(
      "data: { ...a.data, ...(a.data.job_id && inWorkflow ? { workflow: true } : {}) },",
    );
    // Both places that open the card page ask through it.
    expect(card.split("const checkoutFn = usePlanCheckout();")).toHaveLength(3);
    expect(card).not.toContain("const checkoutFn = useServerFn(startPlanCheckout);");
  });
});
