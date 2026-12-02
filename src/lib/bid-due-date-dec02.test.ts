/**
 * No new bid without a due date, by any path (owner, Dec 2, 2026: "the attached screenshot shows
 * a bid that was able to be created with no due date for some reason im not sure why.").
 *
 * The bid in his screenshot was a copy made on Nov 9: the copy asked for no due date until that
 * day's fix. Reading every path that makes a row of `bids` on Dec 2 found the copy closed (its
 * popup and the server both want the day) and ONE path still open: "Import old bids", which
 * saved a Bid-Advantage file as a Draft with no day at all.
 *
 * Three parts: the one rule (bid-status.ts bidDueDateProblem), each path's server function
 * against the stand-in database, and a reading of the source that fails when any path inserts a
 * bid without asking the rule first, so a new path cannot forget it.
 *
 * On the code before: the import saved a draft with no day, the rule knew nothing of an import,
 * the copy did not ask the rule (only its input's shape), and the reading below found two paths
 * that never called it.
 *
 * Every name and amount below is made up.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
  BID_DUE_REQUIRED,
  BID_STATUSES,
  bidDueDateProblem,
  importDueProblem,
} from "@/lib/bid-status";
import { duplicateBid, importBids, saveBid } from "@/lib/bids.functions";
import { saveTradeBidWith } from "@/lib/trade-bids.functions";
import { emptySetup } from "@/lib/trade-bid";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;

const ROOT = process.cwd();
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

// ══ 1. the one rule ═════════════════════════════════════════════════════════════════════════

describe("the rule: a new bid carries a due date", () => {
  it("whatever its status, a bid made on the site needs a day", () => {
    for (const status of BID_STATUSES) {
      expect(bidDueDateProblem({ isNew: true, dueDate: null, status })).toBe(BID_DUE_REQUIRED);
      expect(bidDueDateProblem({ isNew: true, dueDate: "", status })).toBe(BID_DUE_REQUIRED);
      expect(bidDueDateProblem({ isNew: true, dueDate: undefined, status })).toBe(BID_DUE_REQUIRED);
      expect(bidDueDateProblem({ isNew: true, dueDate: "2026-12-20", status })).toBeNull();
    }
    expect(BID_DUE_REQUIRED).toBe("Give the bid a due date before saving");
  });
  it("an old bid brought in from a file: one still in play needs a day too", () => {
    for (const status of ["draft", "submitted"]) {
      expect(bidDueDateProblem({ isNew: true, dueDate: null, status, imported: true })).toBe(
        BID_DUE_REQUIRED,
      );
      expect(
        bidDueDateProblem({ isNew: true, dueDate: "2026-12-20", status, imported: true }),
      ).toBeNull();
    }
  });
  it("an old bid that comes in won, lost or unused is a finished job and needs none", () => {
    for (const status of ["won", "lost", "unused"])
      expect(bidDueDateProblem({ isNew: true, dueDate: null, status, imported: true })).toBeNull();
  });
  it("only an import is let off: a bid made on the site as Won still needs its day", () => {
    expect(bidDueDateProblem({ isNew: true, dueDate: null, status: "won" })).toBe(BID_DUE_REQUIRED);
    expect(bidDueDateProblem({ isNew: true, dueDate: null, status: "won", imported: false })).toBe(
      BID_DUE_REQUIRED,
    );
  });
  it("a day that is not a day is refused on every path", () => {
    for (const imported of [true, false])
      expect(
        bidDueDateProblem({ isNew: true, dueDate: "12/20/2026", status: "won", imported }),
      ).toBe("The bid due date must be a day (YYYY-MM-DD)");
  });
  it("names the bid when several come in at once", () => {
    expect(importDueProblem("Gym reroof", BID_DUE_REQUIRED)).toBe(
      '"Gym reroof": Give the bid a due date before saving',
    );
  });
});

// ══ 2. each path, against the stand-in database ═════════════════════════════════════════════

const EST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACC = "55555555-5555-4555-8555-555555555555";
const SRC = "33333333-3333-4333-8333-333333333333";

let env: ReturnType<typeof fakeSupabase>;
beforeEach(() => {
  env = fakeSupabase({
    profiles: [
      {
        id: EST,
        role: "user",
        access: ["estimate"],
        technician: false,
        full_name: "Eve Estimator",
        email: "eve@example.com",
      },
    ],
    crm_accounts: [{ id: ACC, name: "Made-up Schools" }],
    crm_opportunities: [],
    trade_types: [],
    bid_locks: [],
    bids: [
      {
        id: SRC,
        name: "Gym reroof",
        kind: "roof",
        status: "submitted",
        grand_total: 1000,
        data: {},
        lost_reason: null,
        account_id: ACC,
        site_id: null,
        building_id: null,
        roof_id: null,
        folder: null,
        from_job_id: null,
        // A bid from before due dates existed: its copy must not inherit "none".
        due_date: null,
        deleted_at: null,
        created_at: "2026-10-01T12:00:00Z",
        updated_at: "2026-10-01T12:00:00Z",
      },
    ],
  });
});
const call = <T>(fn: unknown, data: Row) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId: EST },
  });
const bids = () => env.tables["bids"]!;
const inserts = () => env.writes.filter((w) => w.table === "bids" && w.op === "insert");

describe("a copy", () => {
  it("is not made without a due date, and none is taken from the bid it copies", async () => {
    for (const data of [{ id: SRC }, { id: SRC, dueDate: "" }, { id: SRC, dueDate: null }])
      expect(() => call(duplicateBid, data)).toThrow();
    expect(inserts()).toEqual([]);
    expect(bids()).toHaveLength(1);
  });
  it("is made with the day it was given", async () => {
    const copy = await call<Row>(duplicateBid, { id: SRC, dueDate: "2026-12-20" });
    expect(copy["due_date"]).toBe("2026-12-20");
    expect(copy["status"]).toBe("draft");
  });
});

describe("a bid saved for the first time", () => {
  it("in the estimator: refused without a day, by the rule's own sentence", async () => {
    await expect(
      call(saveBid, { name: "New job", data: {}, grandTotal: 10, accountId: ACC }),
    ).rejects.toThrow(BID_DUE_REQUIRED);
    await expect(
      call(saveBid, { name: "New job", data: {}, grandTotal: 10, accountId: ACC, dueDate: null }),
    ).rejects.toThrow(BID_DUE_REQUIRED);
    // The Combiner, a bid from a takeoff, an inspection, an opportunity or a PlanSwift file all
    // save through this one function (see the reading below): a status sent with it changes
    // nothing.
    await expect(
      call(saveBid, {
        name: "New job",
        data: {},
        grandTotal: 10,
        accountId: ACC,
        status: "won",
      }),
    ).rejects.toThrow(BID_DUE_REQUIRED);
    expect(inserts()).toEqual([]);
  });
  it("a trade bid: refused without a day too", async () => {
    const data = {
      id: undefined,
      name: "Paint the gym",
      data: {
        trade_type_id: null,
        trade_name: "Painting",
        setup: emptySetup(),
        quantities: {},
        subs: [],
        customer: { name: "Made-up Schools" },
      },
      accountId: ACC,
    };
    await expect(saveTradeBidWith(env.db, EST, data as never)).rejects.toThrow(BID_DUE_REQUIRED);
    expect(inserts()).toEqual([]);
  });
});

describe("old bids brought in from Bid-Advantage files", () => {
  const file = (over: Row = {}): Row => ({
    name: "Old gym job",
    data: {},
    grandTotal: 4200,
    status: "draft",
    createdAt: "2025-03-04T12:00:00.000Z",
    ...over,
  });
  it("a Draft or a Submitted one is not brought in without a due date", async () => {
    for (const status of ["draft", "submitted"]) {
      await expect(call(importBids, { bids: [file({ status })] })).rejects.toThrow(
        '"Old gym job": Give the bid a due date before saving',
      );
      await expect(call(importBids, { bids: [file({ status, dueDate: null })] })).rejects.toThrow(
        BID_DUE_REQUIRED,
      );
    }
    expect(inserts()).toEqual([]);
  });
  it("one missing day stops the whole import: nothing is half brought in", async () => {
    await expect(
      call(importBids, {
        bids: [
          file({ name: "First", dueDate: "2026-12-20" }),
          file({ name: "Second" }),
          file({ name: "Third", status: "won" }),
        ],
      }),
    ).rejects.toThrow('"Second": Give the bid a due date before saving');
    expect(inserts()).toEqual([]);
    expect(bids()).toHaveLength(1);
  });
  it("with its day it comes in, and the day is on the bid", async () => {
    await call(importBids, {
      bids: [
        file({ name: "First", dueDate: "2026-12-20" }),
        file({ name: "Second", status: "submitted", dueDate: "2026-12-22" }),
      ],
    });
    const made = bids().filter((b) => b["id"] !== SRC);
    expect(made.map((b) => [b["name"], b["status"], b["due_date"]])).toEqual([
      ["First", "draft", "2026-12-20"],
      ["Second", "submitted", "2026-12-22"],
    ]);
  });
  it("a won or lost one, the record of a finished job, comes in with none", async () => {
    await call(importBids, {
      bids: [file({ name: "Won job", status: "won" }), file({ name: "Lost job", status: "lost" })],
    });
    const made = bids().filter((b) => b["id"] !== SRC);
    expect(made.map((b) => [b["name"], b["status"], b["due_date"]])).toEqual([
      ["Won job", "won", null],
      ["Lost job", "lost", null],
    ]);
  });
  it("a day that is not a day is refused before anything is read", () => {
    expect(() => call(importBids, { bids: [file({ dueDate: "next week" })] })).toThrow(
      "The bid due date must be a day (YYYY-MM-DD)",
    );
  });
});

// ══ 3. a reading of the source: no path may forget the rule ═════════════════════════════════

/** Every source file of the site, tests left out. */
function sources(dir = resolve(ROOT, "src")): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sources(full));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}
const rel = (p: string) => relative(ROOT, p).split("\\").join("/");

/** A row of `bids` being made: .from("bids") and then .insert( or .upsert(, spaces between. */
const MAKES_A_BID = /\.from\(\s*["'`]bids["'`]\s*\)\s*\.(insert|upsert)\(/g;
/** The rule, asked the way a path that makes a bid must ask it. */
const ASKS_THE_RULE = /bidDueDateProblem\(\{\s*isNew: true,/;
/** Where a server function or a plain exported function starts. */
const UNIT_START = /createServerFn\(|export async function |export function /g;

interface Path {
  file: string;
  /** The server function or function the insert is in. */
  unit: string;
  asks: boolean;
}

/** Every place a bid is made, and whether the rule is asked before it in the same function. */
function pathsThatMakeABid(files: { file: string; text: string }[]): Path[] {
  const out: Path[] = [];
  for (const { file, text } of files) {
    for (const m of text.matchAll(MAKES_A_BID)) {
      const at = m.index!;
      let start = 0;
      for (const u of text.matchAll(UNIT_START)) if (u.index! < at) start = u.index!;
      const before = text.slice(start, at);
      const lineStart = text.lastIndexOf("\n", start) + 1;
      const head = text.slice(lineStart, text.indexOf("\n", start)).trim();
      out.push({ file, unit: head, asks: ASKS_THE_RULE.test(before) });
    }
  }
  return out;
}

describe("every path that makes a bid asks the one due date rule first", () => {
  const found = pathsThatMakeABid(sources().map((f) => ({ file: rel(f), text: read(rel(f)) })));

  it("the reading finds them: a save, an import, a copy and a trade bid", () => {
    expect(found.map((p) => `${p.file} · ${p.unit}`)).toEqual([
      'src/lib/bids.functions.ts · export const saveBid = createServerFn({ method: "POST" })',
      'src/lib/bids.functions.ts · export const importBids = createServerFn({ method: "POST" })',
      'src/lib/bids.functions.ts · export const duplicateBid = createServerFn({ method: "POST" })',
      "src/lib/trade-bids.functions.ts · export async function saveTradeBidWith(",
    ]);
  });
  it("not one of them inserts without asking", () => {
    for (const p of found) expect(p.asks, `${p.file} · ${p.unit}`).toBe(true);
  });
  it("the reading does fail on a path that forgets, however the call is laid out", () => {
    const forgetful = [
      {
        file: "src/lib/new-way.functions.ts",
        text: `export const quickBid = createServerFn({ method: "POST" }).handler(async ({ context }) => {
          const { data } = await context.supabase
            .from("bids")
            .insert({ name: "Quick", status: "draft" });
          return data;
        });`,
      },
      {
        file: "src/lib/other-way.server.ts",
        // Asked for a bid that is already there (isNew: false) is not asking for a new one.
        text: `export async function upsertBid(sb) {
          const p = bidDueDateProblem({ isNew: false, dueDate: null, status: "draft" });
          return sb.from('bids').upsert({ id: "x" });
        }`,
      },
      {
        file: "src/lib/two.functions.ts",
        // The rule asked in one function does not cover the next one in the file.
        text: `export const a = createServerFn().handler(async ({ context, data }) => {
          const p = bidDueDateProblem({ isNew: true, dueDate: data.dueDate, status: "draft" });
          if (p) throw new Error(p);
          return context.supabase.from("bids").insert(data);
        });
        export const b = createServerFn().handler(async ({ context, data }) =>
          context.supabase.from("bids").insert(data),
        );`,
      },
    ];
    expect(pathsThatMakeABid(forgetful).map((p) => [p.file, p.asks])).toEqual([
      ["src/lib/new-way.functions.ts", false],
      ["src/lib/other-way.server.ts", false],
      ["src/lib/two.functions.ts", true],
      ["src/lib/two.functions.ts", false],
    ]);
  });
  it("a bid is made on the server only: no screen writes the table itself", () => {
    const writers = sources()
      .map(rel)
      .filter((f) => /\.from\(\s*["'`]bids["'`]\s*\)/.test(read(f)));
    expect(writers.length).toBeGreaterThan(5);
    for (const f of writers) expect(f, f).toMatch(/^src\/lib\/[^/]+\.(functions|server)\.ts$/);
  });
  it("every screen that starts a bid saves it through those functions", () => {
    // The estimator serves New Bid, the Combiner, a takeoff, an inspection, an opportunity and
    // a PlanSwift file: all of them are one Save, through saveBid.
    const callers = (fn: string) =>
      sources()
        .map(rel)
        .filter((f) => new RegExp(`useServerFn\\(${fn}\\)`).test(read(f)))
        .sort();
    expect(callers("saveBid")).toEqual(["src/routes/estimate.tsx"]);
    expect(callers("saveTradeBid")).toEqual(["src/components/trade/trade-bid-screen.tsx"]);
    expect(callers("importBids")).toEqual(["src/components/import-bax-dialog.tsx"]);
    expect(callers("duplicateBid")).toEqual([
      "src/components/trade/trade-bids-list.tsx",
      "src/routes/bids.tsx",
    ]);
    expect(read("src/components/import-planswift-dialog.tsx")).toContain(
      'void navigate({ to: "/estimate", search: { planswift: id } });',
    );
  });
  it("the database makes no bid by itself: no file inserts into the table", () => {
    const dir = resolve(ROOT, "supabase/migrations");
    for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
      const sql = readFileSync(join(dir, name), "utf8");
      expect(sql, name).not.toMatch(/insert\s+into\s+(public\.)?"?bids"?[\s(]/i);
    }
  });
  it("bringing a deleted bid back is not a new bid: it writes no row", () => {
    const fn = flat(read("src/lib/bids.functions.ts"));
    const restore = fn.slice(
      fn.indexOf("export const restoreBid"),
      fn.indexOf("export const purgeBid"),
    );
    expect(restore).toContain(".update({ deleted_at: null })");
    expect(restore).not.toContain(".insert(");
  });
});

describe("the three paths in the code", () => {
  const fn = flat(read("src/lib/bids.functions.ts"));
  it("the copy asks the rule as well as checking its input's shape", () => {
    const copy = fn.slice(
      fn.indexOf("export const duplicateBid"),
      fn.indexOf("export const renameBid = "),
    );
    expect(copy).toContain(
      'const dueProblem = bidDueDateProblem({ isNew: true, dueDate: data.dueDate, status: "draft" }); if (dueProblem) throw new Error(dueProblem);',
    );
    expect(copy.indexOf("bidDueDateProblem(")).toBeLessThan(copy.indexOf('.from("bids").insert('));
  });
  it("the import asks it for every bid before any is written, and writes the day", () => {
    const imp = fn.slice(
      fn.indexOf("export const importBids"),
      fn.indexOf("export const setBidFolder"),
    );
    expect(imp).toContain(
      "const dueProblem = bidDueDateProblem({ isNew: true, dueDate: b.dueDate ?? null, status: b.status, imported: true, }); if (dueProblem) throw new Error(importDueProblem(b.name, dueProblem));",
    );
    expect(imp).toContain("due_date: b.dueDate || null,");
    expect(imp.indexOf("bidDueDateProblem(")).toBeLessThan(imp.indexOf(".insert(rows)"));
  });
  it("the import popup asks for the day, blank to start, and says the same sentence", () => {
    const dlg = flat(read("src/components/import-bax-dialog.tsx"));
    expect(dlg).toContain(
      "bidDueDateProblem({ isNew: true, dueDate: due[p.fileName] || null, status: p.conversion!.status, imported: true, })",
    );
    // Only a bid that comes in still in play has the box.
    expect(dlg).toContain(
      '{!bidIsClosed(c!.status) && ( <div className="flex flex-wrap items-center gap-2" data-field="import-due" >',
    );
    expect(dlg).toContain('value={due[p.fileName] ?? ""}');
    expect(dlg).toContain("const [due, setDue] = useState<Record<string, string>>({});");
    // Pressed with a day missing: said out loud, the box marked, nothing sent.
    expect(dlg).toContain(
      "if (missing) { setDueTried(true); toast.error(importDueProblem(missing.conversion!.name, dueProblemOf(missing)!)); return; }",
    );
    expect(dlg).toContain("...(due[p.fileName] ? { dueDate: due[p.fileName] } : {}),");
  });
});
