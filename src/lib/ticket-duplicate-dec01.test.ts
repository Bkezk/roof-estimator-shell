/**
 * The same ticket made twice (owner, Dec 1, 2026: "if someone makes the same ticket for the same
 * property within 24 hours we need a popup that says are you sure so we dont duplicate tickets
 * unintentionally.").
 *
 * Three parts: the rule and its words (lib/ticket-duplicate.ts), the server's lookup against a
 * stand-in database (lib/ticket-duplicate.server.ts), and a reading of the source that fails
 * when a path that makes a ticket does not ask. Nothing here exists in the code before: the
 * rule file is new, and no path asked.
 *
 * Every name, number and time below is made up.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  DUPLICATE_CANCEL,
  DUPLICATE_MAKE,
  DUPLICATE_SHOWN,
  DUPLICATE_TITLE,
  DUPLICATE_WINDOW_MS,
  duplicateAskOf,
  duplicateOpenLabel,
  duplicateOpenSearch,
  duplicateScope,
  duplicateSentence,
  isDuplicateAnswer,
  isSameTicket,
  madeAnywayNote,
  makerName,
  sameTicketsOf,
  type TicketDuplicateAsk,
  type TicketOnFile,
} from "@/lib/ticket-duplicate";
import { duplicateTicketAsk, noteMadeAnyway } from "@/lib/ticket-duplicate.server";

const SITE = "11111111-1111-4111-8111-111111111111";
const OTHER_SITE = "22222222-2222-4222-8222-222222222222";
const ACCOUNT = "33333333-3333-4333-8333-333333333333";
const OTHER_ACCOUNT = "44444444-4444-4444-8444-444444444444";

/** 3:00 PM on Dec 1, 2026 on the office's clock (Eastern, UTC-5). */
const NOW = new Date("2026-12-01T20:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const HOUR = 60 * 60 * 1000;

let seq = 0;
function ticket(over: Partial<TicketOnFile> = {}): TicketOnFile {
  seq += 1;
  return {
    id: `t-${seq}`,
    number: 7000 + seq,
    service_type: "repair",
    account_id: ACCOUNT,
    site_id: SITE,
    created_at: ago(HOUR),
    deleted_at: null,
    roof_care_visit_id: null,
    ...over,
  };
}
const NEXT = { service_type: "repair", account_id: ACCOUNT, site_id: SITE };

describe("the rule: the same type at the same property in the last 24 hours", () => {
  it("is 24 hours", () => {
    expect(DUPLICATE_WINDOW_MS).toBe(24 * HOUR);
  });
  it("a ticket made an hour ago is the same ticket", () => {
    expect(isSameTicket(NEXT, ticket(), NOW)).toBe(true);
  });
  it("the window's edge: exactly 24 hours ago still counts, a moment older does not", () => {
    expect(isSameTicket(NEXT, ticket({ created_at: ago(24 * HOUR) }), NOW)).toBe(true);
    expect(isSameTicket(NEXT, ticket({ created_at: ago(24 * HOUR - 1) }), NOW)).toBe(true);
    expect(isSameTicket(NEXT, ticket({ created_at: ago(24 * HOUR + 1) }), NOW)).toBe(false);
    expect(isSameTicket(NEXT, ticket({ created_at: ago(48 * HOUR) }), NOW)).toBe(false);
  });
  it("a ticket made this very moment counts, and so does one a clock put a little ahead", () => {
    expect(isSameTicket(NEXT, ticket({ created_at: ago(0) }), NOW)).toBe(true);
    expect(isSameTicket(NEXT, ticket({ created_at: ago(-2000) }), NOW)).toBe(true);
  });
  it("another type is not the same ticket", () => {
    for (const service_type of ["warranty", "inspection", "other"])
      expect(isSameTicket(NEXT, ticket({ service_type }), NOW)).toBe(false);
    expect(
      isSameTicket(
        { ...NEXT, service_type: "inspection" },
        ticket({ service_type: "inspection" }),
        NOW,
      ),
    ).toBe(true);
  });
  it("another property is not the same ticket, whoever the customer is", () => {
    expect(isSameTicket(NEXT, ticket({ site_id: OTHER_SITE }), NOW)).toBe(false);
    expect(isSameTicket(NEXT, ticket({ site_id: null }), NOW)).toBe(false);
    // The property decides: the customer's id on the older row is not read.
    expect(isSameTicket(NEXT, ticket({ account_id: OTHER_ACCOUNT }), NOW)).toBe(true);
  });
  it("a deleted ticket is not there any more", () => {
    expect(isSameTicket(NEXT, ticket({ deleted_at: ago(60_000) }), NOW)).toBe(false);
  });
  it("any stage counts: the rule does not read the stage at all", () => {
    const closed = { ...ticket(), stage: "closed" } as TicketOnFile;
    expect(isSameTicket(NEXT, closed, NOW)).toBe(true);
  });
  it("a plan inspection the site made itself counts as one already there", () => {
    const next = { ...NEXT, service_type: "inspection" };
    const made = ticket({ service_type: "inspection", roof_care_visit_id: "visit-1" });
    expect(isSameTicket(next, made, NOW)).toBe(true);
  });
  it("a time that is not a time is never a match", () => {
    expect(isSameTicket(NEXT, ticket({ created_at: "soon" }), NOW)).toBe(false);
  });
});

describe("a ticket with no property", () => {
  const next = { service_type: "repair", account_id: ACCOUNT, site_id: null };
  it("is compared by its customer", () => {
    expect(duplicateScope(next)).toEqual({ by: "customer", account_id: ACCOUNT });
    expect(duplicateScope(NEXT)).toEqual({ by: "property", site_id: SITE });
  });
  it("matches the same customer's ticket of that type that also has no property", () => {
    expect(isSameTicket(next, ticket({ site_id: null }), NOW)).toBe(true);
  });
  it("does not match that customer's ticket at a property, or another customer's", () => {
    expect(isSameTicket(next, ticket({ site_id: SITE }), NOW)).toBe(false);
    expect(isSameTicket(next, ticket({ site_id: null, account_id: OTHER_ACCOUNT }), NOW)).toBe(
      false,
    );
    expect(isSameTicket(next, ticket({ site_id: null, service_type: "warranty" }), NOW)).toBe(
      false,
    );
  });
  it("no customer and no property: never asked", () => {
    const nobody = { service_type: "repair", account_id: null, site_id: null };
    expect(duplicateScope(nobody)).toBeNull();
    expect(isSameTicket(nobody, ticket({ site_id: null, account_id: null }), NOW)).toBe(false);
    expect(duplicateScope({ service_type: "repair" })).toBeNull();
  });
});

describe("what was found", () => {
  it("is every match, the newest first", () => {
    const old = ticket({ created_at: ago(20 * HOUR) });
    const fresh = ticket({ created_at: ago(HOUR) });
    const mid = ticket({ created_at: ago(5 * HOUR) });
    const out = sameTicketsOf(
      NEXT,
      [old, ticket({ service_type: "warranty" }), fresh, ticket({ deleted_at: ago(1) }), mid],
      NOW,
    );
    expect(out.map((t) => t.id)).toEqual([fresh.id, mid.id, old.id]);
  });
  it("names at most three and counts the rest", () => {
    const rows = [1, 2, 3, 4, 5].map((h) => ticket({ created_at: ago(h * HOUR) }));
    const ask = duplicateAskOf(NEXT, rows)!;
    expect(DUPLICATE_SHOWN).toBe(3);
    expect(ask.tickets.map((t) => t.number)).toEqual(rows.slice(0, 3).map((t) => t.number));
    expect(ask.more).toBe(2);
    expect(ask.where).toBe("property");
    expect(ask.service_type).toBe("repair");
  });
  it("is nothing when nothing matched, or when there is nothing to compare by", () => {
    expect(duplicateAskOf(NEXT, [])).toBeNull();
    expect(duplicateAskOf({ service_type: "repair" }, [ticket()])).toBeNull();
  });
  it("carries a ticket's number, time and maker, and nothing else of it", () => {
    const row = {
      ...ticket(),
      by_name: "Pat Example",
      customer_name: "Somebody Else",
      description: "A leak",
    };
    const ask = duplicateAskOf(NEXT, [row])!;
    expect(Object.keys(ask.tickets[0]!).sort()).toEqual(
      ["by_name", "care", "created_at", "id", "number"].sort(),
    );
    expect(JSON.stringify(ask)).not.toContain("Somebody Else");
    expect(JSON.stringify(ask)).not.toContain("A leak");
  });
  it("leaves the maker out when the activity does not name a person", () => {
    expect(makerName("Pat Example")).toBe("Pat Example");
    expect(makerName("  Pat Example ")).toBe("Pat Example");
    for (const none of [null, undefined, "", "  ", "system", "System", "Unknown user"])
      expect(makerName(none)).toBeNull();
  });
  it("a plan's own inspection names the plan, not a person", () => {
    const next = { ...NEXT, service_type: "inspection" };
    const row = {
      ...ticket({ service_type: "inspection", roof_care_visit_id: "visit-1" }),
      by_name: "Pat Example",
    };
    const t = duplicateAskOf(next, [row])!.tickets[0]!;
    expect(t.care).toBe(true);
    expect(t.by_name).toBeNull();
  });
  it("the answer is told apart from a ticket that was made", () => {
    const ask = duplicateAskOf(NEXT, [ticket()])!;
    expect(isDuplicateAnswer({ duplicate_ask: ask })).toBe(true);
    expect(isDuplicateAnswer({ id: "t-1", number: 7001 })).toBe(false);
    expect(isDuplicateAnswer(null)).toBe(false);
    expect(isDuplicateAnswer({ duplicate_ask: null })).toBe(false);
  });
});

describe("the popup's words", () => {
  const one = (over: Partial<TicketDuplicateAsk> = {}): TicketDuplicateAsk => ({
    where: "property",
    service_type: "repair",
    tickets: [
      {
        id: "a",
        number: 6080,
        // 2:14 PM on the office's clock.
        created_at: "2026-12-01T19:14:00Z",
        by_name: "Pat Example",
        care: false,
      },
    ],
    more: 0,
    ...over,
  });
  it("the title and the three buttons", () => {
    expect(DUPLICATE_TITLE).toBe("Are you sure?");
    expect(DUPLICATE_MAKE).toBe("Make it anyway");
    expect(DUPLICATE_CANCEL).toBe("Cancel");
    expect(duplicateOpenLabel(6080)).toBe("Open #6080");
  });
  it("one ticket, made today: the office's time and who made it", () => {
    expect(duplicateSentence(one(), NOW)).toBe(
      "A repair ticket for this property was already made today: #6080, made at 2:14 PM by Pat Example.",
    );
  });
  it("the maker is left out when nothing reliable is kept", () => {
    const ask = one();
    ask.tickets[0]!.by_name = null;
    expect(duplicateSentence(ask, NOW)).toBe(
      "A repair ticket for this property was already made today: #6080, made at 2:14 PM.",
    );
  });
  it("yesterday is the office's yesterday, not the server's", () => {
    // 10:30 PM on Nov 30 in the office; already Dec 1 by the server's clock (UTC).
    const ask = one();
    ask.tickets[0]!.created_at = "2026-12-01T03:30:00Z";
    expect(duplicateSentence(ask, NOW)).toBe(
      "A repair ticket for this property was already made yesterday: #6080, made at 10:30 PM by Pat Example.",
    );
  });
  it("each type reads as a sentence", () => {
    expect(duplicateSentence(one({ service_type: "inspection" }), NOW)).toMatch(
      /^An inspection ticket for this property was already made today: /,
    );
    expect(duplicateSentence(one({ service_type: "warranty" }), NOW)).toMatch(
      /^A warranty ticket for this property was /,
    );
    expect(duplicateSentence(one({ service_type: "other" }), NOW)).toMatch(
      /^A ticket of the type Other for this property was /,
    );
  });
  it("a plan's own inspection says so", () => {
    const ask = one({ service_type: "inspection" });
    ask.tickets[0] = { ...ask.tickets[0]!, by_name: null, care: true };
    expect(duplicateSentence(ask, NOW)).toBe(
      "An inspection ticket for this property was already made today: #6080, made at 2:14 PM for a Roof Care plan.",
    );
  });
  it("a ticket with no property says so", () => {
    expect(duplicateSentence(one({ where: "customer" }), NOW)).toBe(
      "A repair ticket for this customer, with no property, was already made today: #6080, made at 2:14 PM by Pat Example.",
    );
  });
  const several = (): TicketDuplicateAsk =>
    one({
      tickets: [
        {
          id: "c",
          number: 6082,
          created_at: "2026-12-01T19:14:00Z",
          by_name: "Pat Example",
          care: false,
        },
        { id: "b", number: 6081, created_at: "2026-12-01T15:05:00Z", by_name: null, care: false },
        {
          id: "a",
          number: 6080,
          created_at: "2026-12-01T14:00:00Z",
          by_name: "Sam Sample",
          care: false,
        },
      ],
    });
  it("several on one day are listed the newest first", () => {
    expect(duplicateSentence(several(), NOW)).toBe(
      "3 repair tickets for this property were already made today: #6082, made at 2:14 PM by Pat Example; #6081, made at 10:05 AM; #6080, made at 9:00 AM by Sam Sample.",
    );
  });
  it("several over two days say the day beside each", () => {
    const ask = several();
    ask.tickets[2]!.created_at = "2026-11-30T21:50:00Z";
    expect(duplicateSentence(ask, NOW)).toBe(
      "3 repair tickets for this property were already made in the last 24 hours: #6082, made today at 2:14 PM by Pat Example; #6081, made today at 10:05 AM; #6080, made yesterday at 4:50 PM by Sam Sample.",
    );
  });
  it("more than three: the three newest and how many more", () => {
    const ask = several();
    ask.more = 2;
    expect(duplicateSentence(ask, NOW)).toBe(
      "5 repair tickets for this property were already made in the last 24 hours: #6082, made today at 2:14 PM by Pat Example; #6081, made today at 10:05 AM; #6080, made today at 9:00 AM by Sam Sample; and 2 more.",
    );
  });
  it("plain words: no dash, no arrow, no jargon", () => {
    for (const s of [duplicateSentence(one(), NOW), duplicateSentence(several(), NOW)])
      expect(s).not.toMatch(/[—–→]|duplicate|site_id|service_type/i);
  });
  it("the line on the new ticket's activity", () => {
    expect(madeAnywayNote(one())).toBe(
      "Made although #6080 was made for this property in the last 24 hours.",
    );
    expect(madeAnywayNote(several())).toBe(
      "Made although #6082, #6081 and #6080 were made for this property in the last 24 hours.",
    );
    expect(madeAnywayNote({ ...several(), more: 2 })).toBe(
      "Made although #6082, #6081, #6080 and 2 more were made for this property in the last 24 hours.",
    );
    expect(madeAnywayNote(one({ where: "customer" }))).toBe(
      "Made although #6080 was made for this customer, with no property, in the last 24 hours.",
    );
  });
  it("Open goes to the ticket; a technician and nothing more opens it at its close-out", () => {
    expect(duplicateOpenSearch(false, "a")).toEqual({ id: "a" });
    expect(duplicateOpenSearch(true, "a")).toEqual({ id: "a", closeout: 1 });
  });
});

// ── The server's lookup, against a stand-in database ───────────────────────────────────────────

type Row = Record<string, unknown>;
type Filter = { op: "eq" | "is" | "gte" | "in"; col: string; val: unknown };

function standIn(tables: Record<string, Row[]>, fail: Record<string, string> = {}) {
  const read: string[] = [];
  const inserted: { table: string; row: Row }[] = [];
  const from = (table: string) => {
    const filters: Filter[] = [];
    const result = () => {
      read.push(table);
      if (fail[table]) return { data: null, error: { message: fail[table] } };
      const rows = (tables[table] ?? []).filter((r) =>
        filters.every((f) => {
          const v = r[f.col];
          if (f.op === "eq") return v === f.val;
          if (f.op === "is") return (v ?? null) === f.val;
          if (f.op === "gte") return String(v) >= String(f.val);
          return (f.val as unknown[]).includes(v);
        }),
      );
      return { data: rows, error: null };
    };
    const b: Record<string, unknown> = {};
    const chain = (op: Filter["op"]) => (col: string, val: unknown) => {
      filters.push({ op, col, val });
      return b;
    };
    Object.assign(b, {
      select: () => b,
      eq: chain("eq"),
      is: chain("is"),
      gte: chain("gte"),
      in: chain("in"),
      order: () => b,
      limit: () => b,
      insert: (row: Row) => {
        inserted.push({ table, row });
        return Promise.resolve({ error: fail[`${table}:insert`] ? { message: "no" } : null });
      },
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
        Promise.resolve(result()).then(ok, bad),
    });
    return b;
  };
  return { sb: { from } as never, read, inserted };
}

describe("the server's lookup", () => {
  const made = ticket({ created_at: ago(2 * HOUR) });
  const events = [
    { service_job_id: made.id, kind: "stage", by_name: "Pat Example", at: ago(2 * HOUR) },
    // A later change of stage by somebody else is not who made it.
    { service_job_id: made.id, kind: "stage", by_name: "Sam Sample", at: ago(HOUR) },
    { service_job_id: made.id, kind: "note", by_name: "Lee Sample", at: ago(3 * HOUR) },
  ].sort((a, b) => a.at.localeCompare(b.at));
  const tables = {
    service_jobs: [
      made,
      ticket({ service_type: "warranty" }),
      ticket({ site_id: OTHER_SITE }),
      ticket({ deleted_at: ago(1) }),
      ticket({ created_at: ago(30 * HOUR) }),
    ] as Row[],
    service_job_events: events as Row[],
  };

  it("not confirmed: the caller is stopped, with what was found and who made it", async () => {
    const { sb, inserted } = standIn(tables);
    const out = await duplicateTicketAsk(sb, NEXT, undefined, NOW);
    expect(out.stop).not.toBeNull();
    expect(out.stop!.duplicate_ask.tickets).toEqual([
      {
        id: made.id,
        number: made.number,
        created_at: made.created_at,
        by_name: "Pat Example",
        care: false,
      },
    ]);
    expect(out.stop!.duplicate_ask.more).toBe(0);
    expect(out.found).toEqual(out.stop!.duplicate_ask);
    // Nothing is written by asking.
    expect(inserted).toEqual([]);
  });
  it("confirmed: the caller goes on, and keeps what was found for the activity line", async () => {
    const { sb } = standIn(tables);
    const out = await duplicateTicketAsk(sb, NEXT, true, NOW);
    expect(out.stop).toBeNull();
    expect(out.found!.tickets.map((t) => t.number)).toEqual([made.number]);
  });
  it("nothing like it on file: not stopped, nothing to note", async () => {
    const { sb } = standIn(tables);
    const out = await duplicateTicketAsk(sb, { ...NEXT, service_type: "other" }, undefined, NOW);
    expect(out).toEqual({ stop: null, found: null });
  });
  it("no customer and no property: the database is not even asked", async () => {
    const { sb, read } = standIn(tables);
    const out = await duplicateTicketAsk(sb, { service_type: "repair" }, undefined, NOW);
    expect(out).toEqual({ stop: null, found: null });
    expect(read).toEqual([]);
  });
  it("no property: only that customer's tickets with no property", async () => {
    const bare = ticket({ site_id: null, created_at: ago(HOUR) });
    const { sb } = standIn({ ...tables, service_jobs: [...tables.service_jobs, bare as Row] });
    const out = await duplicateTicketAsk(
      sb,
      { service_type: "repair", account_id: ACCOUNT, site_id: null },
      undefined,
      NOW,
    );
    expect(out.stop!.duplicate_ask.where).toBe("customer");
    expect(out.stop!.duplicate_ask.tickets.map((t) => t.id)).toEqual([bare.id]);
  });
  it("a lookup that fails is said, and the ticket is not made on it", async () => {
    const { sb } = standIn(tables, { service_jobs: "the connection dropped" });
    await expect(duplicateTicketAsk(sb, NEXT, undefined, NOW)).rejects.toThrow(
      /Could not check for a ticket already made .*the connection dropped/,
    );
  });
  it("the names could not be read: still asked, with the names left out", async () => {
    const { sb } = standIn(tables, { service_job_events: "no" });
    const out = await duplicateTicketAsk(sb, NEXT, undefined, NOW);
    expect(out.stop!.duplicate_ask.tickets[0]!.by_name).toBeNull();
  });
  it("Make it anyway writes one note on the new ticket, and nothing when nothing was found", async () => {
    const { sb, inserted } = standIn(tables);
    const { found } = await duplicateTicketAsk(sb, NEXT, true, NOW);
    await noteMadeAnyway(sb, "new-ticket", found, { id: "user-1", name: "Lee Sample" });
    expect(inserted).toEqual([
      {
        table: "service_job_events",
        row: {
          service_job_id: "new-ticket",
          kind: "note",
          note: `Made although #${made.number} was made for this property in the last 24 hours.`,
          by_user: "user-1",
          by_name: "Lee Sample",
          meta: { duplicate_of: [made.id] },
        },
      },
    ]);
    await noteMadeAnyway(sb, "another", null, { id: "user-1", name: "Lee Sample" });
    expect(inserted).toHaveLength(1);
  });
});

// ── Every path that makes a ticket asks ────────────────────────────────────────────────────────

const ROOT = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

/** Every source file of the app that is not a test and not generated. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (
      /\.(ts|tsx)$/.test(name) &&
      !/\.test\.(ts|tsx)$/.test(name) &&
      !full.endsWith(join("integrations", "supabase", "types.ts")) &&
      !name.endsWith(".gen.ts")
    )
      out.push(full);
  }
  return out;
}

/**
 * Every place in the app's code that inserts a `service_jobs` row: the file, and the text of the
 * server function around the insert (from its `createServerFn(` to the next one).
 */
type TicketInsert = { file: string; text: string; before: string; after: string };
function ticketInserts(): TicketInsert[] {
  const found: TicketInsert[] = [];
  for (const full of sourceFiles(resolve(ROOT, "src"))) {
    const text = readFileSync(full, "utf8");
    const write = /\.(insert|upsert)\(/g;
    for (let m = write.exec(text); m; m = write.exec(text)) {
      // The table this write is on: the nearest `.from("…")` in front of it.
      const head = text.slice(0, m.index);
      const table = [...head.matchAll(/\.from\(\s*["'`]([a-z_]+)["'`]\s*\)/g)].at(-1);
      if (!table || table[1] !== "service_jobs") continue;
      // …and nothing but white space between that `.from()` and this write.
      if (head.slice(table.index! + table[0].length).trim() !== "") continue;
      const start = head.lastIndexOf("createServerFn(");
      const next = text.indexOf("createServerFn(", m.index);
      found.push({
        file: relative(ROOT, full).split("\\").join("/"),
        text,
        before: text.slice(Math.max(0, start), m.index),
        after: text.slice(m.index, next === -1 ? undefined : next),
      });
    }
  }
  return found;
}

describe("every path where a person makes a ticket asks first", () => {
  const inserts = ticketInserts();

  it("the paths: the ticket form's save and the repair ticket from an inspection", () => {
    // A new path shows up here by itself: it is then held to the same rule below. This list is
    // only so that the reading above is known to find the two there are today.
    expect(inserts.map((i) => i.file).sort()).toEqual([
      "src/lib/service-inspection.functions.ts",
      "src/lib/service.functions.ts",
    ]);
  });

  it.each(inserts.map((i) => [i.file, i] as const))(
    "%s asks through the one helper, stops on its answer, and notes the yes",
    (_file, ins) => {
      // In a server function, with the person's own answer in what it takes.
      expect(ins.before).toContain("createServerFn(");
      expect(ins.text).toMatch(/confirm_duplicate: z\.boolean\(\)\.optional\(\)/);
      // Asked before the insert, through the shared helper…
      const asked = ins.before.lastIndexOf("const same = await duplicateTicketAsk(");
      expect(asked).toBeGreaterThan(-1);
      // …and stopped on its answer before anything is written: no other write in between.
      const between = ins.before.slice(asked);
      expect(between).toMatch(/const same = await duplicateTicketAsk\(/);
      expect(between).toMatch(/if \(same\.stop\) return same\.stop;/);
      expect(between).not.toMatch(/\.(insert|update|upsert|delete|rpc)\(/);
      // The person's yes is what is handed to it, not a constant.
      expect(between).toMatch(/duplicateTicketAsk\([\s\S]*?confirm_duplicate,?\s*\)/);
      expect(between).not.toMatch(/duplicateTicketAsk\([^;]*\btrue\b[^;]*\);/);
      // After the insert: the choice goes on the new ticket's activity.
      expect(ins.after).toMatch(/await noteMadeAnyway\(sb, \w+\.id, same\.found, /);
    },
  );

  it("both server files take the helper from the one place", () => {
    for (const f of ["src/lib/service.functions.ts", "src/lib/service-inspection.functions.ts"])
      expect(read(f)).toContain(
        'import { duplicateTicketAsk, noteMadeAnyway } from "@/lib/ticket-duplicate.server";',
      );
  });

  it("saving a ticket that exists never asks: the question sits after the update's return", () => {
    const src = read("src/lib/service.functions.ts");
    const start = src.indexOf("export const saveServiceJob = createServerFn(");
    const body = src.slice(start, src.indexOf("createServerFn(", start + 60));
    const update = body.indexOf("if (id) {");
    const create = body.indexOf("const createProblem = stageProblem(p, stage);");
    const asked = body.indexOf("await duplicateTicketAsk(");
    expect(update).toBeGreaterThan(-1);
    expect(create).toBeGreaterThan(update);
    expect(asked).toBeGreaterThan(create);
    expect(body.match(/duplicateTicketAsk\(/g)).toHaveLength(1);
    // What is compared is what is about to be written: the patch's type, customer and property.
    expect(body).toContain("await duplicateTicketAsk(sb, patch, data.confirm_duplicate);");
  });

  it("no other server function makes a ticket through a database function a person calls", () => {
    // The database makes tickets in one function only, for a Roof Care plan's inspections
    // (roof_care_make_tickets). Those are the site's own and are not asked. A new database
    // function that inserts a ticket fails here until somebody decides whether it asks.
    const dir = resolve(ROOT, "supabase/migrations");
    const makers = new Set<string>();
    for (const name of readdirSync(dir).filter((n) => n.endsWith(".sql"))) {
      const sql = readFileSync(join(dir, name), "utf8");
      const ins = /insert\s+into\s+(?:public\.)?service_jobs\b/gi;
      for (let m = ins.exec(sql); m; m = ins.exec(sql)) {
        const fn = [
          ...sql.slice(0, m.index).matchAll(/create\s+(?:or\s+replace\s+)?function\s+([\w.]+)/gi),
        ].at(-1);
        makers.add(fn ? fn[1]!.replace(/^public\./, "") : `${name} (outside a function)`);
      }
    }
    expect([...makers]).toEqual(["roof_care_make_tickets"]);
  });
});

describe("the lookup's own file", () => {
  const src = read("src/lib/ticket-duplicate.server.ts");
  it("decides by the one rule and reads no more of a ticket than the rule needs", () => {
    expect(src).toContain("sameTicketsOf(next,");
    expect(src).toContain(
      '"id, number, service_type, account_id, site_id, created_at, deleted_at, roof_care_visit_id"',
    );
    expect(src).not.toMatch(/select\(\s*"\*"\s*\)/);
    expect(src).not.toMatch(/customer_name|description|site_address/);
  });
  it("uses the caller's own client and sends no notice", () => {
    expect(src).not.toMatch(/supabaseAdmin|serverClient|notify\(/);
    expect(src).not.toMatch(/from "@\/lib\/notify/);
  });
  it("writes the yes as a note, the kind the ticket's other activity lines are", () => {
    expect(src).toMatch(/kind: "note",\s*note: madeAnywayNote\(found\)/);
  });
});

describe("the screens", () => {
  const dialog = read("src/components/service/ticket-duplicate-dialog.tsx");
  it("one popup: the title, the sentence and three buttons, all from the rule file", () => {
    expect(dialog).toContain("{DUPLICATE_TITLE}");
    expect(dialog).toContain("duplicateSentence(shown, new Date())");
    expect(dialog).toContain("{DUPLICATE_CANCEL}");
    expect(dialog).toContain("{duplicateOpenLabel(newest.number)}");
    expect(dialog).toContain("{DUPLICATE_MAKE}");
    // Three buttons and no more.
    expect(dialog.match(/data-action="/g)).toHaveLength(3);
    for (const hook of ["duplicate-cancel", "duplicate-open", "duplicate-make"])
      expect(dialog).toContain(`data-action="${hook}"`);
    expect(dialog).toContain('data-dialog="ticket-duplicate"');
  });
  it("Open goes where this person opens a ticket", () => {
    expect(dialog).toContain("duplicateOpenSearch(isFieldOnly(profile), newest.id)");
  });
  it.each([
    ["src/components/service-page.tsx", "save.mutate({ confirmDuplicate: true })"],
    ["src/components/service/inspection-section.tsx", "create.mutate({ confirmDuplicate: true })"],
  ])("%s shows it and sends the same request again with the yes", (file, again) => {
    const src = read(file);
    expect(src).toContain("<TicketDuplicateDialog");
    expect(src).toContain("if (isDuplicateAnswer(row)) {");
    expect(src).toContain("setSameAsk(row.duplicate_ask);");
    expect(src).toContain(again);
    expect(src).toMatch(/confirmDuplicate \? \{ confirm_duplicate: true \} : \{\}/);
    // The popup is the shared one: no screen draws its own.
    expect(src).not.toContain("DUPLICATE_TITLE");
  });
  it("the ticket form sends the yes for a new ticket only", () => {
    expect(read("src/components/service-page.tsx")).toContain(
      "...(!job && v?.confirmDuplicate ? { confirm_duplicate: true } : {}),",
    );
  });
});

describe("which button is lit", () => {
  // The main session, Dec 1, 2026, after seeing the popup on a phone: "Make it anyway" was the
  // lit button and sat on top. The safe press is the lit one now, and it is last in the row, so
  // it is the top one on a phone.
  const dialog = read("src/components/service/ticket-duplicate-dialog.tsx").replace(/\s+/g, " ");
  it("Make it anyway is the plain button", () => {
    expect(dialog).toMatch(
      /<AlertDialogAction className=\{buttonVariants\(\{ variant: "outline" \}\)\} disabled=\{busy\} data-action="duplicate-make"/,
    );
  });
  it("Open the ticket already there is the lit one, and comes last", () => {
    const open = dialog.indexOf('data-action="duplicate-open"');
    expect(open).toBeGreaterThan(dialog.indexOf('data-action="duplicate-make"'));
    expect(dialog).toMatch(/<Button type="button" disabled=\{busy\} data-action="duplicate-open"/);
  });
});
