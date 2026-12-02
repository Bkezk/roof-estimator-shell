/**
 * The inspection's outcome after its repair ticket is deleted (owner, Dec 2, 2026: "also check
 * for other dead ends like this and stop workflows in their tracks", then "17. go").
 *
 * Deleting the repair ticket made from an inspection left "Outcome: Repair ticket" on the
 * inspection, and its "what happens next?" banner never came back. For a deleted BID the
 * outcome was already cleared (Nov 10). Now deleting the ticket clears it the same way, and
 * restoring the ticket puts it back the same way.
 *
 * Three parts: the rule (lib/inspection-outcome-follows.ts), deleting and restoring against a
 * stand-in database, and a reading of the source. On the code before, the rule file is not
 * there and deleteServiceJob touched nothing on the inspection.
 *
 * Every name and number below is made up.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/ticket-events.server", () => ({
  afterTicketStage: vi.fn(async () => {}),
  afterTicketDispatch: vi.fn(async () => {}),
}));
vi.mock("@/lib/followups.server", () => ({ syncFollowup: vi.fn(async () => "closed") }));
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  notify: vi.fn(async () => 0),
}));
vi.mock("@/lib/service-crew.server", () => ({
  syncCrewLead: vi.fn(async () => {}),
  writeCrew: vi.fn(async () => 0),
  readCrew: vi.fn(async () => []),
}));

import {
  outcomeAfterDelete,
  outcomeAfterRestore,
  repairDeletedNote,
  repairRestoredNote,
} from "@/lib/inspection-outcome-follows";
import { deleteServiceJob, restoreServiceJob } from "@/lib/service.functions";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

describe("the rule, for a bid and for a repair ticket alike", () => {
  const none = { bid: false, repair_ticket: false };
  it("the last one deleted: the outcome is cleared, so the inspection asks again", () => {
    expect(outcomeAfterDelete("repair_ticket", "repair_ticket", none)).toBeNull();
    expect(outcomeAfterDelete("bid", "bid", none)).toBeNull();
  });
  it("the other kind also came of the inspection: the outcome falls back to it", () => {
    expect(
      outcomeAfterDelete("repair_ticket", "repair_ticket", { bid: true, repair_ticket: false }),
    ).toBe("bid");
    expect(outcomeAfterDelete("bid", "bid", { bid: false, repair_ticket: true })).toBe(
      "repair_ticket",
    );
  });
  it("another live one of its kind is left: nothing changes", () => {
    expect(
      outcomeAfterDelete("repair_ticket", "repair_ticket", { bid: false, repair_ticket: true }),
    ).toBeUndefined();
    expect(outcomeAfterDelete("bid", "bid", { bid: true, repair_ticket: false })).toBeUndefined();
  });
  it("the outcome names something else: nothing changes", () => {
    for (const outcome of ["bid", "none", null, undefined])
      expect(outcomeAfterDelete("repair_ticket", outcome, none)).toBeUndefined();
    for (const outcome of ["repair_ticket", "none", null])
      expect(outcomeAfterDelete("bid", outcome, none)).toBeUndefined();
  });
  it("restored: recorded again only with no outcome, a live one, and the inspection complete", () => {
    expect(outcomeAfterRestore(null, { live: true, complete: true })).toBe(true);
    expect(outcomeAfterRestore("none", { live: true, complete: true })).toBe(false);
    expect(outcomeAfterRestore("bid", { live: true, complete: true })).toBe(false);
    expect(outcomeAfterRestore(null, { live: false, complete: true })).toBe(false);
    expect(outcomeAfterRestore(null, { live: true, complete: false })).toBe(false);
  });
  it("the Timeline's words", () => {
    expect(repairDeletedNote(7070)).toBe(
      "Repair ticket #7070 was deleted. This inspection has no repair ticket now.",
    );
    expect(repairRestoredNote(7070)).toBe(
      "Repair ticket #7070 was restored. It was made from this inspection.",
    );
  });
});

const INSPECTION = "11111111-1111-4111-8111-111111111111";
const REPAIR = "11111111-1111-4111-8111-222222222222";
const OTHER = "11111111-1111-4111-8111-333333333333";
const MANAGER = "33333333-3333-4333-8333-333333333333";
const CHOSEN_AT = "2026-11-28T15:00:00.000Z";

const ticket = (id: string, number: number, over: Row = {}): Row => ({
  id,
  number,
  customer_name: "Pine Ridge Storage",
  service_type: "repair",
  technician_id: null,
  stage: "open",
  field_status: null,
  scheduled_date: "2026-12-04",
  account_id: null,
  site_id: null,
  description: "Seam at the north parapet",
  from_job_id: null,
  from_opportunity_id: null,
  deleted_at: null,
  inspection_outcome: null,
  inspection_outcome_at: null,
  inspection_outcome_by: null,
  updated_by_name: null,
  ...over,
});
const inspection = (over: Row = {}): Row =>
  ticket(INSPECTION, 7060, {
    service_type: "inspection",
    stage: "done",
    inspection_outcome: "repair_ticket",
    inspection_outcome_at: CHOSEN_AT,
    inspection_outcome_by: MANAGER,
    ...over,
  });
const repair = (over: Row = {}): Row => ticket(REPAIR, 7070, { from_job_id: INSPECTION, ...over });

let env: ReturnType<typeof fakeSupabase>;
function setup(tables: Record<string, Row[]>) {
  env = fakeSupabase({
    profiles: [
      {
        id: MANAGER,
        role: "manager",
        access: [],
        technician: false,
        full_name: "Mo Manager",
        email: "mo@example.test",
      },
    ],
    service_jobs: [],
    service_job_events: [],
    service_tech_clock: [],
    service_time_entries: [],
    invoices: [],
    bids: [],
    ...tables,
  });
}
const call = (fn: unknown, id: string) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<void>)({
    data: { id },
    context: { supabase: env.db, userId: MANAGER },
  });
const row = (id: string) => env.tables["service_jobs"]!.find((j) => j["id"] === id)!;
const notes = (id: string) =>
  env.tables["service_job_events"]!.filter((e) => e["service_job_id"] === id).map((e) => e["note"]);
const inspectionWrites = () =>
  env.writes.filter((w) => w.table === "service_jobs" && w.filters.includes(`eq id=${INSPECTION}`));

describe("deleting the repair ticket made from an inspection", () => {
  it("clears the outcome, so the inspection asks what happens next again", async () => {
    setup({ service_jobs: [inspection(), repair()] });
    await call(deleteServiceJob, REPAIR);
    expect(row(REPAIR)["deleted_at"]).toBeTruthy();
    expect(row(INSPECTION)).toMatchObject({
      inspection_outcome: null,
      inspection_outcome_at: null,
      inspection_outcome_by: null,
    });
    expect(notes(INSPECTION)).toEqual([repairDeletedNote(7070)]);
  });
  it("a live bid also came of the inspection: the outcome falls back to Bid", async () => {
    setup({
      service_jobs: [inspection(), repair()],
      bids: [{ id: "b1", name: "Option A", from_job_id: INSPECTION, deleted_at: null }],
    });
    await call(deleteServiceJob, REPAIR);
    expect(row(INSPECTION)["inspection_outcome"]).toBe("bid");
    expect(row(INSPECTION)["inspection_outcome_at"]).toBeTruthy();
    expect(notes(INSPECTION)).toEqual([repairDeletedNote(7070)]);
  });
  it("a deleted bid does not count as one", async () => {
    setup({
      service_jobs: [inspection(), repair()],
      bids: [
        { id: "b1", name: "Option A", from_job_id: INSPECTION, deleted_at: "2026-11-30T00:00:00Z" },
      ],
    });
    await call(deleteServiceJob, REPAIR);
    expect(row(INSPECTION)["inspection_outcome"]).toBeNull();
  });
  it("the outcome was something else (a bid, No action needed): the inspection is not touched", async () => {
    for (const inspection_outcome of ["bid", "none", null]) {
      setup({ service_jobs: [inspection({ inspection_outcome }), repair()] });
      await call(deleteServiceJob, REPAIR);
      expect(row(INSPECTION)["inspection_outcome"]).toBe(inspection_outcome);
      expect(inspectionWrites()).toEqual([]);
      expect(notes(INSPECTION)).toEqual([]);
    }
  });
  it("another live repair ticket of the inspection is left: the outcome stays", async () => {
    setup({
      service_jobs: [
        inspection(),
        repair(),
        ticket(OTHER, 7071, { from_job_id: INSPECTION, created_at: "2026-11-29T00:00:00Z" }),
      ],
    });
    await call(deleteServiceJob, REPAIR);
    expect(row(INSPECTION)["inspection_outcome"]).toBe("repair_ticket");
    expect(inspectionWrites()).toEqual([]);
  });
  it("the inspection itself is deleted, or the source is not an inspection: left alone", async () => {
    for (const over of [{ deleted_at: "2026-11-30T00:00:00Z" }, { service_type: "repair" }]) {
      setup({ service_jobs: [inspection(over), repair()] });
      await call(deleteServiceJob, REPAIR);
      expect(row(INSPECTION)["inspection_outcome"]).toBe("repair_ticket");
      expect(inspectionWrites()).toEqual([]);
    }
  });
  it("a ticket that came of no inspection asks nothing", async () => {
    setup({ service_jobs: [inspection(), repair({ from_job_id: null })] });
    await call(deleteServiceJob, REPAIR);
    expect(row(REPAIR)["deleted_at"]).toBeTruthy();
    expect(row(INSPECTION)["inspection_outcome"]).toBe("repair_ticket");
    expect(notes(INSPECTION)).toEqual([]);
  });
});

describe("restoring it", () => {
  const deleted = () => repair({ deleted_at: "2026-12-01T18:00:00Z" });
  it("puts the outcome back when the inspection has none", async () => {
    setup({ service_jobs: [inspection({ inspection_outcome: null }), deleted()] });
    await call(restoreServiceJob, REPAIR);
    expect(row(REPAIR)["deleted_at"]).toBeNull();
    expect(row(INSPECTION)).toMatchObject({
      inspection_outcome: "repair_ticket",
      inspection_outcome_by: MANAGER,
    });
    expect(row(INSPECTION)["inspection_outcome_at"]).toBeTruthy();
    expect(notes(INSPECTION)).toEqual([repairRestoredNote(7070)]);
  });
  it("does not write over a choice made since", async () => {
    for (const inspection_outcome of ["none", "bid"]) {
      setup({ service_jobs: [inspection({ inspection_outcome }), deleted()] });
      await call(restoreServiceJob, REPAIR);
      expect(row(INSPECTION)["inspection_outcome"]).toBe(inspection_outcome);
      expect(inspectionWrites()).toEqual([]);
    }
  });
  it("an inspection that was reopened since is not given an outcome", async () => {
    setup({
      service_jobs: [inspection({ inspection_outcome: null, stage: "scheduled" }), deleted()],
    });
    await call(restoreServiceJob, REPAIR);
    expect(row(INSPECTION)["inspection_outcome"]).toBeNull();
  });
  it("delete, then restore: the inspection is as it was", async () => {
    setup({ service_jobs: [inspection(), repair()] });
    await call(deleteServiceJob, REPAIR);
    expect(row(INSPECTION)["inspection_outcome"]).toBeNull();
    await call(restoreServiceJob, REPAIR);
    expect(row(INSPECTION)["inspection_outcome"]).toBe("repair_ticket");
    expect(notes(INSPECTION)).toEqual([repairDeletedNote(7070), repairRestoredNote(7070)]);
  });
});

describe("the source", () => {
  const svc = flat(read("src/lib/service.functions.ts"));
  it("deleteServiceJob and restoreServiceJob ask for a ticket that has an inspection", () => {
    const del = svc.slice(
      svc.indexOf("export const deleteServiceJob"),
      svc.indexOf("export const restoreServiceJob"),
    );
    expect(del).toContain("if (row.from_job_id) await inspectionFollows(context, row, true);");
    const back = svc.slice(
      svc.indexOf("export const restoreServiceJob"),
      svc.indexOf("export const listDeletedServiceJobs"),
    );
    expect(back).toContain("if (row.from_job_id) await inspectionFollows(context, row, false);");
    expect(back).toContain(
      "await syncInspectionOutcomeAfterRepairChange(ctx, row.from_job_id, { number: row.number, deleted, });",
    );
  });
  it("when the inspection could not follow, the message says first what did happen", async () => {
    setup({ service_jobs: [inspection(), repair()] });
    // The inspection's Timeline refuses its row.
    const db = env.db as unknown as { from: (t: string) => Record<string, unknown> };
    const realFrom = db.from;
    db.from = (t: string) => {
      const b = realFrom(t) as Record<string, unknown> & {
        then: (res: (v: unknown) => unknown) => Promise<unknown>;
      };
      if (t === "service_job_events")
        b.then = (res) => Promise.resolve({ data: null, error: { message: "no room" } }).then(res);
      return b;
    };
    await expect(call(deleteServiceJob, REPAIR)).rejects.toThrow(
      "Ticket #7070 was deleted, but the inspection it was made from was not updated: no room",
    );
    expect(row(REPAIR)["deleted_at"]).toBeTruthy();
  });
  it("the bid's own path is as it was", () => {
    const bids = flat(read("src/lib/bids.functions.ts"));
    expect(bids).toContain(
      "if (gone.from_job_id) await syncInspectionOutcomeAfterBidChange(context, gone.from_job_id, { bidName: gone.name, deleted: true, });",
    );
  });
  it("the write on the inspection only lands while it still says Repair ticket", () => {
    const fn = flat(read("src/lib/service-inspection.functions.ts"));
    const sync = fn.slice(
      fn.indexOf("export async function syncInspectionOutcomeAfterRepairChange"),
    );
    expect(sync).toContain('.eq("inspection_outcome", "repair_ticket")');
    expect(sync).toContain('outcomeAfterDelete("repair_ticket", job.inspection_outcome, {');
  });
});
