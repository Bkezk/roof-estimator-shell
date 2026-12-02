/**
 * Who an opportunity can be given to (owner, Dec 2, 2026, of the audit's dead ends: "19. go but
 * it should be technicians only not others who have a tech check with other roles").
 *
 * Before: the Assignee box and Work Overview's Assign offered every user, and the server took
 * anyone, so an opportunity could sit with a technician-only login who cannot see it.
 *
 * Three parts: the rule (lib/opportunity-assignee.ts), the real server functions against the
 * in-memory stand-in (src/test/fake-supabase.ts), and a reading of the screens.
 *
 * Every name below is made up.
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

import { isFieldOnly } from "@/lib/access";
import {
  assignOpportunity,
  listAssigneeOptions,
  saveOpportunity,
  setOpportunityAssignee,
} from "@/lib/opportunities.functions";
import {
  assigneeFieldOnlyProblem,
  fieldOnlyIdsOf,
  opportunityAssignees,
  technicianNotAssignable,
} from "@/lib/opportunity-assignee";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const flat = (p: string) => readFileSync(p, "utf8").replace(/\s+/g, " ");

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const MANAGER_TECH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const OFFICE_TECH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const SALES = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";
const TECH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5";
const TECH_2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6";
const OPP = "11111111-1111-4111-8111-111111111111";
const OPP_FREE = "22222222-2222-4222-8222-222222222222";
const OPP_WITH_TECH = "33333333-3333-4333-8333-333333333333";
const ACC = "55555555-5555-4555-8555-555555555555";
const SITE = "66666666-6666-4666-8666-666666666666";

const person = (id: string, name: string, over: Row): Row => ({
  id,
  role: "user",
  access: [],
  technician: false,
  full_name: name,
  email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.com`,
  ...over,
});
const PEOPLE = [
  person(ADMIN, "Ada Admin", { role: "admin", technician: true }),
  person(MANAGER_TECH, "Mo Manager", { role: "manager", technician: true }),
  // Office, also ticked Technician: on the board, and still office.
  person(OFFICE_TECH, "Olive Office", { access: ["service", "customers"], technician: true }),
  person(SALES, "Sal Sales", { access: ["customers", "estimate"] }),
  // The two technician-only logins: Service, and Service with Inventory.
  person(TECH, "Tom Tech", { access: ["service"], technician: true }),
  person(TECH_2, "Tess Tech", { access: ["service", "inventory"], technician: true }),
];

const opp = (over: Row): Row => ({
  title: "Reroof gym",
  account_id: ACC,
  site_id: SITE,
  bid_id: null,
  assignee_id: SALES,
  status: "open",
  expected_close: "2026-12-20",
  deleted_at: null,
  created_at: "2026-12-01T12:00:00Z",
  updated_at: "2026-12-01T12:00:00Z",
  ...over,
});

let env: ReturnType<typeof fakeSupabase>;
beforeEach(() => {
  env = fakeSupabase({
    profiles: PEOPLE.map((p) => ({ ...p })),
    crm_opportunities: [
      opp({ id: OPP }),
      opp({ id: OPP_FREE, assignee_id: null }),
      opp({ id: OPP_WITH_TECH, assignee_id: TECH }),
    ],
    crm_followups: [],
    crm_contact_log: [],
    crm_accounts: [{ id: ACC, name: "Made Up Schools", phone: "606-555-0100", deleted_at: null }],
    crm_sites: [{ id: SITE, account_id: ACC, name: "Gym", deleted_at: null }],
    bids: [],
    service_jobs: [],
    tasks: [],
    crm_settings: [
      {
        id: 1,
        opportunity_close_days: 30,
        opportunity_first_days: 3,
        opportunity_every_days: 7,
        ticket_first_days: 1,
        ticket_every_days: 3,
      },
    ],
  });
});
const call = <T = unknown>(fn: unknown, data: Row | undefined, userId = ADMIN) =>
  (fn as (a: { data: Row | undefined; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });
const oppRow = (id: string) => env.tables["crm_opportunities"]!.find((r) => r["id"] === id)!;

const TOM_REFUSED =
  "Tom Tech is a technician and cannot see opportunities, so it cannot be assigned to them.";

describe("the rule (opportunity-assignee.ts)", () => {
  it("technician-only is the site's own test: only the two technicians, never a role with the tick", () => {
    const ids = fieldOnlyIdsOf(PEOPLE as never);
    expect([...ids].sort()).toEqual([TECH, TECH_2]);
    // The same answer as access.ts isFieldOnly, one person at a time.
    for (const p of PEOPLE) expect(ids.has(p["id"] as string)).toBe(isFieldOnly(p as never));
  });
  it("leaves only the technician-only people out of the list", () => {
    const list = [
      { id: ADMIN, name: "Ada Admin", field_only: false },
      { id: OFFICE_TECH, name: "Olive Office", field_only: false },
      { id: TECH, name: "Tom Tech", field_only: true },
      { id: SALES, name: "Sal Sales" },
    ];
    expect(opportunityAssignees(list).map((p) => p.id)).toEqual([ADMIN, OFFICE_TECH, SALES]);
  });
  it("refuses only a new assignment to one, in one sentence", () => {
    const fieldOnly = new Set([TECH]);
    expect(
      assigneeFieldOnlyProblem({ assigneeId: TECH, currentId: SALES, fieldOnly, name: "Tom Tech" }),
    ).toBe(TOM_REFUSED);
    expect(assigneeFieldOnlyProblem({ assigneeId: TECH, currentId: null, fieldOnly })).toBe(
      "This person is a technician and cannot see opportunities, so it cannot be assigned to them.",
    );
    // Already theirs: left as it is. Somebody else, or nobody: nothing to refuse.
    expect(assigneeFieldOnlyProblem({ assigneeId: TECH, currentId: TECH, fieldOnly })).toBeNull();
    expect(assigneeFieldOnlyProblem({ assigneeId: SALES, currentId: TECH, fieldOnly })).toBeNull();
    expect(assigneeFieldOnlyProblem({ assigneeId: null, currentId: TECH, fieldOnly })).toBeNull();
    expect(technicianNotAssignable("Tom Tech")).not.toMatch(/[—→]/);
  });
});

describe("the server", () => {
  it("listAssigneeOptions says who is technician-only; everyone is still listed for the pickers that want everyone", async () => {
    const all = await call<{ id: string; name: string; field_only?: boolean }[]>(
      listAssigneeOptions,
      undefined,
    );
    expect(all).toHaveLength(PEOPLE.length);
    expect(
      all
        .filter((p) => p.field_only)
        .map((p) => p.name)
        .sort(),
    ).toEqual(["Tess Tech", "Tom Tech"]);
    expect(
      opportunityAssignees(all)
        .map((p) => p.name)
        .sort(),
    ).toEqual(["Ada Admin", "Mo Manager", "Olive Office", "Sal Sales"]);
  });
  it("the Assignee box (setOpportunityAssignee): a technician is refused, an office person with the tick is taken", async () => {
    await expect(call(setOpportunityAssignee, { id: OPP, assignee_id: TECH })).rejects.toThrow(
      TOM_REFUSED,
    );
    expect(oppRow(OPP)["assignee_id"]).toBe(SALES);
    await call(setOpportunityAssignee, { id: OPP, assignee_id: OFFICE_TECH });
    expect(oppRow(OPP)["assignee_id"]).toBe(OFFICE_TECH);
    await call(setOpportunityAssignee, { id: OPP, assignee_id: MANAGER_TECH });
    expect(oppRow(OPP)["assignee_id"]).toBe(MANAGER_TECH);
  });
  it("Work Overview's Assign (assignOpportunity): the same", async () => {
    await expect(call(assignOpportunity, { id: OPP_FREE, assignee_id: TECH_2 })).rejects.toThrow(
      "Tess Tech is a technician and cannot see opportunities",
    );
    expect(oppRow(OPP_FREE)["assignee_id"]).toBeNull();
    await call(assignOpportunity, { id: OPP_FREE, assignee_id: OFFICE_TECH });
    expect(oppRow(OPP_FREE)["assignee_id"]).toBe(OFFICE_TECH);
  });
  it("a new opportunity and a saved one (saveOpportunity): the same", async () => {
    const fields = { title: "New roof", account_id: ACC, site_id: SITE };
    await expect(call(saveOpportunity, { ...fields, assignee_id: TECH })).rejects.toThrow(
      TOM_REFUSED,
    );
    expect(env.tables["crm_opportunities"]).toHaveLength(3);
    await expect(call(saveOpportunity, { ...fields, id: OPP, assignee_id: TECH })).rejects.toThrow(
      TOM_REFUSED,
    );
    expect(oppRow(OPP)["assignee_id"]).toBe(SALES);
    const made = await call<Row>(saveOpportunity, { ...fields, assignee_id: OFFICE_TECH });
    expect(made["assignee_id"]).toBe(OFFICE_TECH);
  });
  it("an opportunity already with a technician keeps saving, and can be handed to somebody else", async () => {
    const fields = { title: "Reroof gym, phase 2", account_id: ACC, site_id: SITE };
    const kept = await call<Row>(saveOpportunity, {
      ...fields,
      id: OPP_WITH_TECH,
      assignee_id: TECH,
    });
    expect(kept["title"]).toBe("Reroof gym, phase 2");
    expect(oppRow(OPP_WITH_TECH)["assignee_id"]).toBe(TECH);
    await call(setOpportunityAssignee, { id: OPP_WITH_TECH, assignee_id: SALES });
    expect(oppRow(OPP_WITH_TECH)["assignee_id"]).toBe(SALES);
    // And not back to another technician.
    await expect(
      call(setOpportunityAssignee, { id: OPP_WITH_TECH, assignee_id: TECH_2 }),
    ).rejects.toThrow("is a technician and cannot see opportunities");
  });
});

describe("the screens", () => {
  it("the opportunity's Assignee box: the filtered list, and the current assignee is kept in it", () => {
    const page = flat("src/components/opportunities-page.tsx");
    expect(page).toContain("const all = opportunityAssignees(people.data ?? []).sort((a, b) =>");
    expect(page).toContain(
      'if (opp?.assignee_id && !all.some((t) => t.id === opp.assignee_id)) all.unshift({ id: opp.assignee_id, name: opp.assignee_name ?? "Former assignee" });',
    );
  });
  it("Work Overview's Assign for an opportunity: the same list", () => {
    const actions = flat("src/components/my-work-actions.tsx");
    expect(actions).toContain(
      "select: (rows): Option[] => opportunityAssignees(rows).map((r) => ({ id: r.id, name: r.name })),",
    );
  });
  it("every write that names an opportunity's assignee asks the rule", () => {
    const fn = flat("src/lib/opportunities.functions.ts");
    expect(fn.match(/await refuseTechnicianOnly\(/g)).toHaveLength(3);
    // The people on a reminder line (Admin, Reminders) are everyone, as before.
    const reminders = flat("src/components/reminders-settings.tsx");
    expect(reminders).not.toContain("opportunityAssignees");
  });
});
