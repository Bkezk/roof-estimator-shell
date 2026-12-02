/**
 * Two small faults around the date a ticket keeps from before the Tech Board (the audit of
 * Nov 30, 2026, fault 11).
 *
 * (a) A person deleted on Admin › Users. The database's foreign key emptied the technician on
 *     every ticket of theirs, and that was all: no date was given back, an Open or Scheduled
 *     ticket stayed Scheduled with nobody, and the kept date stayed filled, so the next time
 *     the ticket was put on the board a board day was kept as "the date it had". Now each of
 *     their Open and Scheduled tickets is taken off first, with the board's own take-off
 *     (lib/service.functions.ts takeTechnicianOff), and nobody is sent a notice for each.
 *
 * (b) The kept date outlived the visit it belonged to: due Dec 1, on the board on Dec 3 (Dec 1
 *     kept), marked Done; reopened in January, moved, taken off: back to Dec 1. Now what is
 *     kept is emptied when the ticket leaves Open and Scheduled. A ticket's stage has many
 *     writers (the technician's close-out, an invoice, the stage picker), so the database does
 *     it: trigger service_jobs_board_date_ends, 20261130600000_ticket_board_date_fixes.sql.
 *
 * Run against the code before this fix, this file does not load: the migration it reads is not
 * there. With the migration file present, eight of the ten tests of (a) fail; the two that pass
 * say what was already so (no notice was sent, and who may delete a person).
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
vi.mock("@/lib/followups.server", () => ({ syncFollowup: vi.fn(async () => "closed") }));
// The auth admin API: when it is asked to delete the person, their tickets are noted as they
// are at that moment, to show the take-off came first.
const atDelete: { tickets: Row[] } = { tickets: [] };
const adminDelete = vi.fn(async (_id: string) => {
  atDelete.tickets = (env.tables["service_jobs"] ?? []).map((j) => ({ ...j }));
  return { data: {}, error: null };
});
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { auth: { admin: { deleteUser: (id: string) => adminDelete(id) } } },
}));

import { shapeForKind } from "@/lib/access";
import { deleteUser } from "@/lib/auth.functions";
import { syncFollowup } from "@/lib/followups.server";
import { notify } from "@/lib/notify.server";
import { syncCrewLead } from "@/lib/service-crew.server";
import { assignServiceJob } from "@/lib/service.functions";
import { afterTicketDispatch, afterTicketStage } from "@/lib/ticket-events.server";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

const ADMIN = "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a";
const LEAVING = "7e7e7e7e-7e7e-47e7-87e7-7e7e7e7e7e7e";
const STAYING = "7f7f7f7f-7f7f-47f7-87f7-7f7f7f7f7f7f";
const DUE = "2026-12-01";
const THU = "2026-12-03";
const FRI = "2026-12-04";

const id = (n: number) => `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, "0")}`;
const ticket = (n: number, extra: Row = {}): Row => ({
  id: id(n),
  number: n,
  account_id: null,
  site_id: null,
  customer_name: "Pine Ridge Storage",
  description: "",
  service_type: "repair",
  stage: "scheduled",
  technician_id: LEAVING,
  scheduled_date: THU,
  date_before_board: null,
  no_date_before_board: null,
  helper_count: 0,
  deleted_at: null,
  created_at: "2026-11-20T12:00:00Z",
  updated_at: "2026-11-20T12:00:00Z",
  ...extra,
});

let env: ReturnType<typeof fakeSupabase>;
const seed = (jobs: Row[]) => {
  env = fakeSupabase({
    profiles: [
      {
        id: ADMIN,
        ...shapeForKind("owner", false),
        full_name: "Ada Admin",
        email: "ada@example.com",
      },
      {
        id: LEAVING,
        ...shapeForKind("technician", true),
        full_name: "Lee Leaving",
        email: "lee@example.com",
      },
      {
        id: STAYING,
        ...shapeForKind("technician", true),
        full_name: "Sam Staying",
        email: "sam@example.com",
      },
    ],
    service_jobs: jobs,
    service_job_events: [],
    crm_followups: [],
    crm_settings: [{ id: 1, ticket_first_days: 1, ticket_every_days: 3 }],
  });
};
beforeEach(() => {
  vi.clearAllMocks();
  atDelete.tickets = [];
});
const remove = (who: string, by = ADMIN) =>
  (deleteUser as unknown as (a: { data: Row; context: unknown }) => Promise<Row>)({
    data: { id: who },
    context: { supabase: env.db, userId: by },
  });
const job = (n: number) => (env.tables["service_jobs"] ?? []).find((j) => j["number"] === n)!;
const updates = () => env.writes.filter((w) => w.table === "service_jobs" && w.op === "update");

// ---------------------------------------------------------------------------------------------
describe("(a) deleting a person takes them off their Open and Scheduled tickets first", () => {
  const theirs = () => [
    // Due Dec 1, on the board on Dec 3.
    ticket(6101, { date_before_board: DUE }),
    // A plan inspection that had no date, on the board on Dec 4.
    ticket(6102, { scheduled_date: FRI, no_date_before_board: true }),
    // Put on before any date was kept: it keeps its day.
    ticket(6103),
    // Finished work: left as the foreign key leaves it.
    ticket(6104, { stage: "done", date_before_board: DUE }),
    ticket(6105, { stage: "invoiced" }),
    // Somebody else's.
    ticket(6106, { technician_id: STAYING, date_before_board: DUE }),
  ];

  it("each gets the board's own take-off: its date back, Open again, nothing left kept", async () => {
    seed(theirs());
    await remove(LEAVING);
    expect(job(6101)).toMatchObject({
      technician_id: null,
      scheduled_date: DUE,
      stage: "open",
      date_before_board: null,
    });
    expect(job(6102)).toMatchObject({
      technician_id: null,
      scheduled_date: null,
      stage: "open",
      no_date_before_board: null,
    });
    expect(job(6103)).toMatchObject({ technician_id: null, scheduled_date: THU, stage: "open" });
  });
  it("before the person is deleted, so the foreign key finds nothing of theirs to empty there", async () => {
    seed(theirs());
    await remove(LEAVING);
    expect(adminDelete).toHaveBeenCalledTimes(1);
    expect(adminDelete).toHaveBeenCalledWith(LEAVING);
    const then = atDelete.tickets.filter((j) =>
      ["open", "scheduled"].includes(j["stage"] as string),
    );
    expect(then.filter((j) => j["technician_id"] === LEAVING)).toEqual([]);
    expect(then.find((j) => j["number"] === 6101)?.["scheduled_date"]).toBe(DUE);
  });
  it("it is the same write as a take-off on the board, for the same ticket", async () => {
    seed([ticket(6101, { date_before_board: DUE })]);
    await (assignServiceJob as unknown as (a: { data: Row; context: unknown }) => Promise<Row>)({
      data: { id: id(6101), technician_id: null, scheduled_date: THU },
      context: { supabase: env.db, userId: ADMIN },
    });
    const board = updates()[0]!.payload;
    seed([ticket(6101, { date_before_board: DUE })]);
    await remove(LEAVING);
    expect(updates()).toHaveLength(1);
    expect(updates()[0]!.payload).toEqual(board);
    expect(board).toEqual({
      technician_id: null,
      scheduled_date: DUE,
      stage: "open",
      updated_by_name: "Ada Admin",
      // Dec 2, 2026 (owner: "12. go"): where the lead was goes with the lead, in both writes.
      field_status: null,
      date_before_board: null,
      no_date_before_board: null,
    });
    // Only while it is still theirs and still Open or Scheduled.
    expect(updates()[0]!.filters).toEqual([
      `eq id=${id(6101)}`,
      `eq technician_id=${LEAVING}`,
      "in stage=open,scheduled",
    ]);
  });
  it("tickets at Done or later, and other people's tickets, are not written", async () => {
    seed(theirs());
    await remove(LEAVING);
    expect(updates().map((w) => w.filters[0])).toEqual([
      `eq id=${id(6101)}`,
      `eq id=${id(6102)}`,
      `eq id=${id(6103)}`,
    ]);
    expect(job(6104)).toMatchObject({ stage: "done", technician_id: LEAVING, scheduled_date: THU });
    expect(job(6105)).toMatchObject({ stage: "invoiced", technician_id: LEAVING });
    expect(job(6106)).toMatchObject({ technician_id: STAYING, date_before_board: DUE });
  });
  it("nobody is sent a notice for each ticket: no stage notice, no dispatch notice, nothing through notify", async () => {
    seed(theirs());
    await remove(LEAVING);
    expect(vi.mocked(afterTicketStage)).not.toHaveBeenCalled();
    expect(vi.mocked(afterTicketDispatch)).not.toHaveBeenCalled();
    expect(vi.mocked(notify)).not.toHaveBeenCalled();
  });
  it("the rest of a take-off still happens, quietly: the Timeline, the crew's lead, the follow-up closed", async () => {
    seed(theirs());
    await remove(LEAVING);
    expect((env.tables["service_job_events"] ?? []).map((e) => [e["by_name"], e["note"]])).toEqual([
      ["Ada Admin", "Date moved from Dec 3, 2026 to Dec 1, 2026"],
      ["Ada Admin", "Back to no date (it was Dec 4, 2026)"],
    ]);
    expect(vi.mocked(syncCrewLead).mock.calls.map((c) => [c[1], c[2]])).toEqual([
      [id(6101), null],
      [id(6102), null],
      [id(6103), null],
    ]);
    const closed = vi.mocked(syncFollowup).mock.calls.map((c) => c[0]);
    expect(closed).toHaveLength(3);
    for (const a of closed)
      expect(a).toMatchObject({ kind: "ticket", assigneeId: null, closing: false, quiet: true });
  });
  it("the answer says how many went back to Unassigned, and the screen says it", async () => {
    seed(theirs());
    expect(await remove(LEAVING)).toEqual({ id: LEAVING, tickets_unassigned: 3 });
    seed([ticket(6106, { technician_id: STAYING })]);
    expect(await remove(LEAVING)).toEqual({ id: LEAVING, tickets_unassigned: 0 });
    expect(updates()).toHaveLength(0);
    const page = flat(read("src/routes/admin.users.tsx"));
    expect(page).toContain("const n = r.tickets_unassigned;");
    expect(page).toContain(
      'n ? `User removed. ${n} of their tickets went back to Unassigned.` : "User removed",',
    );
  });
  it("a ticket in Recently deleted is taken off too, and is not counted", async () => {
    seed([ticket(6101, { date_before_board: DUE, deleted_at: "2026-11-29T12:00:00Z" })]);
    expect(await remove(LEAVING)).toEqual({ id: LEAVING, tickets_unassigned: 0 });
    expect(job(6101)).toMatchObject({ technician_id: null, scheduled_date: DUE });
  });
  it("as before: only an admin, never yourself, and then no ticket is touched", async () => {
    seed(theirs());
    await expect(remove(LEAVING, STAYING)).rejects.toThrow("Forbidden: admin access required");
    await expect(remove(ADMIN)).rejects.toThrow("You cannot delete your own account");
    expect(updates()).toHaveLength(0);
    expect(adminDelete).not.toHaveBeenCalled();
  });
  it("a ticket that cannot be taken off stops the removal: the person is not deleted", async () => {
    seed(theirs());
    const db = env.db as unknown as { from: (t: string) => unknown };
    const from = db.from.bind(db);
    let reads = 0;
    db.from = (t: string) => {
      // The read of what is kept for the first ticket fails.
      if (t === "service_jobs" && ++reads === 2)
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: { message: "the read failed" } }),
            }),
          }),
        };
      return from(t);
    };
    await expect(remove(LEAVING)).rejects.toThrow("the read failed");
    expect(adminDelete).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------------------------
describe("(b) what is kept ends with the visit: the database empties it", () => {
  const sql = read("supabase/migrations/20261130600000_ticket_board_date_fixes.sql");
  const code = flat(sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, ""));

  it("a trigger before a ticket's stage or technician is written", () => {
    expect(code).toContain(
      "create trigger service_jobs_board_date_ends before update of stage, technician_id on public.service_jobs for each row execute function public.service_jobs_board_date_ends();",
    );
    // Safe to run twice.
    expect(code).toContain(
      "drop trigger if exists service_jobs_board_date_ends on public.service_jobs;",
    );
    expect(code).toContain("create or replace function public.service_jobs_board_date_ends()");
  });
  it("empties both kept values when the ticket is not Open or Scheduled after the write, or was not before it", () => {
    // After: it is marked Done, Authorized, Invoiced or Closed. Before: it is reopened, so a
    // ticket finished before this trigger existed loses what it kept on its way back.
    expect(code).toContain(
      "if (new.date_before_board is not null or new.no_date_before_board is not null) and (new.stage not in ('open', 'scheduled') or old.stage not in ('open', 'scheduled') or new.technician_id is null) then new.date_before_board := null; new.no_date_before_board := null; end if; return new;",
    );
  });
  it("and when nobody has the ticket: the foreign key's own emptying of a technician leaves nothing kept", () => {
    expect(code).toContain("or new.technician_id is null) then");
  });
  it("it does not fight the site: the site keeps a date only on an Open or Scheduled ticket it gives to a technician", async () => {
    const { boardDateWrite } = await import("@/lib/ticket-board-date");
    // Kept only at a put-on: somebody has it after the write, and the stage stays on the board.
    const putOn = boardDateWrite(
      { stage: "open", technician_id: null, scheduled_date: DUE },
      { technician_id: STAYING, scheduled_date: THU },
    );
    expect(putOn).toEqual({ scheduled_date: THU, kept: DUE });
    // A finished ticket: the site keeps nothing, so the trigger and the site agree.
    for (const stage of ["done", "authorized", "invoiced", "closed"])
      expect(
        "kept" in
          boardDateWrite(
            { stage, technician_id: null, scheduled_date: DUE },
            { technician_id: STAYING, scheduled_date: THU },
          ),
      ).toBe(false);
    // A take-off: the site empties what was kept itself; the trigger finds nothing to do.
    expect(
      boardDateWrite(
        { stage: "scheduled", technician_id: STAYING, scheduled_date: THU, date_before_board: DUE },
        { technician_id: null, scheduled_date: THU },
      ).kept,
    ).toBeNull();
  });
  it("changes no policy or grant, replaces no other function and rewrites no ticket", () => {
    expect(code).not.toMatch(/create (or replace )?policy|\bgrant\b|\brevoke\b/i);
    expect(code.match(/create or replace function/gi)).toHaveLength(1);
    expect(code).not.toMatch(/\bupdate public\.|\binsert into\b|\bdelete from\b/i);
    expect(code).not.toMatch(/roof_care_/);
  });
  it("the site as it is published today is not disturbed: the column is optional and the trigger only empties", () => {
    expect(code).toContain(
      "alter table public.service_jobs add column if not exists no_date_before_board boolean;",
    );
    expect(code).not.toMatch(/:= (?!null)/);
    expect(code).not.toMatch(/raise /i);
  });
});
