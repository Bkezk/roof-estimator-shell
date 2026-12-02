/**
 * Two sentences on the Roof Care plan (owner, Dec 2, 2026: "also check for other dead ends like
 * this and stop workflows in their tracks", then of the audit's number 20: "20. go").
 *
 *  a. Ending a plan whose renewal waits was refused with "End the renewal first", and the
 *     button that does that is called "Cancel the renewal". The sentence is roof_care_end's,
 *     which is patched in place on the live database and is never replaced from a file, so it
 *     is put into the screen's words on its way to the screen.
 *  b. Card money to send back, and a refund owed for a smaller roof, showed someone who sees
 *     invoices and is not a manager an amber line and no button, with no word of whose it is
 *     to record.
 *
 * Neither passes on the code before: the words did not exist, the server passed the database's
 * sentence on as it was, and the card drew nothing for the people with no button.
 *
 * Every name and number below is made up.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  hasServiceRole: () => false,
  notify: vi.fn(async () => 0),
}));

import {
  CANCEL_RENEWAL_FIRST,
  END_RENEWAL_FIRST_DB,
  endRefusalWords,
  MANAGER_RECORDS_IT,
  whoRecordsIt,
} from "@/lib/roof-care-plan";
import { endRoofCarePlan } from "@/lib/roof-care-plan.functions";
import { fakeSupabase } from "@/test/fake-supabase";

const flat = (s: string) => s.replace(/\s+/g, " ");
const CARD = flat(readFileSync("src/components/roof-care/plan-card.tsx", "utf8"));

const MANAGER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PLAN = "33333333-3333-4333-8333-333333333333";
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

// ── a ───────────────────────────────────────────────────────────────────────────────────────

describe("a. ending a plan whose renewal waits", () => {
  const FROM_DB = "This plan has a renewal waiting to be paid. End the renewal first.";
  it("the database's sentence is said as the button is named", () => {
    expect(endRefusalWords(FROM_DB)).toBe(
      "This plan has a renewal waiting to be paid. Cancel the renewal first.",
    );
    expect(END_RENEWAL_FIRST_DB).toBe("End the renewal first");
    expect(CANCEL_RENEWAL_FIRST).toBe("Cancel the renewal first");
  });
  it("the button is called Cancel the renewal", () => {
    expect(CARD).toContain('{renewalOf ? "Cancel the renewal" : "End plan"}');
    expect(CANCEL_RENEWAL_FIRST.startsWith("Cancel the renewal")).toBe(true);
  });
  it("the sentence is the one roof_care_end was given", () => {
    expect(
      readFileSync("supabase/migrations/20261119800000_roof_care_renewal.sql", "utf8"),
    ).toContain("This plan has a renewal waiting to be paid. End the renewal first.");
  });
  it("every other refusal passes as it is", () => {
    for (const s of [
      "Only a manager ends a Roof Care plan",
      "Type why the plan is ending",
      "This plan has a renewal waiting to be paid. Cancel the renewal first.",
      "",
    ])
      expect(endRefusalWords(s)).toBe(s);
  });
  const end = (rpcs: Record<string, () => unknown>) => {
    const env = fakeSupabase({ profiles: people }, { rpcs });
    return (
      endRoofCarePlan as unknown as (a: { data: unknown; context: unknown }) => Promise<unknown>
    )({
      data: { plan_id: PLAN, reason: "moving away" },
      context: { supabase: env.db, userId: MANAGER },
    });
  };
  it("the server hands the screen the screen's words", async () => {
    await expect(
      end({
        roof_care_end_refund: () => {
          throw new Error(FROM_DB);
        },
      }),
    ).rejects.toThrow("This plan has a renewal waiting to be paid. Cancel the renewal first.");
    await expect(
      end({
        roof_care_end_refund: () => {
          throw new Error(FROM_DB);
        },
      }),
    ).rejects.not.toThrow(/End the renewal first/);
  });
  it("and another refusal of the database as it is", async () => {
    await expect(
      end({
        roof_care_end_refund: () => {
          throw new Error("Only a manager ends a Roof Care plan");
        },
      }),
    ).rejects.toThrow("Only a manager ends a Roof Care plan");
  });
  it("no database function is written for it", () => {
    // Nothing among today's files replaces roof_care_end or roof_care_end_refund.
    for (const f of [
      "20261202900000_care_ticket_date_only_while_in_force.sql",
      "20261202910000_roof_care_unskip.sql",
      "20261202920000_public_request_size_told.sql",
    ]) {
      const sql = readFileSync(`supabase/migrations/${f}`, "utf8");
      expect(sql, f).not.toMatch(/function public\.roof_care_end\b/);
      expect(sql, f).not.toMatch(/function public\.roof_care_end_refund\b/);
    }
  });
});

// ── b ───────────────────────────────────────────────────────────────────────────────────────

describe("b. money to send back, for someone with no button", () => {
  it("says whose it is to record", () => {
    expect(MANAGER_RECORDS_IT).toBe("A manager or an admin records it.");
    expect(whoRecordsIt(false)).toBe("A manager or an admin records it.");
  });
  it("and says nothing to the people who have the button", () => {
    expect(whoRecordsIt(true)).toBeNull();
  });
  it("under a refund owed for a smaller roof, where the manager has Record the refund", () => {
    expect(CARD).toContain(
      '{balance.owed < 0 && whoRecordsIt(manager) && ( <p className="text-muted-foreground" data-size-refund-who> {whoRecordsIt(manager)} </p> )}',
    );
    // The button itself is as it was.
    expect(CARD).toContain("{balance.owed < 0 && manager && (");
    expect(CARD).toContain('data-action="roof-care-size-refund-sent"');
  });
  it("under card money to send back, where the manager has Mark sent back", () => {
    expect(CARD).toContain(
      '{!back.sent_back && whoRecordsIt(manager) && ( <p className="text-muted-foreground" data-card-back-who> {whoRecordsIt(manager)} </p> )}',
    );
    expect(CARD).toContain("{!back.sent_back && manager && (");
    expect(CARD).toContain('data-action="roof-care-card-sent-back"');
  });
  it("money already sent back says nothing more", () => {
    // Both lines are drawn only while something is still owed.
    expect(CARD).not.toContain("{whoRecordsIt(manager) && (");
  });
});
