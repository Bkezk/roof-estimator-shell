/**
 * Undo skip (owner, Dec 2, 2026: "also check for other dead ends like this and stop workflows
 * in their tracks", then of the audit's number 15: "15. go").
 *
 * "Skip this inspection" could not be undone where it was done. A skipped row read "Skipped …
 * Still owed" with no button; the only way back was restoring the inspection's ticket from
 * Deleted, and an inspection skipped before it had a ticket never had one. The morning run
 * passes a skipped inspection over, so that skip was for good.
 *
 * Four parts: the words and the rule of the button (roof-care-plan.ts), the server function
 * against a stand-in database, the database file (a new function and two new columns: nothing
 * that exists is replaced), and a reading of the card. None of it passes on the code before:
 * the words, the server function and the file did not exist, and the card had no button.
 *
 * Every name and number below is made up.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
const resync = vi.fn<(...a: unknown[]) => Promise<void>>(async () => {});
vi.mock("@/lib/service.functions", () => ({
  resyncRestoredCareTicket: (...a: unknown[]) => resync(...a),
}));

import {
  readUnskip,
  skipUndoneWords,
  UNSKIP_LABEL,
  unskipOffered,
  unskipWords,
  type PlanVisit,
} from "@/lib/roof-care-plan";
import { skipsUndone, unskipRoofCareVisit } from "@/lib/roof-care-plan.functions";
import { fakeSupabase } from "@/test/fake-supabase";

const flat = (s: string) => s.replace(/\s+/g, " ");
const SQL = flat(readFileSync("supabase/migrations/20261202910000_roof_care_unskip.sql", "utf8"));
const SKIP = flat(
  readFileSync("supabase/migrations/20261120660000_roof_care_skip_inspection.sql", "utf8"),
);
const CARD = flat(readFileSync("src/components/roof-care/plan-card.tsx", "utf8"));
const SERVICE = flat(readFileSync("src/lib/service.functions.ts", "utf8"));

const MANAGER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VISIT = "44444444-4444-4444-8444-444444444444";
const PLAN = "33333333-3333-4333-8333-333333333333";
const JOB = "55555555-5555-4555-8555-555555555555";
const TODAY = "2026-12-02";

const visit = (over: Partial<PlanVisit> = {}): PlanVisit => ({
  id: VISIT,
  kind: "visit2",
  due_from: "2027-03-15",
  due_by: "2027-05-15",
  first_due_by: "2027-05-15",
  amount: 0,
  push_reason: null,
  pushed_by_name: null,
  customer_asked: false,
  lost_on: null,
  skipped_on: null,
  ticket: null,
  billed: null,
  ...over,
});

// ── The words and the rule of the button ────────────────────────────────────────────────────

describe("when Undo skip is offered", () => {
  it("on a row that reads Skipped", () => {
    expect(UNSKIP_LABEL).toBe("Undo skip");
    expect(unskipOffered(visit({ skipped_on: "2026-11-20" }), TODAY)).toBe(true);
  });
  it("not on one that is waiting, has a ticket out, or is late", () => {
    expect(unskipOffered(visit(), TODAY)).toBe(false);
    expect(
      unskipOffered(
        visit({
          ticket: {
            id: JOB,
            number: 7001,
            stage: "open",
            scheduled_date: null,
            completed_at: null,
            invoice_id: null,
          },
        }),
        TODAY,
      ),
    ).toBe(false);
    expect(unskipOffered(visit({ due_by: "2026-11-01" }), TODAY)).toBe(false);
  });
  it("not on one that is done, even with a skip still on it", () => {
    expect(
      unskipOffered(
        visit({
          skipped_on: "2026-11-20",
          ticket: {
            id: JOB,
            number: 7001,
            stage: "done",
            scheduled_date: null,
            completed_at: "2026-11-25T15:00:00Z",
            invoice_id: null,
          },
        }),
        TODAY,
      ),
    ).toBe(false);
  });
  it("not on one that is lost and was never skipped", () => {
    expect(unskipOffered(visit({ kind: "carried", lost_on: "2026-11-30" }), TODAY)).toBe(false);
  });
});

describe("what the person is told after Undo skip", () => {
  it("the ticket the skip took off the board is back", () => {
    expect(unskipWords({ ticket: 7001, restored: true, made: false })).toBe(
      "The skip is undone. Ticket #7001 is back on the board.",
    );
  });
  it("there was none to bring back, and one was made now", () => {
    expect(unskipWords({ ticket: 7002, restored: false, made: true })).toBe(
      "The skip is undone. Ticket #7002 was made for it.",
    );
  });
  it("it is not time for a ticket yet", () => {
    expect(unskipWords({ ticket: null, restored: false, made: false })).toBe(
      "The skip is undone. Its ticket is made two weeks before the inspection is due.",
    );
  });
  it("a ticket was on the board already", () => {
    expect(unskipWords({ ticket: 7003, restored: false, made: false })).toBe(
      "The skip is undone. Ticket #7003 is on the board.",
    );
  });
  it("the database's answer is read strictly", () => {
    expect(readUnskip({ number: 7001, restored: true, made: false })).toEqual({
      ticket: 7001,
      restored: true,
      made: false,
    });
    expect(readUnskip({ number: null, restored: "yes" })).toEqual({
      ticket: null,
      restored: false,
      made: false,
    });
    expect(readUnskip(null)).toEqual({ ticket: null, restored: false, made: false });
  });
});

describe("who undid it stays on the row", () => {
  it("the day and the name", () => {
    expect(
      skipUndoneWords({
        skipped_on: null,
        skip_undone_on: "2026-12-02",
        skip_undone_by_name: "Mo Manager",
      }),
    ).toBe("Skip undone Dec 2, 2026 by Mo Manager.");
    expect(
      skipUndoneWords({ skipped_on: null, skip_undone_on: "2026-12-02", skip_undone_by_name: "" }),
    ).toBe("Skip undone Dec 2, 2026.");
  });
  it("nothing while it was never undone, or is skipped again", () => {
    expect(skipUndoneWords({ skipped_on: null })).toBe("");
    expect(
      skipUndoneWords({
        skipped_on: "2026-12-03",
        skip_undone_on: "2026-12-02",
        skip_undone_by_name: "Mo Manager",
      }),
    ).toBe("");
  });
});

// ── The server ──────────────────────────────────────────────────────────────────────────────

const people = [
  {
    id: MANAGER,
    role: "manager",
    access: [],
    technician: false,
    full_name: "Mo Manager",
    email: "m@x",
  },
];
const run = (env: ReturnType<typeof fakeSupabase>) =>
  (
    unskipRoofCareVisit as unknown as (a: {
      data: unknown;
      context: unknown;
    }) => Promise<{ ticket: number | null; restored: boolean; made: boolean }>
  )({ data: { visit_id: VISIT }, context: { supabase: env.db, userId: MANAGER } });

describe("the server asks the database, and says what it answered", () => {
  beforeEach(() => resync.mockClear());
  it("calls roof_care_unskip with the inspection and nothing else", async () => {
    const env = fakeSupabase(
      { profiles: people },
      {
        rpcs: {
          roof_care_unskip: () => ({
            visit_id: VISIT,
            job_id: JOB,
            number: 7001,
            restored: true,
            made: false,
          }),
        },
      },
    );
    expect(await run(env)).toEqual({ ticket: 7001, restored: true, made: false });
    expect(env.rpcCalls.filter((c) => c.fn === "roof_care_unskip")).toEqual([
      { fn: "roof_care_unskip", args: { p_visit: VISIT } },
    ]);
  });
  it("a ticket that came back gets the quiet sync a ticket put back from Deleted gets", async () => {
    const env = fakeSupabase(
      { profiles: people },
      { rpcs: { roof_care_unskip: () => ({ job_id: JOB, number: 7001, restored: true }) } },
    );
    await run(env);
    expect(resync).toHaveBeenCalledTimes(1);
    expect(resync.mock.calls[0]!.slice(1)).toEqual([JOB, { id: MANAGER, name: "Mo Manager" }]);
  });
  it("a ticket the site made now, or none, is not synced here: the 8:00 run announces it", async () => {
    const made = fakeSupabase(
      { profiles: people },
      { rpcs: { roof_care_unskip: () => ({ job_id: JOB, number: 7002, made: true }) } },
    );
    expect(await run(made)).toEqual({ ticket: 7002, restored: false, made: true });
    const none = fakeSupabase(
      { profiles: people },
      { rpcs: { roof_care_unskip: () => ({ job_id: null, number: null }) } },
    );
    expect(await run(none)).toEqual({ ticket: null, restored: false, made: false });
    expect(resync).not.toHaveBeenCalled();
  });
  it("a sync that fails does not turn a skip that was undone into a failure", async () => {
    resync.mockRejectedValueOnce(new Error("no timer"));
    const env = fakeSupabase(
      { profiles: people },
      { rpcs: { roof_care_unskip: () => ({ job_id: JOB, number: 7001, restored: true }) } },
    );
    expect(await run(env)).toEqual({ ticket: 7001, restored: true, made: false });
  });
  it("the database's refusal is said as it is", async () => {
    const env = fakeSupabase(
      { profiles: people },
      {
        rpcs: {
          roof_care_unskip: () => {
            throw new Error("That inspection was not found, or its plan is not in force");
          },
        },
      },
    );
    await expect(run(env)).rejects.toThrow(
      "That inspection was not found, or its plan is not in force",
    );
    expect(resync).not.toHaveBeenCalled();
  });
});

describe("who undid a skip is read beside the inspections, and never breaks the plan's read", () => {
  it("the rows that carry a day", async () => {
    const env = fakeSupabase({
      roof_care_visits: [
        { id: VISIT, plan_id: PLAN, skip_undone_on: "2026-12-02", skip_undone_by_name: "Mo" },
        { id: "v-2", plan_id: PLAN, skip_undone_on: null, skip_undone_by_name: null },
        { id: "v-3", plan_id: "another", skip_undone_on: "2026-12-01", skip_undone_by_name: "X" },
      ],
    });
    expect([...(await skipsUndone(env.db, [PLAN]))]).toEqual([
      [VISIT, { on: "2026-12-02", by_name: "Mo" }],
    ]);
  });
  it("a database from before the columns leaves the line out", async () => {
    const broken = {
      from: () => {
        throw new Error("column roof_care_visits.skip_undone_on does not exist");
      },
    };
    expect((await skipsUndone(broken, [PLAN])).size).toBe(0);
    const refused = {
      from: () => ({
        select: () => ({
          in: () => ({
            not: async () => ({ data: null, error: { message: "column does not exist" } }),
          }),
        }),
      }),
    };
    expect((await skipsUndone(refused, [PLAN])).size).toBe(0);
    expect((await skipsUndone(refused, [])).size).toBe(0);
  });
});

// ── The database file ───────────────────────────────────────────────────────────────────────

describe("the database: a new function, and nothing that exists is replaced", () => {
  it("defines roof_care_unskip and no other function, trigger or drop", () => {
    const made = [...SQL.matchAll(/create or replace function public\.(\w+)/g)].map((m) => m[1]);
    expect(made).toEqual(["roof_care_unskip"]);
    expect(SQL).not.toContain("create trigger");
    expect(SQL).not.toContain("drop ");
    expect(SQL).not.toContain("pg_get_functiondef");
  });
  it("it did not exist before this file", () => {
    expect(SKIP).not.toContain("roof_care_unskip");
  });
  it("a manager or an admin only, by the very check the skip uses", () => {
    const check = "if auth.uid() is null or not (public.is_admin() or public.is_manager()) then";
    expect(SKIP).toContain(check);
    expect(SQL).toContain(check);
    expect(SQL).toContain(
      "raise exception 'Only a manager or an admin undoes the skip of a Roof Care plan inspection' using errcode = '42501';",
    );
  });
  it("only signed-in people may call it", () => {
    expect(SQL).toContain("security definer set search_path = public");
    expect(SQL).toContain(
      "revoke all on function public.roof_care_unskip(uuid) from public, anon;",
    );
    expect(SQL).toContain(
      "grant execute on function public.roof_care_unskip(uuid) to authenticated;",
    );
  });
  it("the plan must be in force, and an inspection that is lost, done or not skipped is refused", () => {
    expect(SQL).toContain(
      "if not found or v.status <> 'active' then raise exception 'That inspection was not found, or its plan is not in force'; end if;",
    );
    expect(SQL).toContain(
      "if v.lost_on is not null then raise exception 'This inspection is already lost'; end if;",
    );
    expect(SQL).toContain(
      "if j.id is not null and j.stage in ('done', 'authorized', 'invoiced', 'closed') then raise exception 'This inspection is already done (ticket #%)', j.number; end if;",
    );
    expect(SQL).toContain(
      "if v.skipped_on is null then raise exception 'This inspection is not skipped'; end if;",
    );
  });
  it("it clears exactly what the skip sets, as restoring the ticket from Deleted does", () => {
    // What the skip sets.
    expect(SKIP).toContain(
      "set skipped_on = v_today, skip_reason = v_reason, skipped_by_name = coalesce(v_name, '')",
    );
    // What the restore path clears.
    expect(SKIP).toContain("set skipped_on = null, skip_reason = null, skipped_by_name = null");
    expect(SQL).toContain(
      "update public.roof_care_visits set skipped_on = null, skip_reason = null, skipped_by_name = null, skip_undone_on = v_today, skip_undone_by_name = coalesce(v_name, '') where id = p_visit;",
    );
  });
  it("the ticket the skip took off the board comes back, with a line of who did it", () => {
    // The skip's own soft delete, which this undoes.
    expect(SKIP).toContain("set deleted_at = now(), updated_by_name = coalesce(v_name, '')");
    expect(SQL).toContain(
      "where sj.roof_care_visit_id = p_visit and sj.deleted_at is not null and (sj.deleted_at at time zone 'America/New_York')::date = v.skipped_on order by sj.deleted_at desc limit 1 for update;",
    );
    expect(SQL).toContain(
      "update public.service_jobs set deleted_at = null, updated_by_name = coalesce(v_name, '') where id = j.id;",
    );
    expect(SQL).toContain(
      "values (j.id, 'note', 'Back on the board: the skip of this Roof Care plan inspection was undone.', coalesce(v_name, ''));",
    );
  });
  it("with no ticket to bring back the site makes it as its morning run would", () => {
    expect(SQL).toContain("perform public.roof_care_make_tickets(v.plan_id);");
    expect(SQL).toContain("'Made again: the skip of this Roof Care plan inspection was undone.'");
    // The morning run passes a skipped inspection over, so the skip is cleared first.
    expect(SKIP).toContain("and v.skipped_on is null");
    expect(SQL.indexOf("set skipped_on = null")).toBeLessThan(
      SQL.indexOf("perform public.roof_care_make_tickets"),
    );
  });
  it("who undid it is kept on the inspection, in two new columns", () => {
    expect(SQL).toContain(
      "alter table public.roof_care_visits add column if not exists skip_undone_on date, add column if not exists skip_undone_by_name text;",
    );
  });
  it("it answers which ticket, and whether it came back or was made", () => {
    expect(SQL).toContain(
      "return jsonb_build_object( 'visit_id', p_visit, 'job_id', j.id, 'number', j.number, 'restored', v_restored, 'made', v_made);",
    );
  });
});

// ── The card ────────────────────────────────────────────────────────────────────────────────

describe("the skipped row has its button", () => {
  it("drawn where the rule offers it, for the people handed it", () => {
    expect(CARD).toContain("{onUnskip && unskipOffered(visit, today) && (");
    expect(CARD).toContain('data-action="roof-care-unskip"');
    expect(CARD).toContain("{UNSKIP_LABEL}");
  });
  it("handed to a manager or an admin, on a plan in force, in the Care Plan pop-up", () => {
    expect(CARD).toContain(
      "{...(manager && full ? { onSkip: setSkipping, onStormOff: setStormOff, onUnskip: (x: PlanVisit) => unskip.mutate(x), unskipBusy: unskip.isPending, } : {})}",
    );
    // The expired plan's owed inspections are drawn with no skip buttons at all.
    const expired = CARD.slice(
      CARD.indexOf("data-expired-owed"),
      CARD.indexOf("roof-care-ask-renew"),
    );
    expect(expired).toContain("<VisitRow");
    expect(expired).not.toContain("onUnskip");
  });
  it("what the database answered is said, and a refusal is said loudly", () => {
    expect(CARD).toContain("toast.success(unskipWords(r), { duration: 12_000 });");
    expect(CARD).toContain(
      "onError: (e) => toast.error(`Could not undo the skip: ${errText(e)}`, { duration: 20_000 }),",
    );
  });
  it("who undid it is on the row for the office", () => {
    expect(CARD).toContain(
      '{office && skipUndoneWords(visit) && ( <span className="text-muted-foreground" data-visit-skip-undone> {skipUndoneWords(visit)} </span> )}',
    );
  });
});

describe("the ticket that came back is synced as a restore from Deleted is", () => {
  it("quietly: no second assigned notice", () => {
    const fn = SERVICE.slice(
      SERVICE.indexOf("export async function resyncRestoredCareTicket"),
      SERVICE.indexOf("export async function moveCarePlanTicketDate"),
    );
    expect(fn).toContain(
      "await syncTicketFollowup(row, actor, sb, row.stage, undefined, { quiet: true });",
    );
    expect(fn).toContain("if (!row || row.deleted_at) return;");
  });
});
