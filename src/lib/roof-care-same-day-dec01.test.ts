/**
 * The same day inspection of a Roof Care plan (owner, Dec 1, 2026: "the same day inspection on
 * the care plan should only be offered with the technician that is offering it has no other jobs
 * assigned to them that day or the other jobs are completed and its not past noon. if it is the
 * same day inspection should not be offered.").
 *
 * Until that day the sign-up window drew "As soon as your payment is received" for everybody at
 * every hour, and the server took it from anybody. Now it is offered only when the person
 * signing the plan up is a technician, has no other job today that is not finished, and the
 * office's clock is not past noon: the window does not draw the choice without the rule, and the
 * server refuses it without the rule.
 *
 * Nothing here exists in the code before: the rule file, the server's read and the window's use
 * of them. Every amount is made up.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
const drive = vi.fn<(...a: unknown[]) => Promise<unknown>>();
vi.mock("@/lib/roof-care.functions", () => ({
  officeOrigin: async () => ({ line: "1 Office Rd, London, KY", state: "KY" }),
  driveTo: (...a: unknown[]) => drive(...a),
}));

import { CARE_START_FIRST_VISIT } from "@/lib/public-requests";
import { FIRST_VISIT_CHOICES, firstVisitWords } from "@/lib/roof-care-plan";
import { signUpRoofCare } from "@/lib/roof-care-plan.functions";
import {
  firstPickKept,
  firstVisitChoices,
  isSameDayRefusal,
  otherJobsOpen,
  pastOfficeNoon,
  SAME_DAY_FINISHED_STAGES,
  SAME_DAY_NOT_READ_LINE,
  SAME_DAY_REFUSALS,
  sameDayClock,
  sameDayLine,
  sameDayOffer,
  sameDayOfficeDay,
  sameDayRefusal,
  type SameDayJob,
} from "@/lib/roof-care-same-day";
import { roofCareSameDayJobs, sameDayRefusalFor } from "@/lib/roof-care-same-day.functions";
import { fakeSupabase } from "@/test/fake-supabase";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

const ME = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc";
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SITE = "11111111-1111-4111-8111-111111111111";
const SITE2 = "11111111-1111-4111-8111-111111111112";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";
const PLAN = "33333333-3333-4333-8333-333333333333";
const HERE = "55555555-5555-4555-8555-555555555551";
const ELSEWHERE = "55555555-5555-4555-8555-555555555552";
const DAY = "2026-12-01";

// Dec 1, 2026 is winter time at the office: noon there is 17:00 UTC.
const at = (iso: string) => new Date(iso);
const AT_1159 = at("2026-12-01T16:59:00Z");
const AT_1200 = at("2026-12-01T17:00:00Z");
const AT_1201 = at("2026-12-01T17:01:00Z");
const MORNING = at("2026-12-01T14:30:00Z");

const job = (over: Partial<SameDayJob> = {}): SameDayJob => ({
  id: ELSEWHERE,
  site_id: SITE2,
  technician_id: ME,
  crew: [],
  scheduled_date: DAY,
  stage: "scheduled",
  deleted_at: null,
  ...over,
});
const count = (jobs: SameDayJob[], standing_on: string | null = null) =>
  otherJobsOpen(jobs, { me: ME, day: DAY, site_id: SITE, standing_on });

describe("noon, by the office's clock", () => {
  it("is offered at 11:59 AM and at 12:00 PM, and not from 12:01 PM", () => {
    expect(pastOfficeNoon(AT_1159)).toBe(false);
    expect(pastOfficeNoon(AT_1200)).toBe(false);
    // Still 12:00 on the clock.
    expect(pastOfficeNoon(at("2026-12-01T17:00:59Z"))).toBe(false);
    expect(pastOfficeNoon(AT_1201)).toBe(true);
    for (const [when, offered] of [
      [AT_1159, true],
      [AT_1200, true],
      [AT_1201, false],
    ] as const)
      expect(sameDayOffer({ technician: true, other_jobs: 0, at: when }).offered).toBe(offered);
    expect(sameDayOffer({ technician: true, other_jobs: 0, at: AT_1201 })).toEqual({
      offered: false,
      why: "past_noon",
    });
  });
  it("the window's kept clock moves only when noon or midnight is crossed", () => {
    const early = at("2026-12-01T14:00:00Z");
    expect(sameDayClock(early, AT_1159)).toBe(early);
    expect(sameDayClock(early, AT_1200)).toBe(early);
    expect(sameDayClock(early, AT_1201)).toBe(AT_1201);
    // Past noon stays past noon until the office's day turns.
    const late = at("2026-12-02T04:59:00Z");
    expect(sameDayClock(AT_1201, late)).toBe(AT_1201);
    const next = at("2026-12-02T05:00:00Z");
    expect(sameDayClock(AT_1201, next)).toBe(next);
    // A window left open from one morning to the next: the day is the new one.
    const tomorrow = at("2026-12-02T14:00:00Z");
    expect(sameDayClock(early, tomorrow)).toBe(tomorrow);
  });
  it("is the office's noon in summer time too, an hour earlier by UTC", () => {
    expect(pastOfficeNoon(at("2027-06-15T15:59:00Z"))).toBe(false);
    expect(pastOfficeNoon(at("2027-06-15T16:00:00Z"))).toBe(false);
    expect(pastOfficeNoon(at("2027-06-15T16:01:00Z"))).toBe(true);
  });
  it("is never the server's UTC clock: 12:30 UTC is half past seven in the morning", () => {
    expect(pastOfficeNoon(at("2026-12-01T12:30:00Z"))).toBe(false);
    expect(pastOfficeNoon(at("2026-12-01T05:00:00Z"))).toBe(false);
  });
  it("in the evening the server's UTC date is already tomorrow: the day asked about is the office's", () => {
    // 9:30 PM on Dec 1 at the office; Dec 2 by UTC.
    const evening = at("2026-12-02T02:30:00Z");
    expect(evening.toISOString().slice(0, 10)).toBe("2026-12-02");
    expect(sameDayOfficeDay(evening)).toBe("2026-12-01");
    expect(pastOfficeNoon(evening)).toBe(true);
    // 11:59 PM, one minute before the office's day turns.
    expect(sameDayOfficeDay(at("2026-12-02T04:59:00Z"))).toBe("2026-12-01");
    expect(sameDayOfficeDay(at("2026-12-02T05:00:00Z"))).toBe("2026-12-02");
    expect(pastOfficeNoon(at("2026-12-02T05:00:00Z"))).toBe(false);
  });
});

describe("the person's other jobs today", () => {
  it("another job that is open or scheduled holds it back", () => {
    expect(count([job({ stage: "scheduled" })])).toBe(1);
    expect(count([job({ stage: "open" })])).toBe(1);
    expect(sameDayOffer({ technician: true, other_jobs: 1, at: MORNING })).toEqual({
      offered: false,
      why: "other_jobs",
    });
  });
  it("another job that is finished does not: done, authorized, invoiced or closed", () => {
    expect([...SAME_DAY_FINISHED_STAGES]).toEqual(["done", "authorized", "invoiced", "closed"]);
    for (const stage of SAME_DAY_FINISHED_STAGES) expect(count([job({ stage })])).toBe(0);
    expect(sameDayOffer({ technician: true, other_jobs: 0, at: MORNING })).toEqual({
      offered: true,
      why: null,
    });
  });
  it("the ticket they stand on is not another job", () => {
    const standing = job({ id: HERE, site_id: SITE, stage: "scheduled" });
    expect(count([standing], HERE)).toBe(0);
    // With no ticket named, the same ticket is a job like any other.
    expect(count([standing])).toBe(1);
    // And a second one beside it still counts.
    expect(count([standing, job()], HERE)).toBe(1);
  });
  it("a ticket at another property cannot be named as the one they stand on", () => {
    expect(count([job({ id: ELSEWHERE, site_id: SITE2 })], ELSEWHERE)).toBe(1);
    expect(count([job({ id: ELSEWHERE, site_id: null })], ELSEWHERE)).toBe(1);
  });
  it("a ticket they are on as crew is theirs, like one they lead", () => {
    expect(count([job({ technician_id: OTHER, crew: [OTHER, ME] })])).toBe(1);
    expect(count([job({ technician_id: OTHER, crew: [OTHER, ME], stage: "done" })])).toBe(0);
    // Somebody else's ticket, and a ticket with nobody, are not.
    expect(count([job({ technician_id: OTHER, crew: [OTHER] })])).toBe(0);
    expect(count([job({ technician_id: null, crew: [] })])).toBe(0);
  });
  it("only today's tickets count, and never a deleted one", () => {
    expect(count([job({ scheduled_date: "2026-11-30" })])).toBe(0);
    expect(count([job({ scheduled_date: "2026-12-02" })])).toBe(0);
    expect(count([job({ scheduled_date: null })])).toBe(0);
    expect(count([job({ deleted_at: "2026-12-01T10:00:00Z" })])).toBe(0);
  });
});

describe("who is offered it", () => {
  it("a person who is not a technician is not, whatever the hour and with no job at all", () => {
    expect(sameDayOffer({ technician: false, other_jobs: 0, at: MORNING })).toEqual({
      offered: false,
      why: "not_technician",
    });
    expect(sameDayOffer({ technician: false, other_jobs: null, at: AT_1201 }).why).toBe(
      "not_technician",
    );
  });
  it("jobs that are not known are not offered: not read yet, or the read failed", () => {
    expect(sameDayOffer({ technician: true, other_jobs: null, at: MORNING })).toEqual({
      offered: false,
      why: "not_read",
    });
    expect(sameDayOffer({ technician: true, other_jobs: Number.NaN, at: MORNING }).offered).toBe(
      false,
    );
  });
  it("after noon the reason is noon, with other jobs or without", () => {
    expect(sameDayOffer({ technician: true, other_jobs: 3, at: AT_1201 }).why).toBe("past_noon");
  });
  it("the choices drawn: all three when offered, the other two when not", () => {
    expect(firstVisitChoices(true)).toEqual([...FIRST_VISIT_CHOICES]);
    expect(firstVisitChoices(true)).toEqual(["now", "days", "window"]);
    expect(firstVisitChoices(false)).toEqual(["days", "window"]);
  });
  it("a pick of the same day inspection is cleared once it is no longer offered", () => {
    expect(firstPickKept("now", false)).toBeNull();
    expect(firstPickKept("now", true)).toBe("now");
    expect(firstPickKept("days", false)).toBe("days");
    expect(firstPickKept("window", false)).toBe("window");
    expect(firstPickKept(null, false)).toBeNull();
  });
});

describe("the words", () => {
  it("no line when the choice is not offered: past noon, other jobs, not a technician (Dec 4)", () => {
    // Owner, Dec 4, 2026: "we dont need this line to show, the option is there if its before
    // noon and the tech has no other jobs and its not if those parameters arent met".
    expect(sameDayLine({ offered: false, why: "past_noon" })).toBeNull();
    expect(sameDayLine({ offered: false, why: "other_jobs" })).toBeNull();
    const src = readFileSync("src/lib/roof-care-same-day.ts", "utf8");
    expect(src).not.toContain("A same day inspection is not offered after noon.");
    expect(src).not.toContain("A same day inspection is not offered while you have other jobs");
    expect(sameDayLine({ offered: false, why: "not_technician" })).toBeNull();
    expect(sameDayLine({ offered: true, why: null })).toBeNull();
  });
  it("a read that failed is said; one still on its way is not", () => {
    expect(sameDayLine({ offered: false, why: "not_read" })).toBeNull();
    expect(sameDayLine({ offered: false, why: "not_read" }, true)).toBe(SAME_DAY_NOT_READ_LINE);
    expect(SAME_DAY_NOT_READ_LINE).toBe(
      "Your jobs for today could not be read, so a same day inspection is not offered. Close this window and open it again.",
    );
  });
  it("the server's refusals say why and what to do next", () => {
    expect(SAME_DAY_REFUSALS.past_noon).toBe(
      "It is past noon, so a same day inspection can no longer be offered. Pick another time for the first inspection.",
    );
    expect(SAME_DAY_REFUSALS.other_jobs).toBe(
      "You have other jobs today that are not finished, so a same day inspection cannot be offered. Pick another time for the first inspection.",
    );
    expect(SAME_DAY_REFUSALS.not_technician).toBe(
      "A same day inspection is offered only by the technician who will do it. Pick another time for the first inspection.",
    );
    expect(sameDayRefusal({ offered: true, why: null })).toBeNull();
    expect(sameDayRefusal({ offered: false, why: "past_noon" })).toBe(SAME_DAY_REFUSALS.past_noon);
    for (const s of Object.values(SAME_DAY_REFUSALS)) {
      expect(isSameDayRefusal(`Could not sign them up: ${s}`)).toBe(true);
      expect(s.endsWith("Pick another time for the first inspection.")).toBe(true);
    }
    expect(isSameDayRefusal("The price changed")).toBe(false);
  });
  it("no jargon, no dash and no arrow in anything shown, and nobody is sent to the office", () => {
    for (const s of [SAME_DAY_NOT_READ_LINE, ...Object.values(SAME_DAY_REFUSALS)]) {
      expect(s).not.toMatch(/[—–→]|->/);
      expect(s.toLowerCase()).not.toContain("office");
    }
  });
  // Dec 2, 2026 (owner: "go on 1"): this test said the words were as they had been, "First
  // inspection: as soon as the payment is received." They promised the same day whatever
  // happened; since that day a same day plan paid on another day, or past noon, has its first
  // inspection in the inspection window, and the words say so.
  it("what a plan already signed says of its first inspection is true of a late payment", () => {
    expect(firstVisitWords("now", null)).toBe(
      "First inspection: the same day when the payment is received that day before noon, otherwise in the inspection window.",
    );
  });
});

// ── The server ──────────────────────────────────────────────────────────────────────────────

type Tables = Record<string, Record<string, unknown>[]>;
const people = [
  { id: ADMIN, role: "admin", access: [], technician: false, full_name: "Ann Admin", email: "a@x" },
  {
    id: ME,
    role: "user",
    access: ["service"],
    technician: true,
    full_name: "Tom Tech",
    email: "t@x",
  },
];
const siteRow = {
  id: SITE,
  account_id: ACCOUNT,
  name: "Plant 2",
  address1: "100 Main St",
  address2: null,
  city: "London",
  state: "KY",
  zip: "40741",
  lat: null,
  lng: null,
  map_roof_sqft: null,
  deleted_at: null,
};
const priced = {
  ready: true,
  custom_quote: false,
  plans: [
    { plan: "watch", list: 100, travel: 10, price: 110, visit1: 55, visit2: 55, trips: 2 },
    { plan: "care", list: 200, travel: 10, price: 210, visit1: 105, visit2: 105, trips: 2 },
    { plan: "guard", list: 300, travel: 21, price: 321, visit1: 161, visit2: 160, trips: 4 },
  ],
};
const ticket = (over: Record<string, unknown> = {}) => ({
  id: ELSEWHERE,
  site_id: SITE2,
  technician_id: ME,
  stage: "scheduled",
  scheduled_date: DAY,
  deleted_at: null,
  ...over,
});
function world(over: Tables = {}) {
  const signed: Record<string, unknown>[] = [];
  const env = fakeSupabase(
    {
      profiles: people,
      crm_sites: [siteRow],
      service_jobs: [],
      service_job_crew: [],
      ...over,
    },
    {
      rpcs: {
        roof_care_price: () => priced,
        roof_care_sign_up_await_payment: (a) => {
          signed.push(a);
          return PLAN;
        },
      },
    },
  );
  return { ...env, signed };
}
type Env = ReturnType<typeof world>;
const call = <T>(fn: unknown, env: Env, data: unknown, userId = ME) =>
  (fn as (a: { data: unknown; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });
const form = (over: Record<string, unknown> = {}) => ({
  site_id: SITE,
  plan: "care",
  sqft: 20000,
  first: "now",
  pay_method: "check",
  agreed_by: "Pat Smith",
  terms_agreed: true,
  shown_price: 210,
  ...over,
});
/** The plan is not in the made-up tables, so the read back fails: that is a sign-up that went. */
const SIGNED = "could not read it back";

describe("the server refuses the same day inspection when the rule does not hold", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(MORNING);
    drive.mockReset();
    drive.mockResolvedValue({
      hours: 3.5,
      miles: 180,
      source: "routed",
      note: "",
      placed_by: "building",
      place: null,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a technician with no other job, before noon, signs with it", async () => {
    const env = world();
    await expect(call(signUpRoofCare, env, form())).rejects.toThrow(SIGNED);
    expect(env.signed).toHaveLength(1);
    expect(env.signed[0]).toMatchObject({ p_first: "now", p_days: 0 });
  });
  it("at 12:00 PM it still signs; at 12:01 PM it is refused and nothing is signed", async () => {
    const env = world();
    vi.setSystemTime(AT_1200);
    await expect(call(signUpRoofCare, env, form())).rejects.toThrow(SIGNED);
    expect(env.signed).toHaveLength(1);
    vi.setSystemTime(AT_1201);
    await expect(call(signUpRoofCare, env, form())).rejects.toThrow(SAME_DAY_REFUSALS.past_noon);
    expect(env.signed).toHaveLength(1);
    expect(env.writes).toEqual([]);
  });
  it("another job of theirs today that is not finished refuses it", async () => {
    const env = world({ service_jobs: [ticket()] });
    await expect(call(signUpRoofCare, env, form())).rejects.toThrow(SAME_DAY_REFUSALS.other_jobs);
    expect(env.signed).toEqual([]);
    // Nothing of the price or the drive was asked for a sign-up that is refused.
    expect(env.rpcCalls).toEqual([]);
  });
  it("the other job finished, it signs", async () => {
    const env = world({ service_jobs: [ticket({ stage: "done" })] });
    await expect(call(signUpRoofCare, env, form())).rejects.toThrow(SIGNED);
    expect(env.signed).toHaveLength(1);
  });
  it("the ticket they stand on at this property is not another job; the form names it", async () => {
    const standing = ticket({ id: HERE, site_id: SITE });
    const env = world({ service_jobs: [standing] });
    await expect(call(signUpRoofCare, env, form())).rejects.toThrow(SAME_DAY_REFUSALS.other_jobs);
    await expect(call(signUpRoofCare, env, form({ job_id: HERE }))).rejects.toThrow(SIGNED);
    expect(env.signed).toHaveLength(1);
    // The ticket is for the rule only: the database's sign-up is not handed it.
    expect(Object.keys(env.signed[0]!)).not.toContain("job_id");
    expect(JSON.stringify(env.signed[0])).not.toContain(HERE);
  });
  it("a ticket somewhere else named as the one they stand on is still another job", async () => {
    const env = world({ service_jobs: [ticket()] });
    await expect(call(signUpRoofCare, env, form({ job_id: ELSEWHERE }))).rejects.toThrow(
      SAME_DAY_REFUSALS.other_jobs,
    );
    expect(env.signed).toEqual([]);
  });
  it("a ticket they are on as crew refuses it too", async () => {
    const env = world({
      service_jobs: [ticket({ technician_id: OTHER })],
      service_job_crew: [
        { id: "c1", service_job_id: ELSEWHERE, technician_id: OTHER, sort: 0 },
        { id: "c2", service_job_id: ELSEWHERE, technician_id: ME, sort: 1 },
      ],
    });
    await expect(call(signUpRoofCare, env, form())).rejects.toThrow(SAME_DAY_REFUSALS.other_jobs);
    // Somebody else's ticket with them not on it is nothing of theirs.
    const free = world({ service_jobs: [ticket({ technician_id: OTHER })] });
    await expect(call(signUpRoofCare, free, form())).rejects.toThrow(SIGNED);
  });
  it("a person who is not a technician is refused it at any hour", async () => {
    const env = world();
    await expect(call(signUpRoofCare, env, form(), ADMIN)).rejects.toThrow(
      SAME_DAY_REFUSALS.not_technician,
    );
    expect(env.signed).toEqual([]);
  });
  it("the other two choices are untouched: after noon, with jobs open, by anybody", async () => {
    vi.setSystemTime(AT_1201);
    const env = world({ service_jobs: [ticket()] });
    await expect(call(signUpRoofCare, env, form({ first: "window" }), ADMIN)).rejects.toThrow(
      SIGNED,
    );
    await expect(call(signUpRoofCare, env, form({ first: "days", days: 10 }))).rejects.toThrow(
      SIGNED,
    );
    expect(env.signed.map((a) => a["p_first"])).toEqual(["window", "days"]);
  });
  it("the day is the office's: in the evening tomorrow's ticket by UTC is not today's job", async () => {
    // 9:30 PM on Dec 1 at the office, Dec 2 by UTC. Past noon either way; the read is asked
    // directly so the day it uses is seen.
    const evening = at("2026-12-02T02:30:00Z");
    const env = world({ service_jobs: [ticket({ scheduled_date: "2026-12-02" })] });
    const ctx = { supabase: env.db, userId: ME } as never;
    expect(await sameDayRefusalFor(ctx, { technician: true }, { site_id: SITE }, evening)).toBe(
      SAME_DAY_REFUSALS.past_noon,
    );
    // Next morning by the office's clock that ticket is today's.
    expect(
      await sameDayRefusalFor(
        ctx,
        { technician: true },
        { site_id: SITE },
        at("2026-12-02T14:00:00Z"),
      ),
    ).toBe(SAME_DAY_REFUSALS.other_jobs);
    expect(await sameDayRefusalFor(ctx, { technician: true }, { site_id: SITE }, MORNING)).toBe(
      null,
    );
  });
  it("jobs that cannot be read refuse it: not known is not offered", async () => {
    const env = world();
    const broken = {
      supabase: {
        from: () => {
          throw new Error("down");
        },
      },
      userId: ME,
    } as never;
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sameDayRefusalFor(broken, { technician: true }, { site_id: SITE }, MORNING)).toBe(
      SAME_DAY_REFUSALS.not_read,
    );
    quiet.mockRestore();
    expect(env.signed).toEqual([]);
  });
});

describe("the window's read: a count and nothing else, about the person asking", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(MORNING);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it("counts their open jobs today and leaves out the ticket they stand on", async () => {
    const env = world({
      service_jobs: [
        ticket({ id: HERE, site_id: SITE }),
        ticket(),
        ticket({ id: "55555555-5555-4555-8555-555555555553", stage: "closed" }),
        ticket({ id: "55555555-5555-4555-8555-555555555554", technician_id: OTHER }),
      ],
    });
    expect(await call(roofCareSameDayJobs, env, { site_id: SITE })).toEqual({ other_jobs: 2 });
    expect(await call(roofCareSameDayJobs, env, { site_id: SITE, job_id: HERE })).toEqual({
      other_jobs: 1,
    });
    expect(env.writes).toEqual([]);
  });
  it("reads nothing for a person who is not a technician", async () => {
    const env = world({ service_jobs: [ticket({ technician_id: ADMIN })] });
    expect(await call(roofCareSameDayJobs, env, { site_id: SITE }, ADMIN)).toEqual({
      other_jobs: 0,
    });
  });
});

// ── The source: the window and the doors ────────────────────────────────────────────────────

describe("the sign-up window", () => {
  const card = flat(read("src/components/roof-care/plan-card.tsx"));
  it("draws the first inspection choices from the rule, never all three by itself", () => {
    expect(card).toContain("const firstChoices = firstVisitChoices(sameDay.offered);");
    expect(card).toContain("{firstChoices.map((c) => (");
    expect(card).not.toContain('(["now", "days", "window"] as const).map');
    expect(card).not.toContain("FIRST_VISIT_CHOICES.map");
  });
  it("asks the rule with the technician tick, the read of their jobs and a clock it reads again", () => {
    expect(card).toContain("const technician = !!profile?.technician;");
    expect(card).toContain(
      "const sameDay = sameDayOffer({ technician, other_jobs: sameDayJobs.data?.other_jobs ?? null, at: clock, });",
    );
    expect(card).toContain("const sameDayJobsFn = useServerFn(roofCareSameDayJobs);");
    expect(card).toContain("enabled: technician,");
    expect(card).toContain("refetchInterval: 60_000,");
    expect(card).toContain(
      "setInterval(() => setClock((was) => sameDayClock(was, new Date())), 15_000)",
    );
  });
  it("clears a pick that is no longer offered, and says why in one muted line", () => {
    expect(card).toContain("setFirst((f) => firstPickKept(f, sameDay.offered));");
    expect(card).toContain("const sameDayWhy = sameDayLine(sameDay, sameDayJobs.isError);");
    expect(card).toContain('data-sign-line="same-day-not-offered"');
    expect(card).toContain("{sameDayWhy}");
  });
  it("names the ticket it was opened on, and reads the rule again when the server refuses", () => {
    expect(card).toContain("...(ticketId ? { job_id: ticketId } : {}),");
    expect(card).toContain("if (isSameDayRefusal(message)) {");
    expect(card).toContain("void sameDayJobs.refetch();");
  });
});

describe("every door a plan is signed through asks the rule", () => {
  const server = flat(read("src/lib/roof-care-plan.functions.ts"));
  it("the one sign-up (signUpPlan) refuses the pick before anything is priced or signed", () => {
    const body = server.slice(
      server.indexOf("async function signUpPlan("),
      server.indexOf("export async function closeCardPages"),
    );
    const asked = body.indexOf(
      'if (data.first === "now") { const refused = await sameDayRefusalFor(context, p, { site_id: site.id, job_id: data.job_id, }); if (refused) throw new Error(refused); }',
    );
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThan(body.indexOf('sb.rpc("roof_care_price"'));
    expect(asked).toBeLessThan(body.indexOf("roof_care_sign_up_await_payment"));
    expect(asked).toBeLessThan(body.indexOf("signFromRequest(sb,"));
  });
  it("the window, the window from a request and Start the plan all sign through it", () => {
    expect(server).toContain(
      "handler(({ data, context }): Promise<RoofCarePlan> => signUpPlan(context, data));",
    );
    expect(server).toContain("return { plan: await signUpPlan(context, data, from), tied: true };");
    // signUpPlan is called from those two places and nowhere else.
    expect(server.split("signUpPlan(context, data").length - 1).toBe(2);
  });
  it("a plan started by itself from a public request asks for the inspection window, not the same day", () => {
    expect(CARE_START_FIRST_VISIT).toBe("window");
    expect(server).toContain("first: CARE_START_FIRST_VISIT,");
  });
  it("no database function is changed for it", () => {
    const rule = read("src/lib/roof-care-same-day.functions.ts");
    expect(rule).not.toMatch(/\.rpc\(/);
    expect(rule).not.toMatch(/\.(insert|update|upsert|delete)\(/);
  });
  it("the renewal and the public page offer no first inspection choice", () => {
    const renew = server.slice(server.indexOf('sb.rpc("roof_care_renew"'));
    expect(renew.slice(0, 400)).not.toContain("p_first");
    expect(read("src/lib/public-forms.ts")).not.toMatch(/first_visit|FIRST_VISIT_CHOICES/);
  });
});
