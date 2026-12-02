/**
 * A finished inspection with no saved checklist is not a dead end (owner, Dec 2, 2026: asked
 * "what about an inspection that is set to done but no checklist was saved?" he said "go with 1
 * on the inspection set to done with no checklist saved." Choice 1: show the three buttons
 * anyway, with one line saying no checklist was saved, because the office can still move the
 * job on).
 *
 * Before: the box said "The checklist has not been saved on this ticket." and drew no button,
 * the Inspection section took "never saved" for "still saving", Create bid had nothing to
 * prefill from, and the server refused the repair ticket.
 *
 *  1. The rule: what the next-step box shows in its four states (lib/inspection-next-step.ts).
 *  2. What the repair ticket and the bid take from the inspection, with and without a checklist.
 *  3. The server: all three choices go through with no checklist, and every other refusal stays.
 *  4. The screen, read from its source.
 *
 * Every name, number and date below is made up.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const notify = vi.hoisted(() =>
  vi.fn<(ids: string[], msg: { kind: string; title: string }, sb: unknown) => Promise<number>>(
    async () => 1,
  ),
);
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  notify,
}));
vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/followups.server", () => ({ syncFollowup: vi.fn(async () => {}) }));

import {
  bidPrefillFromInspection,
  inspectionDoneTitle,
  inspectionFindings,
  officePreselect,
  repairTicketText,
  type Inspection,
} from "@/lib/inspection";
import { NO_CHECKLIST_LINE, checklistUnsent, nextStepBox } from "@/lib/inspection-next-step";
import {
  clearInspectionOutcome,
  createRepairFromInspection,
  linkBidToInspection,
  setInspectionOutcome,
} from "@/lib/service-inspection.functions";
import { TICKET_DATE_REQUIRED } from "@/lib/ticket-date";
import { doneTitle } from "@/lib/ticket-events.server";
import { isDuplicateAnswer } from "@/lib/ticket-duplicate";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const read = (p: string) => readFileSync(p, "utf8");

const saved: Inspection = {
  v: 1,
  items: [
    { id: "c1", label: "Seams", status: "issue", note: "open at the north wall" },
    { id: "c2", label: "Drains", status: "ok", note: "" },
  ],
  notes: "",
  recommend_repairs: false,
  saved_at: "2026-12-01T15:00:00Z",
  saved_by: "Ted Tech",
  inspected_on: null,
  grade: null,
};

// ── 1. The rule ───────────────────────────────────────────────────────────────────────────

describe("1. what the next-step box shows", () => {
  it("the line is one short, plain sentence pair: no dash, no arrow", () => {
    expect(NO_CHECKLIST_LINE).toBe(
      "No checklist was saved on this inspection. You can still choose what happens next.",
    );
    expect(NO_CHECKLIST_LINE).not.toMatch(/[—–→>]|->/);
  });
  it("not Done: it waits, no buttons and no line about the checklist, saved or not", () => {
    for (const stage of ["open", "scheduled"])
      for (const checklistSaved of [true, false])
        expect(nextStepBox({ stage, checklistSaved, outcome: null })).toEqual({
          waits: true,
          buttons: false,
          noChecklist: null,
          outcome: null,
        });
  });
  it("Done with a checklist: the three buttons and no line", () => {
    expect(nextStepBox({ stage: "done", checklistSaved: true, outcome: null })).toEqual({
      waits: false,
      buttons: true,
      noChecklist: null,
      outcome: null,
    });
  });
  it("Done with no checklist: the same three buttons, under the one line", () => {
    expect(nextStepBox({ stage: "done", checklistSaved: false, outcome: null })).toEqual({
      waits: false,
      buttons: true,
      noChecklist: NO_CHECKLIST_LINE,
      outcome: null,
    });
  });
  it("Done or later counts: authorized, invoiced and closed are offered the same", () => {
    for (const stage of ["done", "authorized", "invoiced", "closed"]) {
      const box = nextStepBox({ stage, checklistSaved: false, outcome: null });
      expect(box.buttons).toBe(true);
      expect(box.noChecklist).toBe(NO_CHECKLIST_LINE);
    }
  });
  it("an outcome already chosen: it is shown, and the buttons stay (the latest press wins)", () => {
    for (const outcome of ["repair_ticket", "bid", "none"] as const) {
      expect(nextStepBox({ stage: "done", checklistSaved: true, outcome })).toEqual({
        waits: false,
        buttons: true,
        noChecklist: null,
        outcome,
      });
      // With no checklist the line still stands above them.
      expect(nextStepBox({ stage: "done", checklistSaved: false, outcome })).toEqual({
        waits: false,
        buttons: true,
        noChecklist: NO_CHECKLIST_LINE,
        outcome,
      });
    }
  });
});

describe("1b. the buttons wait only for answers on their way", () => {
  const same = (a: { n: number }, b: { n: number }) => a.n === b.n;
  it("nothing touched: not waiting, whether or not a checklist was ever saved", () => {
    expect(checklistUnsent({ n: 1 }, { n: 1 }, same)).toBe(false);
  });
  it("an answer the server does not hold yet: waiting", () => {
    expect(checklistUnsent({ n: 2 }, { n: 1 }, same)).toBe(true);
  });
  it("the read has not started the draft: waiting", () => {
    expect(checklistUnsent(null, { n: 1 }, same)).toBe(true);
    expect(checklistUnsent({ n: 1 }, null, same)).toBe(true);
    expect(checklistUnsent(null, null, same)).toBe(true);
  });
  it("the hook says it without asking whether a record exists; the section hands it to the box", () => {
    const hook = read("src/components/service/inspection-draft.ts");
    expect(hook).toContain("unsent: checklistUnsent(draft, snapshot, sameDraft),");
    // `saved` keeps its meaning for the checklist's own "Save now" line.
    expect(hook).toContain(
      "saved: hasRecord && draft !== null && snapshot !== null && sameDraft(draft, snapshot),",
    );
    const section = read("src/components/service/inspection-section.tsx");
    expect(section).toContain("<OfficeActions job={job} data={draft.data} dirty={draft.unsent} />");
    expect(section).not.toContain("dirty={!draft.saved}");
  });
});

// ── 2. What the repair ticket and the bid take from the inspection ─────────────────────────

describe("2. the repair ticket's words, with and without a checklist", () => {
  it("with a checklist: the rows marked for repair, as before", () => {
    const text = repairTicketText(7301, inspectionFindings(saved, "Tired roof."));
    expect(text.description).toBe("From inspection #7301: Seams");
    expect(text.notes).toBe(
      [
        "Issues found on inspection #7301:",
        "- Seams: open at the north wall",
        "",
        "Inspection notes:",
        "Tired roof.",
      ].join("\n"),
    );
  });
  it("with a checklist, an older inspection's own notes still win over the closing notes", () => {
    const f = inspectionFindings({ ...saved, notes: " Its own notes " }, "Closing notes");
    expect(f).toEqual({ items: saved.items, notes: "Its own notes", checklist: true });
  });
  it("with no checklist and no notes: where it came from, and nothing made up", () => {
    for (const closing of [null, undefined, "", "   \n "]) {
      const f = inspectionFindings(null, closing);
      expect(f.items).toEqual([]);
      expect(f.checklist).toBe(false);
      const text = repairTicketText(7301, f);
      expect(text).toEqual({ description: "From inspection #7301", notes: "" });
    }
  });
  it("with no checklist, the ticket's closing notes are carried: they are the findings note", () => {
    const text = repairTicketText(7301, inspectionFindings(null, "Two open seams.\nCall first."));
    expect(text.description).toBe("From inspection #7301: Two open seams. Call first.");
    expect(text.notes).toBe("Inspection notes:\nTwo open seams.\nCall first.");
  });
  it("never prints undefined, null or an empty notes line", () => {
    for (const closing of [null, undefined, "", "  ", "Real words"]) {
      const text = repairTicketText(7301, inspectionFindings(null, closing));
      for (const s of [text.description, text.notes]) {
        expect(s).not.toMatch(/undefined|null/);
        expect(s).not.toMatch(/notes:\s*$/i);
        expect(s).not.toMatch(/:\s*$/);
      }
    }
  });
});

describe("2b. the bid's prefilled notes", () => {
  const src = {
    number: 7301,
    customer_name: "Northfield Storage",
    account_id: "7c3f8a4e-1b2d-4c5e-8f9a-0b1c2d3e4f5a",
    site_id: "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d",
    site_name: "Building B",
    site: {
      address1: "10 Example Rd",
      address2: null,
      city: "Sampleton",
      state: "KY",
      zip: "40000",
    },
  };
  it("with no checklist: the customer and the address as always, and the notes say so", () => {
    const pf = bidPrefillFromInspection(src, inspectionFindings(null, null));
    expect(pf).toEqual({
      pfName: "Building B — Northfield Storage",
      pfOwner: "Northfield Storage",
      pfAddr: "10 Example Rd",
      pfCity: "Sampleton",
      pfState: "KY",
      pfZip: "40000",
      pfAccount: src.account_id,
      pfSite: src.site_id,
      pfNotes: "From inspection #7301: no checklist was saved.",
    });
    // Never the sentence that says a checklist was filled in and found nothing.
    expect(pf.pfNotes).not.toContain("no issues recorded");
  });
  it("with no checklist but closing notes: the notes are those, and nothing else", () => {
    const pf = bidPrefillFromInspection(src, inspectionFindings(null, "Owner wants a price."));
    expect(pf.pfNotes).toBe("Inspection notes:\nOwner wants a price.");
  });
  it("with a checklist that found nothing: the sentence it always had", () => {
    const clean = {
      ...saved,
      items: [{ id: "c2", label: "Drains", status: "ok" as const, note: "" }],
    };
    expect(bidPrefillFromInspection(src, inspectionFindings(clean, null)).pfNotes).toBe(
      "From inspection #7301: no issues recorded.",
    );
    // A caller that does not say (the older shape) reads as a saved checklist.
    expect(bidPrefillFromInspection(src, { items: [], notes: "" }).pfNotes).toBe(
      "From inspection #7301: no issues recorded.",
    );
  });
  it("no value is ever the word undefined or null", () => {
    const pf = bidPrefillFromInspection(
      { ...src, account_id: null, site_id: null, site_name: null, site: null },
      inspectionFindings(null, null),
    );
    for (const v of Object.values(pf)) expect(String(v)).not.toMatch(/undefined|null/);
    expect(pf.pfName).toBe("Northfield Storage");
  });
});

describe("2c. the technician's recommendation line and the notices, with no checklist", () => {
  it("nothing recommended: no line and nothing highlighted", () => {
    expect(
      officePreselect({ recommend_repairs: false, recommend_new_roof: false }, "Ted Tech"),
    ).toEqual({ repair: false, bid: false, line: null });
  });
  it("the box reads the switches without a checklist", () => {
    const section = read("src/components/service/inspection-section.tsx");
    expect(section).toContain("recommend_repairs: ins?.recommend_repairs ?? false,");
  });
  it("the Done notice leaves the counts out when no checklist was saved", () => {
    expect(inspectionDoneTitle(7301, "Northfield Storage", null, false)).toBe(
      "Inspection #7301 Northfield Storage is done — ready for your review",
    );
    const title = doneTitle({
      id: "x",
      number: 7301,
      customer_name: "Northfield Storage",
      description: null,
      stage: "done",
      account_id: null,
      technician_id: null,
      created_by: null,
      deleted_at: null,
      service_type: "inspection",
      inspection: null,
      recommend_new_roof: false,
    } as never);
    expect(title).toBe("Inspection #7301 Northfield Storage is done — ready for your review");
    expect(title).not.toMatch(/issue|undefined|null/);
  });
});

// ── 3. The server ─────────────────────────────────────────────────────────────────────────

const JOB = "11111111-1111-4111-8111-111111111111";
const TECH = "22222222-2222-4222-8222-222222222222";
const MANAGER = "33333333-3333-4333-8333-333333333333";
const OFFICE = "44444444-4444-4444-8444-444444444444";
const SITE = "55555555-5555-4555-8555-555555555555";
const ACCOUNT = "66666666-6666-4666-8666-666666666666";
const BID = "77777777-7777-4777-8777-777777777777";
const profiles: Row[] = [
  {
    id: TECH,
    role: "user",
    access: ["service"],
    technician: true,
    full_name: "Ted Tech",
    email: "ted@example.test",
  },
  {
    id: MANAGER,
    role: "manager",
    access: [],
    technician: false,
    full_name: "Mo Manager",
    email: "mo@example.test",
  },
  {
    id: OFFICE,
    role: "user",
    access: ["service"],
    technician: false,
    full_name: "Olive Office",
    email: "olive@example.test",
  },
];
/** A finished inspection the office set to Done by hand: no checklist was ever saved on it. */
const job = (over: Row = {}): Row => ({
  id: JOB,
  number: 7301,
  customer_name: "Northfield Storage",
  description: "Yearly inspection",
  service_type: "inspection",
  technician_id: TECH,
  stage: "done",
  field_status: null,
  scheduled_date: "2026-12-01",
  inspection: null,
  closing_notes: null,
  recommend_new_roof: false,
  account_id: ACCOUNT,
  site_id: SITE,
  contact_id: null,
  site_name: "Building B",
  site_address: "10 Example Rd",
  labor_rate_kind: "standard",
  po_number: null,
  deleted_at: null,
  created_at: "2026-11-20T15:00:00Z",
  from_job_id: null,
  from_opportunity_id: null,
  roof_care_visit_id: null,
  inspection_outcome: null,
  inspection_outcome_at: null,
  inspection_outcome_by: null,
  ...over,
});
type Fn = (a: { data: Row; context: unknown }) => Promise<unknown>;
let env: ReturnType<typeof fakeSupabase>;
const seed = (jobs: Row[], extra: Record<string, Row[]> = {}) => {
  env = fakeSupabase({ profiles, service_job_events: [], service_jobs: jobs, ...extra });
};
const call = <T>(fn: unknown, data: Row, userId: string) =>
  (fn as Fn)({ data, context: { supabase: env.db, userId } }) as Promise<T>;
const madeFrom = () => env.tables["service_jobs"]!.filter((j) => j["from_job_id"] === JOB);
const REQ = { id: JOB, service_type: "repair", scheduled_date: "2026-12-09" };

beforeEach(() => {
  notify.mockClear();
});

describe("3a. Create repair ticket with no saved checklist", () => {
  it("is made: Open, linked back, for the same customer and property, and the outcome is recorded", async () => {
    seed([job()]);
    const made = await call<{ id: string; existing: boolean }>(
      createRepairFromInspection,
      REQ,
      MANAGER,
    );
    expect(made.existing).toBe(false);
    expect(madeFrom()).toHaveLength(1);
    expect(madeFrom()[0]).toMatchObject({
      id: made.id,
      stage: "open",
      service_type: "repair",
      scheduled_date: "2026-12-09",
      account_id: ACCOUNT,
      site_id: SITE,
      customer_name: "Northfield Storage",
      // Where it came from, and nothing invented.
      description: "From inspection #7301",
      notes: null,
    });
    expect(env.tables["service_jobs"]![0]).toMatchObject({
      inspection_outcome: "repair_ticket",
      inspection_outcome_by: MANAGER,
    });
    // The inspection itself is as it was: still no checklist on it.
    expect(env.tables["service_jobs"]![0]!["inspection"]).toBeNull();
  });
  it("carries the ticket's closing notes when it has some", async () => {
    seed([job({ closing_notes: "Soft spot by the hatch." })]);
    await call(createRepairFromInspection, REQ, MANAGER);
    expect(madeFrom()[0]).toMatchObject({
      description: "From inspection #7301: Soft spot by the hatch.",
      notes: "Inspection notes:\nSoft spot by the hatch.",
    });
  });
  it("the activity line counts nothing, and no line says undefined or null", async () => {
    seed([job()]);
    await call(createRepairFromInspection, REQ, MANAGER);
    const notes = env.tables["service_job_events"]!.map((e) => String(e["note"] ?? ""));
    expect(notes.some((n) => /^Repair ticket #.* created from this inspection$/.test(n))).toBe(
      true,
    );
    for (const n of notes) expect(n).not.toMatch(/\d+ issues?\b|checklist/i);
    for (const n of notes.filter((x) => !x.startsWith("Repair ticket #")))
      expect(n).not.toMatch(/undefined|null/);
  });
  it("one repair ticket per inspection: a second press returns the first", async () => {
    seed([job()]);
    const first = await call<{ id: string }>(createRepairFromInspection, REQ, MANAGER);
    const second = await call<{ id: string; existing: boolean }>(
      createRepairFromInspection,
      REQ,
      MANAGER,
    );
    expect(second).toMatchObject({ id: first.id, existing: true });
    expect(madeFrom()).toHaveLength(1);
  });
  it("still refuses: not Done, not an inspection, not a manager, no date", async () => {
    seed([job({ stage: "scheduled" })]);
    await expect(call(createRepairFromInspection, REQ, MANAGER)).rejects.toThrow(
      "The inspection is not done yet; mark it Done first",
    );
    seed([job({ service_type: "repair" })]);
    await expect(call(createRepairFromInspection, REQ, MANAGER)).rejects.toThrow(
      "This ticket is not an inspection",
    );
    seed([job()]);
    for (const who of [OFFICE, TECH])
      await expect(call(createRepairFromInspection, REQ, who)).rejects.toThrow(
        "Only a manager creates a repair ticket",
      );
    // Every ticket has a date (owner, Oct 1): the repair ticket's is still asked for.
    // What it takes refuses a missing date first; the handler's own check stands behind it.
    await expect(
      Promise.resolve().then(() =>
        call(createRepairFromInspection, { ...REQ, scheduled_date: "" }, MANAGER),
      ),
    ).rejects.toThrow();
    expect(read("src/lib/service-inspection.functions.ts")).toContain(
      "const dateProblem = ticketDateProblem({ scheduled_date: data.scheduled_date });",
    );
    expect(TICKET_DATE_REQUIRED).toContain("every ticket needs a follow-up date");
    expect(madeFrom()).toHaveLength(0);
    expect(env.tables["service_jobs"]![0]!["inspection_outcome"]).toBeNull();
  });
  it("still asks about the same ticket made in the last 24 hours, and makes nothing until the yes", async () => {
    const recent = {
      ...job({
        id: "88888888-8888-4888-8888-888888888888",
        number: 7300,
        service_type: "repair",
        stage: "open",
        created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      }),
    };
    seed([job(), recent]);
    const asked = await call<unknown>(createRepairFromInspection, REQ, MANAGER);
    expect(isDuplicateAnswer(asked)).toBe(true);
    expect(madeFrom()).toHaveLength(0);
    expect(env.tables["service_jobs"]![0]!["inspection_outcome"]).toBeNull();
    expect(env.writes).toEqual([]);
    const made = await call<{ id: string; existing: boolean }>(
      createRepairFromInspection,
      { ...REQ, confirm_duplicate: true },
      MANAGER,
    );
    expect(made.existing).toBe(false);
    expect(madeFrom()).toHaveLength(1);
    // The yes is one line on the new ticket's activity.
    expect(
      env.tables["service_job_events"]!.some(
        (e) => e["service_job_id"] === made.id && e["kind"] === "note",
      ),
    ).toBe(true);
  });
});

describe("3b. No action needed, and taking it back, with no saved checklist", () => {
  it("a manager records it; the office and a technician are refused as before", async () => {
    seed([job()]);
    await expect(call(setInspectionOutcome, { id: JOB, outcome: "none" }, OFFICE)).rejects.toThrow(
      "Only a manager or an admin marks an inspection “No action needed”",
    );
    await expect(call(setInspectionOutcome, { id: JOB, outcome: "none" }, TECH)).rejects.toThrow(
      "Only the office or a manager records the inspection's outcome",
    );
    const rec = await call<{ outcome: string; by: string | null }>(
      setInspectionOutcome,
      { id: JOB, outcome: "none" },
      MANAGER,
    );
    expect(rec).toMatchObject({ outcome: "none", by: "Mo Manager" });
    expect(env.tables["service_jobs"]![0]).toMatchObject({ inspection_outcome: "none" });
    expect(env.tables["service_job_events"]![0]).toMatchObject({
      note: "Inspection outcome: no action needed",
    });
  });
  it("not Done is still refused", async () => {
    seed([job({ stage: "open" })]);
    await expect(call(setInspectionOutcome, { id: JOB, outcome: "none" }, MANAGER)).rejects.toThrow(
      "The inspection is not done yet; mark it Done first",
    );
  });
  it("it is taken back by a manager, and only while it is what was chosen", async () => {
    seed([job({ inspection_outcome: "none", inspection_outcome_by: MANAGER })]);
    await expect(call(clearInspectionOutcome, { id: JOB }, OFFICE)).rejects.toThrow(
      "Only a manager or an admin",
    );
    expect(await call(clearInspectionOutcome, { id: JOB }, MANAGER)).toEqual({ cleared: true });
    expect(env.tables["service_jobs"]![0]!["inspection_outcome"]).toBeNull();
    await expect(call(clearInspectionOutcome, { id: JOB }, MANAGER)).rejects.toThrow(
      "Nothing to take back",
    );
  });
});

describe("3c. Create bid with no saved checklist: the estimator's first save links it", () => {
  const bid = (over: Row = {}): Row => ({
    id: BID,
    name: "Building B reroof",
    from_job_id: null,
    opportunity_id: null,
    deleted_at: null,
    ...over,
  });
  it("links the bid and records the outcome", async () => {
    seed([job()], { bids: [bid()] });
    expect(
      await call(linkBidToInspection, { inspectionId: JOB, bidId: BID }, OFFICE),
    ).toMatchObject({ linked: true });
    expect(env.tables["bids"]![0]!["from_job_id"]).toBe(JOB);
    expect(env.tables["service_jobs"]![0]).toMatchObject({ inspection_outcome: "bid" });
    expect(env.tables["service_job_events"]![0]).toMatchObject({
      note: 'Bid "Building B reroof" started from this inspection',
    });
  });
  it("still refuses: not Done, a technician, a bid linked to another inspection", async () => {
    seed([job({ stage: "scheduled" })], { bids: [bid()] });
    await expect(
      call(linkBidToInspection, { inspectionId: JOB, bidId: BID }, OFFICE),
    ).rejects.toThrow("The inspection is not done yet; mark it Done first");
    seed([job()], { bids: [bid()] });
    await expect(
      call(linkBidToInspection, { inspectionId: JOB, bidId: BID }, TECH),
    ).rejects.toThrow("Only the office or a manager starts a bid from an inspection");
    seed([job()], { bids: [bid({ from_job_id: "99999999-9999-4999-8999-999999999999" })] });
    await expect(
      call(linkBidToInspection, { inspectionId: JOB, bidId: BID }, OFFICE),
    ).rejects.toThrow("This bid is already linked to another inspection");
  });
});

describe("3d. the server's source: only the checklist refusal is gone", () => {
  const fn = read("src/lib/service-inspection.functions.ts");
  const body = (name: string) => {
    const head = `export const ${name} = createServerFn(`;
    const start = fn.indexOf(head);
    expect(start).toBeGreaterThan(-1);
    const next = fn.indexOf("createServerFn(", start + head.length);
    return fn.slice(start, next === -1 ? undefined : next);
  };
  it("no function behind the three buttons refuses for a checklist that was not saved", () => {
    expect(fn).not.toContain("checklist has not been saved");
    for (const name of [
      "createRepairFromInspection",
      "setInspectionOutcome",
      "clearInspectionOutcome",
      "linkBidToInspection",
    ]) {
      const b = body(name);
      expect(b).not.toMatch(/if \(!ins\b[^)]*\) throw/);
      expect(b).not.toMatch(/throw new Error\([^)]*checklist/i);
    }
  });
  it("Create repair ticket keeps every other rule, in the order it had", () => {
    const b = body("createRepairFromInspection");
    const at = (s: string) => {
      const i = b.indexOf(s);
      expect(i, s).toBeGreaterThan(-1);
      return i;
    };
    const order = [
      at('throw new Error("Only a manager creates a repair ticket");'),
      at(
        'if (job.service_type !== "inspection") throw new Error("This ticket is not an inspection");',
      ),
      at("if (already) return { ...already, existing: true };"),
      at('throw new Error("The inspection is not done yet; mark it Done first");'),
      at("if (dateProblem) throw new Error(dateProblem);"),
      at("inspectionFindings(parseInspection(job.inspection), job.closing_notes),"),
      at("const same = await duplicateTicketAsk("),
      at("if (same.stop) return same.stop;"),
      at(".insert({"),
      at("await noteMadeAnyway(sb, row.id, same.found, { id: context.userId, name: nameOf(p) });"),
      at('await recordOutcome(sb, job.id, "repair_ticket", context.userId, nameOf(p));'),
    ];
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });
  it("the other two keep theirs", () => {
    const set = body("setInspectionOutcome");
    expect(set).toContain(
      'throw new Error("Only the office or a manager records the inspection\'s outcome");',
    );
    expect(set).toContain(
      'if (data.outcome === "none" && !managesTickets(p)) throw new Error(NO_ACTION_MANAGERS_ONLY);',
    );
    expect(set).toContain("if (!inspectionComplete(job.stage))");
    const clear = body("clearInspectionOutcome");
    expect(clear).toContain("if (!managesTickets(p)) throw new Error(NO_ACTION_MANAGERS_ONLY);");
    expect(clear).toContain('if (job.inspection_outcome !== "none")');
    const link = body("linkBidToInspection");
    expect(link).toContain("if (!inspectionComplete(job.stage))");
    expect(link).toContain("if (!dispatchesTickets(p))");
  });
  it("a Roof Care plan inspection cannot get here: the database will not set it Done with rows unanswered", () => {
    const sql = read("supabase/migrations/20261124100000_roof_care_checklist_answers.sql");
    expect(sql).toContain("before update of stage on public.service_jobs");
    expect(sql).toContain("if new.roof_care_visit_id is null");
    expect(sql).toContain("raise exception 'Not answered yet on the checklist: %.");
  });
});

// ── 4. The screen ─────────────────────────────────────────────────────────────────────────

describe("4. the box on the screen", () => {
  const section = read("src/components/service/inspection-section.tsx");
  const actions = section.slice(
    section.indexOf("function OfficeActions("),
    section.indexOf("/** Is the office still owed an answer"),
  );
  it("asks the one rule, with whether a checklist is saved", () => {
    expect(actions).toMatch(
      /const box = nextStepBox\(\{\s*stage: job\.stage,\s*checklistSaved: ins !== null,\s*outcome: outcome\?\.outcome \?\? null,\s*\}\);/,
    );
  });
  it("the dead end is gone: no branch stops at the checklist, and its old sentence is not said here", () => {
    expect(actions).not.toContain(") : !ins ? (");
    expect(actions).not.toContain("The checklist has not been saved on this ticket.");
    // Two branches only: it waits for Done, or it draws the choices.
    expect(actions).toMatch(/\{box\.waits \? \(\s*<p className="text-muted-foreground">/);
  });
  it("the no-checklist line stands above the three buttons, in the branch that draws them", () => {
    const waits = actions.indexOf("{box.waits ? (");
    const line = actions.indexOf('data-line="no-checklist"');
    const repair = actions.indexOf('data-action="create-repair-ticket"');
    const bid = actions.indexOf('data-action="create-bid"');
    const none = actions.indexOf('data-action="no-action-needed"');
    expect(waits).toBeGreaterThan(-1);
    expect(line).toBeGreaterThan(waits);
    expect(repair).toBeGreaterThan(line);
    expect(bid).toBeGreaterThan(repair);
    expect(none).toBeGreaterThan(bid);
    expect(actions.slice(line - 120, line + 80)).toMatch(
      /\{box\.noChecklist && \(\s*<p className="[^"]*" data-line="no-checklist">\s*\{box\.noChecklist\}/,
    );
    // The line is drawn once, and the buttons once each (Create bid twice: live and waiting).
    expect(actions.match(/data-line="no-checklist"/g)).toHaveLength(1);
    expect(actions.match(/data-action="create-repair-ticket"/g)).toHaveLength(1);
    expect(actions.match(/data-action="no-action-needed"/g)).toHaveLength(1);
    expect(actions.match(/data-action="create-bid"/g)).toHaveLength(2);
  });
  it("Create bid is a live link without a checklist: the prefill no longer needs one", () => {
    expect(actions).toMatch(
      /const bidPrefill = bidPrefillFromInspection\(\s*\{[\s\S]{0,260}\},[\s\S]{0,400}inspectionFindings\(ins, job\.closing_notes\),\s*\);/,
    );
    expect(actions).not.toContain("const bidPrefill = ins");
    expect(actions).not.toContain("!bidPrefill");
    expect(actions).toContain("search={{ ...bidPrefill, inspection: job.id }}");
  });
  it("no button is turned off for a missing checklist", () => {
    const disabled = [...actions.matchAll(/disabled=\{([^}]*)\}/g)].map((m) => m[1]!);
    expect(disabled.length).toBeGreaterThan(0);
    for (const d of disabled) expect(d).not.toMatch(/\bins\b|noChecklist|checklistSaved/);
  });
  it("not Done still says the choices come with Done, and no more", () => {
    const waits = actions.indexOf("{box.waits ? (");
    const other = actions.indexOf(") : (", waits);
    const said = actions.slice(waits, other).replace(/\s+/g, " ");
    expect(said).toContain(
      "When the ticket is Done, a repair ticket or a bid can be started from it — or neither.",
    );
    expect(said).not.toContain("data-action=");
  });
  it("the banner under the title never asked about the checklist, and draws the same box", () => {
    const banner = section.slice(section.indexOf("export function InspectionNextStep("));
    expect(banner).toContain(
      'job.service_type === "inspection" && officeOrAdmin && inspectionComplete(job.stage);',
    );
    expect(banner).toContain("<OfficeActions job={job} data={q.data} dirty={false} />");
    expect(banner.slice(0, banner.indexOf("export function FromInspectionNote("))).not.toMatch(
      /q\.data\.inspection\b/,
    );
  });
  it("the checklist's own words are as they were", () => {
    // The section's header for a ticket with no checklist, and the technician's close-out check.
    expect(section).toContain(
      'summary={saved ? inspectionSummary(visibleChecklist(saved.items)) : "not started"}',
    );
    expect(read("src/lib/closeout-check.ts")).toContain("The checklist is not saved yet");
  });
});
