/**
 * The Tech Board says what it saw (the audit of Nov 30, 2026, fault 9).
 *
 * assignServiceJob has had a guard since Oct 21 that Work Overview uses: the technician and
 * the day the row showed, so a move from a page that is behind is refused. The Tech Board sent
 * neither, on the desk or on a phone. So from a board that was behind:
 *
 *   (a) a take-off sent that screen's old day. The server read it as "another day named in the
 *       same step", wrote it, and emptied the date kept from before the board: the ticket never
 *       got its date back, and the phone's line said "back to …" all the same;
 *   (b) a ticket a technician had since marked Done could still be moved or taken off, because
 *       the stage was only asked of a move that carried the guard.
 *
 * Now every move from the board says what the screen showed (lib/board-phone.ts moveGuard), a
 * move of a ticket that changed is refused in the words Work Overview already uses, the board
 * reads itself again, and a finished ticket is refused whatever the move says. The site as it
 * is published today sends no guard: such a move is still accepted, as it was.
 *
 * Run against the code before this fix, 15 of these tests fail: the board sent no guard (there
 * was no moveGuard), and a finished ticket sent bare was moved. The ones that pass there say
 * what the fix leaves alone: the refusal's words, the board's one write, a bare move of an
 * Open or Scheduled ticket.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  notify: vi.fn(async () => 0),
}));
vi.mock("@/lib/ticket-events.server", () => ({
  afterTicketStage: vi.fn(async () => {}),
  afterTicketDispatch: vi.fn(async () => {}),
}));
vi.mock("@/lib/service-crew.server", () => ({
  syncCrewLead: vi.fn(async () => {}),
  writeCrew: vi.fn(async () => 0),
  readCrew: vi.fn(async () => []),
}));

import { CLAIM_TAKEN, shapeForKind, TICKET_CHANGED } from "@/lib/access";
import { moveGuard, moveSummary, planDrop } from "@/lib/board-phone";
import { assignServiceJob } from "@/lib/service.functions";
import { dateGivenBack } from "@/lib/ticket-board-date";
import { afterTicketDispatch } from "@/lib/ticket-events.server";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

const TECH = "7e7e7e7e-7e7e-47e7-87e7-7e7e7e7e7e7e";
const TECH2 = "7f7f7f7f-7f7f-47f7-87f7-7f7f7f7f7f7f";
const OFFICE = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
const JOB = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
// Due Tuesday Dec 1. Thursday Dec 3 and Friday Dec 4 are days on the board.
const DUE = "2026-12-01";
const THU = "2026-12-03";
const FRI = "2026-12-04";

// ---------------------------------------------------------------------------------------------
describe("what the board sends with a move (lib/board-phone.ts moveGuard)", () => {
  it("a ticket somebody has: who, and on which day the screen showed", () => {
    expect(moveGuard({ technician_id: TECH, scheduled_date: THU })).toEqual({
      expect_technician_id: TECH,
      expect_scheduled_date: THU,
    });
  });
  it("a ticket somebody has with no day: the day is said as none, never left out", () => {
    // Left out, the server answers "Your page is out of date" (MOVE_NEEDS_DAY).
    expect(moveGuard({ technician_id: TECH, scheduled_date: null })).toEqual({
      expect_technician_id: TECH,
      expect_scheduled_date: null,
    });
  });
  it("a ticket nobody has (a put-on from the Unassigned list): that nobody has it", () => {
    expect(moveGuard({ technician_id: null, scheduled_date: DUE })).toEqual({
      expect_unassigned: true,
    });
  });
});

describe("the board's one write carries it, on the desk and on a phone", () => {
  const page = flat(read("src/components/service/board-page.tsx"));
  const phone = read("src/components/service/board-phone.tsx");
  it("the write: the ticket as this screen showed it rides along", () => {
    expect(page).toContain(
      "assignFn({ data: { id: a.job.id, technician_id: a.technician_id, scheduled_date: a.scheduled_date, ...moveGuard(a.job), }, })",
    );
  });
  it("there is one write for every move: the desk's two drops and the phone's move all pass the ticket they saw", () => {
    expect(page.match(/assignFn\(/g)).toHaveLength(1);
    expect(page.match(/assign\.mutate\(\{ job, /g)).toHaveLength(3);
    // The phone's screen writes nothing itself: it hands its move to the board.
    expect(phone).not.toMatch(/import[^;]*assignServiceJob/);
    expect(phone).not.toContain("useMutation");
  });
  it("a refused move is said, the ticket goes back where it was, and the board reads itself again", () => {
    expect(page).toContain("if (ctx?.prev) qc.setQueryData(boardKey, ctx.prev);");
    expect(page).toContain(
      "toast.error(`Could not move ticket #${a.job.number}: ${errText(e)}`, { duration: 10_000 });",
    );
    expect(page).toMatch(
      /onSettled: \(_r, _e, a\) => \{ void qc\.invalidateQueries\(\{ queryKey: \["service-jobs"\] \}\);/,
    );
  });
  it("the refusal is a sentence a person can act on", () => {
    expect(TICKET_CHANGED).toBe(
      "This ticket changed since the page loaded — it was refreshed, try again",
    );
    expect(CLAIM_TAKEN).toBe("Someone already has it");
  });
});

// ---------------------------------------------------------------------------------------------
// The server function, run against the fake client.
const office = shapeForKind("office", false);
const techOnly = shapeForKind("technician", true);

const ticket = (extra: Row = {}): Row => ({
  id: JOB,
  number: 6090,
  account_id: null,
  site_id: null,
  customer_name: "Pine Ridge Storage",
  description: "Leak over unit 14",
  service_type: "repair",
  stage: "scheduled",
  technician_id: TECH,
  scheduled_date: THU,
  date_before_board: DUE,
  no_date_before_board: null,
  helper_count: 0,
  deleted_at: null,
  created_at: "2026-11-20T12:00:00Z",
  updated_at: "2026-11-20T12:00:00Z",
  ...extra,
});

let env: ReturnType<typeof fakeSupabase>;
const seed = (job: Row) => {
  env = fakeSupabase({
    profiles: [
      { id: OFFICE, ...office, full_name: "Olive Office", email: "olive@example.com" },
      { id: TECH, ...techOnly, full_name: "Tess Tech", email: "tess@example.com" },
      { id: TECH2, ...techOnly, full_name: "Tia Tech", email: "tia@example.com" },
    ],
    service_jobs: [job],
    service_job_events: [],
    crm_followups: [],
    crm_settings: [{ id: 1, ticket_first_days: 1, ticket_every_days: 3 }],
  });
};
beforeEach(() => vi.clearAllMocks());
const call = (data: Row) =>
  (assignServiceJob as unknown as (a: { data: Row; context: unknown }) => Promise<Row>)({
    data: { id: JOB, ...data },
    context: { supabase: env.db, userId: OFFICE },
  });
const stored = () => (env.tables["service_jobs"] ?? []).find((j) => j["id"] === JOB)!;
const updates = () => env.writes.filter((w) => w.table === "service_jobs" && w.op === "update");

/** The move a screen makes for the ticket as IT shows it: the plan and what it saw. */
const fromScreen = (shown: { technician_id: string | null; scheduled_date: string | null }) => ({
  takeOff: () => {
    const plan = planDrop({ stage: "scheduled", ...shown }, { kind: "rail" })!;
    return { ...plan, ...moveGuard(shown) };
  },
  to: (technician_id: string | null, scheduled_date: string | null) => ({
    technician_id,
    scheduled_date,
    ...moveGuard(shown),
  }),
});

describe("(a) a take-off from a board that is behind", () => {
  // The ticket was due Dec 1 and put on Thursday. Somebody then moved it to Friday. This screen
  // still shows Thursday.
  const behind = fromScreen({ technician_id: TECH, scheduled_date: THU });

  it("is refused: nothing is written, the date kept from before the board is still there, nobody is told", async () => {
    seed(ticket({ scheduled_date: FRI }));
    await expect(call(behind.takeOff())).rejects.toThrow(TICKET_CHANGED);
    expect(updates()).toHaveLength(0);
    expect(stored()).toMatchObject({
      technician_id: TECH,
      scheduled_date: FRI,
      date_before_board: DUE,
    });
    expect(vi.mocked(afterTicketDispatch)).not.toHaveBeenCalled();
  });
  it("what it did before, shown with the same move sent bare as the board used to send it: Thursday written, the kept date lost", async () => {
    seed(ticket({ scheduled_date: FRI }));
    const { technician_id, scheduled_date } = behind.takeOff();
    const row = await call({ technician_id, scheduled_date });
    expect(row["scheduled_date"]).toBe(THU);
    expect(stored()["date_before_board"]).toBeNull();
    // And the phone's line had said it was back on Dec 1: the screen's own, older picture.
    const shown = {
      stage: "scheduled",
      technician_id: TECH,
      scheduled_date: THU,
      date_before_board: DUE,
    };
    const plan = { technician_id, scheduled_date };
    expect(moveSummary(6090, null, plan, dateGivenBack(shown, plan))).toBe(
      "Ticket #6090 is unassigned, back to Tue, Dec 1.",
    );
  });
  it("once the board has read itself again, the same take-off goes through and the date is back", async () => {
    seed(ticket({ scheduled_date: FRI }));
    const row = await call(fromScreen({ technician_id: TECH, scheduled_date: FRI }).takeOff());
    expect(row).toMatchObject({ technician_id: null, scheduled_date: DUE, stage: "open" });
    expect(stored()["date_before_board"]).toBeNull();
  });
  it("given to somebody else since: a move of it from the older screen is refused too", async () => {
    seed(ticket({ technician_id: TECH2 }));
    await expect(call(behind.to(TECH, FRI))).rejects.toThrow(TICKET_CHANGED);
    await expect(call(behind.takeOff())).rejects.toThrow(TICKET_CHANGED);
    expect(updates()).toHaveLength(0);
  });
  it("a put-on from an Unassigned list that is behind: somebody already has it", async () => {
    seed(ticket());
    const rail = fromScreen({ technician_id: null, scheduled_date: DUE });
    await expect(call(rail.to(TECH2, FRI))).rejects.toThrow(CLAIM_TAKEN);
    expect(updates()).toHaveLength(0);
  });
});

describe("a move from a board that is up to date goes through as it always did", () => {
  const now = fromScreen({ technician_id: TECH, scheduled_date: THU });
  it("another day, another technician, the take-off", async () => {
    seed(ticket());
    expect(await call(now.to(TECH, FRI))).toMatchObject({ scheduled_date: FRI });
    const onFri = fromScreen({ technician_id: TECH, scheduled_date: FRI });
    expect(await call(onFri.to(TECH2, FRI))).toMatchObject({ technician_id: TECH2 });
    const theirs = fromScreen({ technician_id: TECH2, scheduled_date: FRI });
    expect(await call(theirs.takeOff())).toMatchObject({
      technician_id: null,
      scheduled_date: DUE,
      stage: "open",
    });
  });
  it("the phone's pop-up, Nobody and a day: that day is its date, as the rule has it", async () => {
    seed(ticket());
    const row = await call(now.to(null, FRI));
    expect(row).toMatchObject({ technician_id: null, scheduled_date: FRI, stage: "open" });
    expect(stored()["date_before_board"]).toBeNull();
  });
  it("a put-on from the Unassigned list", async () => {
    seed(
      ticket({ stage: "open", technician_id: null, scheduled_date: DUE, date_before_board: null }),
    );
    const rail = fromScreen({ technician_id: null, scheduled_date: DUE });
    const row = await call(rail.to(TECH, THU));
    expect(row).toMatchObject({ technician_id: TECH, scheduled_date: THU, stage: "scheduled" });
    expect(stored()["date_before_board"]).toBe(DUE);
  });
});

describe("(b) a ticket that is finished does not move, whatever the move says", () => {
  const FINISHED = ["done", "authorized", "invoiced", "closed"];
  it("a move or a take-off sent with no guard at all (the board as it was): refused, nothing written", async () => {
    for (const stage of FINISHED) {
      seed(ticket({ stage, date_before_board: null }));
      await expect(call({ technician_id: TECH, scheduled_date: FRI })).rejects.toThrow(
        TICKET_CHANGED,
      );
      await expect(call({ technician_id: TECH2, scheduled_date: THU })).rejects.toThrow(
        TICKET_CHANGED,
      );
      await expect(call({ technician_id: null, scheduled_date: THU })).rejects.toThrow(
        TICKET_CHANGED,
      );
      expect(updates()).toHaveLength(0);
      expect(stored()).toMatchObject({ stage, technician_id: TECH, scheduled_date: THU });
    }
    expect(vi.mocked(afterTicketDispatch)).not.toHaveBeenCalled();
  });
  it("a finished ticket nobody has is not handed out either, with or without 'nobody has it'", async () => {
    seed(ticket({ stage: "done", technician_id: null, date_before_board: null }));
    await expect(call({ technician_id: TECH, scheduled_date: THU })).rejects.toThrow(
      TICKET_CHANGED,
    );
    await expect(
      call({ technician_id: TECH, scheduled_date: THU, expect_unassigned: true }),
    ).rejects.toThrow(TICKET_CHANGED);
    expect(updates()).toHaveLength(0);
  });
  it("as before: with the guard it was already refused (Work Overview, Oct 21)", async () => {
    seed(ticket({ stage: "done" }));
    await expect(
      call({
        technician_id: TECH,
        scheduled_date: FRI,
        expect_technician_id: TECH,
        expect_scheduled_date: THU,
      }),
    ).rejects.toThrow(TICKET_CHANGED);
  });
  it("the check is asked of every move, before anything is written", () => {
    const svc = read("src/lib/service.functions.ts");
    const fn = svc.slice(
      svc.indexOf("export const assignServiceJob"),
      svc.indexOf("export const claimServiceJob"),
    );
    const always = fn.indexOf(
      "    if (!MOVABLE_STAGES.includes(cur.stage)) throw new Error(TICKET_CHANGED);",
    );
    expect(always).toBeGreaterThan(-1);
    // Not inside "if (data.expect_technician_id) {", which comes after it, and before the write.
    expect(always).toBeLessThan(fn.indexOf("if (data.expect_technician_id) {"));
    expect(always).toBeLessThan(fn.indexOf(".update("));
  });
  it("no screen assigns a finished ticket: the board and Work Overview offer only Open and Scheduled ones", () => {
    const page = flat(read("src/components/service/board-page.tsx"));
    expect(page).toContain("if (!job || !movable(job)) return;");
    expect(page).toContain(
      "if (!job || !movable(job) || !job.technician_id || !job.scheduled_date) return;",
    );
    expect(
      planDrop({ stage: "done", technician_id: TECH, scheduled_date: THU }, { kind: "rail" }),
    ).toBeNull();
    // Work Overview's Unassigned rows are Open and Scheduled tickets only.
    expect(flat(read("src/lib/my-work.functions.ts"))).toContain(
      '.in("stage", [...UNASSIGNED_TICKET_STAGES]) .is("technician_id", null)',
    );
  });
});

describe("the site as it is published today sends no guard: its moves are accepted as before", () => {
  it("a move, a put-on and a take-off of an Open or Scheduled ticket, sent bare", async () => {
    seed(ticket());
    expect(await call({ technician_id: TECH, scheduled_date: FRI })).toMatchObject({
      scheduled_date: FRI,
      stage: "scheduled",
    });
    expect(await call({ technician_id: null, scheduled_date: FRI })).toMatchObject({
      technician_id: null,
      scheduled_date: DUE,
      stage: "open",
    });
    expect(await call({ technician_id: TECH2, scheduled_date: THU })).toMatchObject({
      technician_id: TECH2,
      scheduled_date: THU,
      stage: "scheduled",
    });
  });
});
