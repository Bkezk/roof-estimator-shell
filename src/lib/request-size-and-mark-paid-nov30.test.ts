/**
 * Two changes of Nov 30, 2026.
 *
 * 1. A size from the public page is always confirmed by a manager (owner, of the audit's number
 *    18: "20% on a 60,000 sq foot roof is a lot more than 20% on a 10,000 sq foot roof so
 *    manager should confirm either way unless they are signed up on a ticket"). Since Nov 26 a
 *    plan started from a public request counted its size as checked within 20% of a map size.
 *
 * 2. Mark paid closes the plan's open card payment pages (owner: "fix 4"). A check was marked
 *    paid and a card page opened earlier stayed open: the customer could pay again by card,
 *    and the money then had to be sent back.
 *
 * Neither passes on the code before: the new database file did not exist, and Mark paid never
 * asked for a page to be closed.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = resolve(process.cwd(), "supabase/migrations");
const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(resolve(process.cwd(), p), "utf8"));
/** The body of one function in one database file, with its comments taken out. */
function fnBody(file: string, name: string): string {
  const sql = readFileSync(resolve(DIR, file), "utf8");
  const head = new RegExp(`create or replace function public\\.${name}\\(`).exec(sql);
  expect(head, `${name} in ${file}`).not.toBeNull();
  const open = sql.indexOf("$function$", head!.index);
  const close = sql.indexOf("$function$", open + 10);
  return flat(
    sql
      .slice(open + 10, close)
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n"),
  );
}
const NEW = "20261130100000_request_size_manager_confirms.sql";
const OLD = "20261125300000_public_request_fixes.sql";

describe("a size from the public page is always confirmed by a manager", () => {
  it("the file in force is the last one that writes the function", () => {
    const writers = readdirSync(DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .filter((f) =>
        readFileSync(resolve(DIR, f), "utf8").includes(
          "create or replace function public.roof_care_sign_up_from_request(",
        ),
      );
    // The same day's second file (20261130200000) writes it again with the price pick added
    // and the size rule kept: request-price-choice-nov30.test.ts checks that one.
    expect(writers).toContain(NEW);
    expect(writers.indexOf(NEW)).toBeGreaterThan(writers.indexOf(OLD));
    expect(writers).toContain(OLD);
  });
  it("a plan started from a request is never checked by itself, whatever the map says", () => {
    const f = fnBody(NEW, "roof_care_sign_up_from_request");
    expect(f).toContain("set size_map_sqft = v_ref, size_unchecked = true where id = v_plan;");
    expect(f).not.toContain("0.8");
    expect(f).not.toContain("1.2");
    expect(f).not.toContain("size_unchecked = not");
  });
  it("the map's size is still kept beside it, the property's or the page's own reading", () => {
    const f = fnBody(NEW, "roof_care_sign_up_from_request");
    expect(f).toContain(
      "v_ref := coalesce(v_map, case when q.sqft_source = 'map' and q.sqft >= 500 then q.sqft end);",
    );
  });
  it("nothing else in the function changed: one answer, one plan, the sign-up's own rules", () => {
    const was = fnBody(OLD, "roof_care_sign_up_from_request").replace(
      "size_unchecked = not coalesce( v_ref is not null and p_sqft >= v_ref * 0.8 and p_sqft <= v_ref * 1.2, false)",
      "size_unchecked = true",
    );
    expect(fnBody(NEW, "roof_care_sign_up_from_request")).toBe(was);
  });
  it("only the office calls it, as before, and staff's own sign-up is not rewritten", () => {
    const sql = read(`supabase/migrations/${NEW}`);
    expect(sql).toContain("text, numeric) from public, anon;");
    expect(sql).toContain("text, numeric) to authenticated;");
    expect(sql).not.toContain("function public.roof_care_sign_up_await_payment(");
    expect(sql).not.toContain("drop function");
  });
});

describe("Mark paid closes the plan's open card payment pages", () => {
  const invoices = read("src/lib/invoices.functions.ts");
  const from = invoices.indexOf("export const markInvoicePaid = createServerFn");
  const body = invoices.slice(from, invoices.indexOf("export const voidInvoice", from));
  it("after the payment is written, for a Roof Care plan's invoice only", () => {
    const written = body.indexOf('if (!inv) throw new Error("Invoice not found, or void");');
    const close = body.indexOf("await closeCardPages(sb, inv.roof_care_plan_id);");
    expect(written).toBeGreaterThan(-1);
    expect(close).toBeGreaterThan(written);
    expect(body.slice(written, close)).toContain("if (inv.roof_care_plan_id) {");
  });
  it("it runs for a part payment and for a payment taken off too, not only for paid in full", () => {
    const close = body.indexOf("await closeCardPages(sb, inv.roof_care_plan_id);");
    const full = body.indexOf('inv.status === "paid" && cur.status !== "paid"');
    expect(full).toBeGreaterThan(close);
  });
  it("the closing is the plan pages' own, and never stops the payment being recorded", () => {
    const plan = read("src/lib/roof-care-plan.functions.ts");
    const at = plan.indexOf("export async function closeCardPages(");
    expect(at).toBeGreaterThan(-1);
    const helper = plan.slice(at, plan.indexOf("export class PlanSignedNotRead", at));
    expect(helper).toContain("expirePlanCardPages(await serverClient(sb), planId)");
    expect(helper).toContain("catch (e)");
    expect(helper).not.toContain("throw ");
  });
});
