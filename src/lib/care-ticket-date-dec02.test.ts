/**
 * A plan inspection's ticket can be given a day once its plan is over (owner, Dec 2, 2026:
 * "also check for other dead ends like this and stop workflows in their tracks", then of the
 * audit's number 11: "11. go").
 *
 * The morning run ends a plan as Expired and keeps the ticket of an inspection still owed.
 * Giving that ticket a day past the inspection's last day was refused with "… press Care Plan
 * on the ticket and push it back", and push back answers "This plan has ended". The rule is the
 * database's alone (service_jobs_care_plan_rule): no TypeScript repeats it, so the proof here
 * is of the file that changes it.
 *
 * The file patches the function in place, the way 20261202600000 does: several Roof Care
 * functions on the live database differ from the migration files, so nothing may be replaced
 * from a file. The test reads the function as the newest file that defines it left it, makes
 * the file's one replacement on it, and reads the result.
 *
 * None of this passes on the code before: the file did not exist.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = "supabase/migrations";
const FILE = "20261202900000_care_ticket_date_only_while_in_force.sql";
const sql = readFileSync(join(DIR, FILE), "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

/** A plain SQL string as written in the file: '' is one quote. */
const plain = (s: string) => s.replace(/''/g, "'");
/** The value of `v_old text := '…';` */
const oldPiece = plain(/v_old text := '((?:[^']|'')*)';/.exec(sql)![1]!);
/** The value of `v_new text := E'…' || E'…' …;`: each piece, with \n and '' read as SQL does. */
const newPiece = (() => {
  const from = sql.indexOf("v_new text :=");
  const to = sql.indexOf("\nbegin", from);
  const pieces = [...sql.slice(from, to).matchAll(/E'((?:[^']|'')*)'/g)].map((m) => m[1]!);
  return plain(pieces.join("")).replace(/\\n/g, "\n");
})();

/** The function as the newest file that defines it left it. */
const newestDefinition = (() => {
  const files = readdirSync(DIR)
    .filter((f) => f.endsWith(".sql") && f < FILE)
    .sort();
  let found: { file: string; body: string } | null = null;
  for (const f of files) {
    const text = readFileSync(join(DIR, f), "utf8");
    const at = text.indexOf("create or replace function public.service_jobs_care_plan_rule()");
    if (at < 0) continue;
    const start = text.indexOf("$$", at);
    const end = text.indexOf("$$;", start + 2);
    found = { file: f, body: text.slice(start + 2, end) };
  }
  return found!;
})();

describe("the file changes the rule in place and replaces nothing", () => {
  it("reads the function as it stands and replaces one piece", () => {
    expect(sql).toContain("select pg_get_functiondef(p.oid) into v_def");
    expect(sql).toContain("p.proname = 'service_jobs_care_plan_rule'");
    expect(sql).toContain("execute replace(v_def, v_old, v_new);");
  });
  it("writes no function and no trigger of its own", () => {
    expect(sql.toLowerCase()).not.toContain("create or replace function");
    expect(sql.toLowerCase()).not.toContain("create function");
    expect(sql.toLowerCase()).not.toContain("create trigger");
    expect(sql.toLowerCase()).not.toContain("drop ");
  });
  it("says so loudly when the piece is not there, and does nothing when it is already changed", () => {
    expect(flat(sql)).toContain(
      "if v_def is null then raise exception 'service_jobs_care_plan_rule was not found'; end if;",
    );
    expect(flat(sql)).toContain(
      "if position('and p.status = ''active'' and v.lost_on is null;' in v_def) > 0 then return; end if;",
    );
    expect(flat(sql)).toContain(
      "if position(v_old in v_def) = 0 then raise exception 'service_jobs_care_plan_rule does not hold the piece this change replaces'; end if;",
    );
    // The mark it looks for is in what it writes, so a second run changes nothing.
    expect(newPiece).toContain("and p.status = 'active' and v.lost_on is null;");
  });
});

describe("the piece it replaces is the one the newest definition holds", () => {
  it("the newest file that defines the function is the audit fixes of Nov 19", () => {
    expect(newestDefinition.file).toBe("20261119100000_roof_care_audit_fixes.sql");
  });
  it("and it holds the piece exactly once", () => {
    expect(oldPiece).toBe(
      "select due_by into v_by from public.roof_care_visits where id = new.roof_care_visit_id;",
    );
    expect(newestDefinition.body.split(oldPiece)).toHaveLength(2);
  });
});

describe("the rule after the change", () => {
  const after = flat(newestDefinition.body.replace(oldPiece, newPiece));
  it("looks at the last day only while the plan is in force and the inspection is not lost", () => {
    expect(after).toContain(
      "select v.due_by into v_by from public.roof_care_visits v join public.roof_care_plans p on p.id = v.plan_id where v.id = new.roof_care_visit_id and p.status = 'active' and v.lost_on is null;",
    );
    // The old read, which never asked about the plan, is gone.
    expect(after).not.toContain(oldPiece);
  });
  it("an inspection carried from last plan year is refused in words that are true of it", () => {
    expect(after).toContain(
      "if v_by is not null and new.scheduled_date > v_by and exists ( select 1 from public.roof_care_visits c where c.id = new.roof_care_visit_id and c.kind = 'carried') then raise exception 'This inspection is owed from last plan year and is lost after %. Pick a day on or before it.', to_char(v_by, 'Mon FMDD, YYYY'); end if;",
    );
    // It comes before the sentence about pushing back, which is never true of a carried one.
    expect(after.indexOf("is lost after %")).toBeLessThan(after.indexOf("push it back"));
  });
  it("every other inspection of a plan in force is still told to push it back", () => {
    expect(after).toContain(
      "if v_by is not null and new.scheduled_date > v_by then raise exception 'This Roof Care plan inspection is due by %. To move it later, press Care Plan on the ticket and push it back.', to_char(v_by, 'Mon FMDD, YYYY'); end if;",
    );
  });
  it("everything else in the function is as it was", () => {
    const before = flat(newestDefinition.body);
    const [head, tail] = before.split(flat(oldPiece));
    expect(after.startsWith(head!)).toBe(true);
    expect(after.endsWith(tail!)).toBe(true);
    expect(after).toContain("A care plan inspection is linked to its plan by the site");
    expect(after).toContain(
      "This care plan inspection already has ticket #%. This one stays deleted.",
    );
  });
  it("the sentence has no dash and no arrow", () => {
    expect(newPiece).not.toMatch(/[—–→]|->/);
  });
});

describe("no TypeScript repeats the rule", () => {
  it("the ticket form, the board and the board's date rule do not read an inspection's last day", () => {
    for (const f of [
      "src/lib/service.functions.ts",
      "src/lib/ticket-board-date.ts",
      "src/lib/ticket-form.ts",
      "src/lib/board-phone.ts",
    ])
      expect(readFileSync(f, "utf8"), f).not.toContain("due_by");
  });
});
