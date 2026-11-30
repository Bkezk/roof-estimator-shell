/**
 * A repair started from a Roof Care request's opportunity does not mark it Won (owner, Nov 30,
 * 2026: "go on 6").
 *
 * An opportunity made by a public Roof Care request turns Won when its plan is paid. "Link an
 * existing ticket" has followed that since Nov 26; "Start a ticket" did not: the repair marked
 * the opportunity Won while the plan was unsigned or unpaid. The database now leaves it where
 * it is and says why, and the page says the same sentence the link says.
 *
 * None of these pass on the code before: the database file did not exist, the server threw the
 * reason away, and the page had nothing to say.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  hasServiceRole: () => false,
  notify: vi.fn(async (ids: string[]) => ids.length),
}));

import { LINK_CARE_NOT_WON } from "@/lib/job-steps";
import { movedByTicket, moveOpportunityFromTicket } from "@/lib/opportunities.functions";
import { fakeSupabase, type FakeRpc } from "@/test/fake-supabase";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OPP = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const JOB = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const ctx = (answer: FakeRpc) => {
  const env = fakeSupabase(
    { profiles: [{ id: A, role: "user", access: ["service"] }] },
    { rpcs: { move_opportunity_from_ticket: answer } },
  );
  return { env, c: { supabase: env.db, userId: A } as never };
};
const DIR = resolve(process.cwd(), "supabase/migrations");
const flat = (s: string) => s.replace(/\s+/g, " ");
function fnBody(file: string): string {
  const sql = readFileSync(resolve(DIR, file), "utf8");
  const head = sql.indexOf("create or replace function public.move_opportunity_from_ticket(");
  expect(head, file).toBeGreaterThan(-1);
  const open = sql.indexOf("$function$", head);
  const close = sql.indexOf("$function$", open + 10);
  return flat(
    sql
      .slice(open + 10, close)
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n"),
  );
}
const NEW = "20261130400000_care_request_not_won_by_a_ticket.sql";
const OLD = "20261113100000_opportunity_chain.sql";

describe("the server: the reason is kept and handed to the page", () => {
  it("left alone for a Roof Care request: no move, and the sentence the link says", async () => {
    const { c } = ctx(() => ({
      action: "unchanged",
      reason: "care",
      opportunity_id: OPP,
      title: "Made-up request",
      status: "open",
      ticket: 6100,
    }));
    expect(await movedByTicket(c, JOB)).toEqual({ opportunity_kept: LINK_CARE_NOT_WON });
    // Nov 30, 2026 (the audit's 14b): the sentence promised "turns Won when its plan is paid"
    // even when no plan was coming (the customer only wanted the repair), and said nothing of
    // what to do then. It now does.
    expect(LINK_CARE_NOT_WON).toBe(
      "The opportunity was not marked Won: it came from a Roof Care request and turns Won when its plan is paid. If they are not taking a plan, mark the opportunity Won by hand.",
    );
  });
  it("unchanged for any other reason says nothing, as before", async () => {
    const { c } = ctx(() => ({ action: "unchanged", opportunity_id: OPP, status: "won" }));
    expect(await movedByTicket(c, JOB)).toEqual({});
    const none = ctx(() => ({ action: "none", reason: "no opportunity" }));
    expect(await movedByTicket(none.c, JOB)).toEqual({});
  });
  it("a real move is reported as before, and is never called kept", async () => {
    const { c } = ctx(() => ({
      action: "updated",
      opportunity_id: OPP,
      title: "Made-up leak",
      from: "open",
      to: "won",
      ticket: 6101,
      account_id: null,
      assignee_id: null,
      expected_close: null,
    }));
    const out = await movedByTicket(c, JOB);
    expect(out.opportunity_move).toEqual({
      opportunity_id: OPP,
      title: "Made-up leak",
      from: "open",
      to: "won",
      ticket: 6101,
    });
    expect(out).not.toHaveProperty("opportunity_kept");
  });
  it("the older way in still answers the move alone", async () => {
    const { c } = ctx(() => ({ action: "unchanged", reason: "care", opportunity_id: OPP }));
    expect(await moveOpportunityFromTicket(c, JOB)).toBeNull();
  });
  it("a refusal is still thrown by the one and said by the other", async () => {
    const refuse: FakeRpc = () => {
      throw new Error("permission denied for function move_opportunity_from_ticket");
    };
    await expect(moveOpportunityFromTicket(ctx(refuse).c, JOB)).rejects.toThrow(
      "permission denied",
    );
    expect(await movedByTicket(ctx(refuse).c, JOB)).toEqual({
      opportunity_move_error: "permission denied for function move_opportunity_from_ticket",
    });
  });
});

describe("the page says it", () => {
  const toast = flat(
    readFileSync(resolve(process.cwd(), "src/lib/opportunity-move-toast.ts"), "utf8"),
  );
  it("as a plain notice, not an error, and for long enough to read", () => {
    expect(toast).toContain(
      "if (res.opportunity_kept) toast.info(res.opportunity_kept, { duration: 15_000 });",
    );
  });
  it("a new ticket and a repair from an inspection both carry it to the page", () => {
    const svc = flat(readFileSync(resolve(process.cwd(), "src/lib/service.functions.ts"), "utf8"));
    const ins = flat(
      readFileSync(resolve(process.cwd(), "src/lib/service-inspection.functions.ts"), "utf8"),
    );
    expect(svc).toContain("return { ...out, ...(await movedByTicket(context, saved.id)) };");
    expect(svc).toContain("opportunity_kept?: string;");
    expect(ins).toContain("...(await movedByTicket(context, row.id)),");
  });
});

describe("the database", () => {
  const now = fnBody(NEW);
  it("leaves a Roof Care request's opportunity where it is when the move would be Won", () => {
    expect(now).toContain(
      "if v_to = 'won' and public.opportunity_from_care_request(v_opp.id) then return jsonb_build_object('action', 'unchanged', 'reason', 'care',",
    );
  });
  it("asks only after the move is known and before anything is written", () => {
    const care = now.indexOf("public.opportunity_from_care_request(v_opp.id)");
    expect(care).toBeGreaterThan(now.indexOf("v_to := 'won';"));
    expect(care).toBeGreaterThan(now.indexOf("if v_to is null or v_to = v_opp.status then"));
    expect(care).toBeLessThan(now.indexOf("update public.crm_opportunities"));
  });
  it("nothing else in the function changed: an inspection still makes an Open one Contacted", () => {
    const at = now.indexOf(
      "if v_to = 'won' and public.opportunity_from_care_request(v_opp.id) then",
    );
    const end = now.indexOf("end if;", at) + "end if;".length;
    const without = flat(now.slice(0, at) + now.slice(end));
    expect(without).toBe(fnBody(OLD));
  });
  it("runs twice, and the file holds no grant change", () => {
    const sql = flat(readFileSync(resolve(DIR, NEW), "utf8"));
    expect(sql).toContain("create or replace function public.move_opportunity_from_ticket(");
    expect(sql).not.toContain("drop function");
    expect(sql).not.toMatch(/\bgrant\b|\brevoke\b/i);
  });
});
