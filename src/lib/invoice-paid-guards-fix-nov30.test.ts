/**
 * Two guards on Mark paid (the audit of Nov 30, 2026, findings 4 and 5; owner: "go on").
 *
 * 4. A card payment and a check recorded on the same invoice. The office had a plan's invoice
 *    open as Final. The customer paid on the card page: the invoice was marked paid by Card and
 *    the plan started. The office then pressed Mark paid with a check on the screen that still
 *    said Final, and the server took it, because Mark paid and Edit payment are one call: the
 *    invoice now said Check and nobody was told. The screen now sends what it showed, and a
 *    payment is not written over an invoice that no longer matches it. Every invoice, not only
 *    a plan's.
 *
 * 5. Mark paid said nothing while a bank payment was on its way. A check marked paid in that
 *    time starts the plan, and the bank payment has to be sent back when it clears. Now the
 *    server answers with a question, and takes the payment once the person says yes.
 *
 * None of these pass on the code before: the server read neither what the screen showed nor
 * the bank payment, and the page sent and showed neither. The numbers are made up.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
const closed: string[] = [];
vi.mock("@/lib/notify.server", () => ({
  notify: async () => 0,
  serverClient: async (sb: unknown) => sb,
  hasServiceRole: () => true,
  appUrl: () => "",
  emailConfigured: () => false,
  sendEmail: async () => ({ ok: false, error: "none here" }),
}));
vi.mock("@/lib/roof-care-checkout.server", () => ({
  expirePlanCardPages: async (_a: unknown, planId: string) => {
    closed.push(planId);
  },
}));

import {
  bankPendingAsk,
  bankPendingAskIn,
  bankPendingLine,
  INVOICE_CHANGED_RELOAD,
  isBankPendingAsk,
  isStaleInvoiceRefusal,
  staleInvoiceProblem,
} from "@/lib/invoice-payment";
import { markInvoicePaid } from "@/lib/invoices.functions";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const PLAN = "7b1e9f0e-6f0c-4a3e-9d5f-2f6c1b9a4e11";
const INV = "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d";
const NOW = new Date("2026-11-30T15:00:00Z");

const world = (invoice: Row = {}, plan: Row | null = null) =>
  fakeSupabase({
    profiles: [
      { id: "u1", role: "admin", access: [], technician: false, full_name: "Ann", email: "a@x" },
    ],
    roof_care_plans: plan
      ? [{ id: PLAN, status: "awaiting_payment", plan_number: 1042, refund_due: null, ...plan }]
      : [],
    roof_care_visits: [],
    service_jobs: [],
    invoices: [
      {
        id: INV,
        roof_care_plan_id: plan ? PLAN : null,
        service_job_id: null,
        bid_id: null,
        number: "9001",
        status: "final",
        total: 840,
        paid_amount: 0,
        paid_on: null,
        paid_method: null,
        paid_ref: null,
        ...invoice,
      },
    ],
    invoice_lines: [],
  });
type Env = ReturnType<typeof world>;
const pay = (env: Env, over: Row = {}) =>
  (markInvoicePaid as unknown as (a: unknown) => Promise<{ invoice: Row }>)({
    data: { id: INV, paid_on: "2026-11-30", amount: 840, method: "Check", ref: "5512", ...over },
    context: { supabase: env.db, userId: "u1" },
  });
const invoiceRow = (env: Env) => env.tables["invoices"]![0]!;
/** What the screen sends: the invoice as it showed it. */
const SHOWED_FINAL = { shown_status: "final", shown_paid_amount: 0 };

beforeEach(() => {
  closed.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(resolve(process.cwd(), p), "utf8"));

// ── 4 ───────────────────────────────────────────────────────────────────────────────────────

describe("4. the rule: what the screen showed against what is on file", () => {
  const paidByCard = {
    status: "paid",
    paid_amount: 840,
    paid_on: "2026-11-30",
    paid_method: "Card",
  };
  it("a screen that is up to date is never refused", () => {
    expect(
      staleInvoiceProblem({ status: "final", paid_amount: 0 }, { status: "final", paid_amount: 0 }),
    ).toBeNull();
    expect(staleInvoiceProblem({ status: "paid", paid_amount: 840 }, paidByCard)).toBeNull();
    // Stored as text, or to a cent's rounding: the same money.
    expect(
      staleInvoiceProblem(
        { status: "final", paid_amount: 300 },
        { status: "final", paid_amount: "300.00" },
      ),
    ).toBeNull();
    expect(
      staleInvoiceProblem(
        { status: "final", paid_amount: 0 },
        { status: "final", paid_amount: null },
      ),
    ).toBeNull();
  });
  it("paid while the page was open: the sentence names the method and the day", () => {
    expect(staleInvoiceProblem({ status: "final", paid_amount: 0 }, paidByCard)).toBe(
      "This invoice was paid by card on Nov 30 while this page was open. Reload the page to see it.",
    );
    expect(
      staleInvoiceProblem(
        { status: "final", paid_amount: 0 },
        { ...paidByCard, paid_method: "Bank payment", paid_on: "2026-11-28" },
      ),
    ).toBe(
      "This invoice was paid by bank payment on Nov 28 while this page was open. Reload the page to see it.",
    );
    expect(
      staleInvoiceProblem(
        { status: "final", paid_amount: 0 },
        { ...paidByCard, paid_method: "ACH" },
      ),
    ).toContain("was paid by ACH on Nov 30 while");
    // No method on record, or one that says nothing: the sentence still reads.
    expect(
      staleInvoiceProblem(
        { status: "final", paid_amount: 0 },
        { status: "paid", paid_amount: 840, paid_on: null, paid_method: "Other" },
      ),
    ).toBe("This invoice was paid while this page was open. Reload the page to see it.");
  });
  it("a part payment recorded by somebody else is named with its amount", () => {
    expect(
      staleInvoiceProblem(
        { status: "final", paid_amount: 0 },
        { status: "final", paid_amount: 300, paid_on: "2026-11-29", paid_method: "Check" },
      ),
    ).toBe(
      "A payment of $300.00 by check on Nov 29 was recorded on this invoice while this page was open. Reload the page to see it.",
    );
  });
  it("any other change says it changed", () => {
    // A payment taken off since, or the invoice voided.
    expect(
      staleInvoiceProblem(
        { status: "paid", paid_amount: 840 },
        { status: "final", paid_amount: 0 },
      ),
    ).toBe(INVOICE_CHANGED_RELOAD);
    expect(
      staleInvoiceProblem({ status: "final", paid_amount: 0 }, { status: "void", paid_amount: 0 }),
    ).toBe(INVOICE_CHANGED_RELOAD);
    expect(INVOICE_CHANGED_RELOAD).toBe(
      "This invoice changed while this page was open. Reload the page to see it.",
    );
  });
  it("a screen from before sends nothing, and is taken as before", () => {
    expect(staleInvoiceProblem(null, paidByCard)).toBeNull();
    expect(staleInvoiceProblem(undefined, paidByCard)).toBeNull();
    expect(staleInvoiceProblem({}, paidByCard)).toBeNull();
  });
  it("the page tells these refusals from any other", () => {
    expect(isStaleInvoiceRefusal(INVOICE_CHANGED_RELOAD)).toBe(true);
    expect(isStaleInvoiceRefusal(staleInvoiceProblem({ status: "final" }, paidByCard))).toBe(true);
    expect(isStaleInvoiceRefusal("Finalize the invoice first")).toBe(false);
    expect(isStaleInvoiceRefusal(null)).toBe(false);
  });
});

describe("4. the server: a check is not written over a card payment", () => {
  const cardPaid = {
    status: "paid",
    paid_amount: 840,
    paid_on: "2026-11-30",
    paid_method: "Card",
    paid_ref: "pi_made_up",
  };
  it("the steps of the fault: Final on the screen, paid by card on file, Mark paid with a check", async () => {
    const env = world(cardPaid, { status: "active" });
    await expect(pay(env, SHOWED_FINAL)).rejects.toThrow(
      "This invoice was paid by card on Nov 30 while this page was open. Reload the page to see it.",
    );
    // The card payment's record is as it was: nothing was written.
    expect(env.writes).toEqual([]);
    expect(invoiceRow(env)["paid_method"]).toBe("Card");
    expect(invoiceRow(env)["paid_ref"]).toBe("pi_made_up");
  });
  it("it is every invoice's rule: a ticket's invoice paid by a colleague is refused the same", async () => {
    const env = world({ ...cardPaid, paid_method: "Check", paid_ref: "1001" });
    await expect(pay(env, SHOWED_FINAL)).rejects.toThrow(
      "This invoice was paid by check on Nov 30 while this page was open.",
    );
    expect(env.writes).toEqual([]);
  });
  it("a part payment the screen did not show stops a second one from replacing it", async () => {
    const env = world({ paid_amount: 300, paid_on: "2026-11-29", paid_method: "Check" });
    await expect(pay(env, SHOWED_FINAL)).rejects.toThrow(
      "A payment of $300.00 by check on Nov 29 was recorded on this invoice while this page was open.",
    );
    expect(env.writes).toEqual([]);
  });
  it("a screen that is up to date marks it paid, as before", async () => {
    const env = world();
    const r = await pay(env, SHOWED_FINAL);
    expect(r.invoice["status"]).toBe("paid");
    expect(invoiceRow(env)["paid_method"]).toBe("Check");
  });
  it("Edit payment from an up-to-date screen still corrects a reference", async () => {
    const env = world({ ...cardPaid, paid_method: "Check", paid_ref: "1001" });
    await pay(env, { shown_status: "paid", shown_paid_amount: 840, ref: "1002" });
    expect(invoiceRow(env)["paid_ref"]).toBe("1002");
  });
  it("the published older screen sends neither value, and still works", async () => {
    const env = world();
    const r = await pay(env);
    expect(r.invoice["status"]).toBe("paid");
  });
  it("paid between the server's read and its write: still not written over, and said", async () => {
    // The plan is read after the invoice and before the write. The card payment lands then.
    const env = world({}, { status: "awaiting_payment" });
    const db = env.db as unknown as { from: (t: string) => unknown };
    const from = db.from.bind(db);
    let landed = false;
    db.from = (t: string) => {
      if (t === "roof_care_plans" && !landed) {
        landed = true;
        Object.assign(invoiceRow(env), {
          status: "paid",
          paid_amount: 840,
          paid_on: "2026-11-30",
          paid_method: "Card",
          paid_ref: "pi_made_up",
        });
      }
      return from(t);
    };
    await expect(pay(env, SHOWED_FINAL)).rejects.toThrow(
      "This invoice was paid by card on Nov 30 while this page was open. Reload the page to see it.",
    );
    expect(invoiceRow(env)["paid_method"]).toBe("Card");
    expect(invoiceRow(env)["paid_ref"]).toBe("pi_made_up");
    // The older screen is protected in that moment too.
    const old = world({}, { status: "awaiting_payment" });
    const odb = old.db as unknown as { from: (t: string) => unknown };
    const ofrom = odb.from.bind(odb);
    let once = false;
    odb.from = (t: string) => {
      if (t === "roof_care_plans" && !once) {
        once = true;
        Object.assign(invoiceRow(old), {
          status: "paid",
          paid_amount: 840,
          paid_on: "2026-11-30",
          paid_method: "Card",
        });
      }
      return ofrom(t);
    };
    await expect(pay(old)).rejects.toThrow("This invoice was paid by card on Nov 30");
    expect(invoiceRow(old)["paid_method"]).toBe("Card");
  });
  it("the write is made only over the status that was just read", () => {
    const fns = read("src/lib/invoices.functions.ts");
    const from = fns.indexOf("export const markInvoicePaid = createServerFn");
    const body = fns.slice(from, fns.indexOf("export const voidInvoice", from));
    expect(body).toContain('.eq("id", data.id)');
    expect(body).toContain('.eq("status", cur.status)');
    expect(body).not.toContain('.in("status", ["final", "paid"])');
    // The check comes before anything is written.
    expect(body.indexOf("staleInvoiceProblem(shown, cur)")).toBeGreaterThan(-1);
    expect(body.indexOf("staleInvoiceProblem(shown, cur)")).toBeLessThan(body.indexOf(".update("));
  });
});

describe("4. the screen sends what it showed, and reads again when it was behind", () => {
  const page = read("src/components/service/invoice-editor.tsx");
  it("Mark paid and Edit payment are one window, and it is the only caller", () => {
    expect(page).toContain("shown_status: inv.status,");
    expect(page).toContain("shown_paid_amount: Number(inv.paid_amount ?? 0),");
    expect(page.split("paidFn(").length - 1).toBe(1);
    // No list action marks an invoice paid: the Invoices list has no such call.
    expect(read("src/components/service/invoices-page.tsx")).not.toContain("markInvoicePaid");
  });
  it("a refusal for a stale screen closes the window and reads the invoice again", () => {
    expect(page).toContain(
      "if (isStaleInvoiceRefusal(said)) { setBankAsk(null); setDialog(null); ctx.refresh(); }",
    );
  });
});

// ── 5 ───────────────────────────────────────────────────────────────────────────────────────

describe("5. the question", () => {
  it("names the day the bank payment started, as the office's day", () => {
    expect(bankPendingAsk("2026-11-28T14:00:00Z")).toBe(
      "A bank payment for this plan is on its way since Nov 28. Record this payment as well?",
    );
    // Late evening in the office is still that day there, though it is the next day in UTC.
    expect(bankPendingAsk("2026-11-29T02:30:00Z")).toContain("since Nov 28.");
    expect(bankPendingLine("2026-11-28T14:00:00Z")).toBe(
      "A bank payment for this plan is on its way since Nov 28.",
    );
    // A stamp that cannot be read still asks.
    expect(bankPendingAsk("")).toBe(
      "A bank payment for this plan is on its way. Record this payment as well?",
    );
  });
  it("the page knows the question from a failure, whatever is put in front of it", () => {
    const ask = bankPendingAsk("2026-11-28T14:00:00Z");
    expect(isBankPendingAsk(ask)).toBe(true);
    expect(isBankPendingAsk(`Error: ${ask}`)).toBe(true);
    expect(bankPendingAskIn(`Error: ${ask}`)).toBe(ask);
    expect(isBankPendingAsk("Finalize the invoice first")).toBe(false);
    expect(isBankPendingAsk(bankPendingLine("2026-11-28T14:00:00Z"))).toBe(false);
    expect(isBankPendingAsk(null)).toBe(false);
  });
});

describe("5. the server asks before a second payment is recorded", () => {
  const pending = { status: "awaiting_payment", bank_pending_at: "2026-11-28T14:00:00Z" };
  const ASK =
    "A bank payment for this plan is on its way since Nov 28. Record this payment as well?";
  it("a check marked paid while the bank payment is on its way is not taken silently", async () => {
    const env = world({}, pending);
    await expect(pay(env, SHOWED_FINAL)).rejects.toThrow(ASK);
    expect(env.writes).toEqual([]);
    expect(invoiceRow(env)["status"]).toBe("final");
    // The plan's open card pages are left alone too: nothing was recorded.
    expect(closed).toEqual([]);
  });
  it("it is taken once the person says yes", async () => {
    const env = world({}, pending);
    const r = await pay(env, { ...SHOWED_FINAL, confirm_bank_pending: true });
    expect(r.invoice["status"]).toBe("paid");
    expect(invoiceRow(env)["paid_method"]).toBe("Check");
    expect(closed).toEqual([PLAN]);
  });
  it("a part payment is asked about as well: it is a second payment all the same", async () => {
    const env = world({}, pending);
    await expect(pay(env, { ...SHOWED_FINAL, amount: 300 })).rejects.toThrow(ASK);
    expect(env.writes).toEqual([]);
  });
  it("taking a payment off is never held by it", async () => {
    const env = world({ paid_amount: 300, paid_on: "2026-11-27", paid_method: "Check" }, pending);
    const r = await pay(env, { shown_status: "final", shown_paid_amount: 300, amount: 0 });
    expect(r.invoice["paid_amount"]).toBe(0);
    expect(r.invoice["status"]).toBe("final");
  });
  it("no bank payment, or one too old to wait for, asks nothing", async () => {
    const none = world({}, { status: "awaiting_payment", bank_pending_at: null });
    expect((await pay(none, SHOWED_FINAL)).invoice["status"]).toBe("paid");
    // Stripe answers within four business days; after ten the stamp no longer holds anyone.
    const old = world({}, { ...pending, bank_pending_at: "2026-11-10T14:00:00Z" });
    expect((await pay(old, SHOWED_FINAL)).invoice["status"]).toBe("paid");
  });
  it("only the plan year's own invoice: the invoice of a size difference is not asked about", async () => {
    const env = world({ plan_part: "size" }, { ...pending, status: "active" });
    expect((await pay(env, SHOWED_FINAL)).invoice["status"]).toBe("paid");
  });
  it("an invoice that is no plan's is never asked", async () => {
    const env = world();
    expect((await pay(env, SHOWED_FINAL)).invoice["status"]).toBe("paid");
    expect(env.rpcCalls).toEqual([]);
  });
  it("a stale screen is told first: the question is for an invoice that is as shown", async () => {
    const env = world(
      { status: "paid", paid_amount: 840, paid_on: "2026-11-30", paid_method: "Card" },
      { ...pending, status: "active" },
    );
    await expect(pay(env, SHOWED_FINAL)).rejects.toThrow("was paid by card on Nov 30");
  });
});

describe("5. the screen shows it and asks it", () => {
  const page = read("src/components/service/invoice-editor.tsx");
  const fns = read("src/lib/invoices.functions.ts");
  it("the invoice's read carries whether a bank payment is on its way", () => {
    expect(fns).toContain(
      "plan: { site_id: plan.site_id, bank_pending_at: await planBankPendingAt(sb, plan.id) },",
    );
    expect(fns).toContain('return typeof at === "string" && bankPendingNow(at) ? at : null;');
    expect(read("src/lib/bid-invoices.ts")).toContain("bank_pending_at?: string | null;");
  });
  it("one line on a Final invoice of the plan says so", () => {
    expect(page).toContain('{status === "final" && bid?.plan?.bank_pending_at && (');
    expect(page).toContain("{bankPendingLine(bid.plan.bank_pending_at)}");
  });
  it("the server's question is shown in the payment window, not as a failure", () => {
    expect(page).toContain(
      "if (isBankPendingAsk(said)) { setBankAsk(bankPendingAskIn(said)); return; }",
    );
    expect(page).toContain("{props.bankAsk} If so, press “Record it as well”.");
    expect(page).toContain('? "Record it as well"');
  });
  it("the next press is the yes, and closing the window forgets the question", () => {
    expect(page).toContain(
      "onSave={(v) => paid.mutate({ ...v, ...(bankAsk ? { confirmBank: true } : {}) })}",
    );
    expect(page).toContain("...(v.confirmBank ? { confirm_bank_pending: true } : {}),");
    expect(page).toContain("onClose={() => { setBankAsk(null); setDialog(null); }}");
  });
});
