/**
 * Two changes of Nov 30, 2026 (owner: "go on 16", "go on issue 5").
 *
 * 16. A plan started from a public Roof Care request was saved at today's price for the
 *     property, and nobody was told when that was not the price the page had shown the customer.
 *     Now, when the two differ, nothing is signed until the office picks one. At the price shown
 *     the plan is saved at it. At today's price the agreement email says so.
 *
 * 5.  Whose a request is can be said on the opportunity's own form too. That form did not ask
 *     the "one answer" lock, so it could win over a person answering in the request's box.
 *
 * None of these pass on the code before: there was no pick, no record, no sentence, and the
 * form's database step had no refusal.
 *
 * Every dollar amount here is made up.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  CARE_PRICE_CHOICE_NOTE,
  carePriceAsk,
  carePriceAskWords,
  carePriceShownButton,
  carePriceTodayButton,
  requestStartBox,
} from "@/lib/public-requests";
import {
  agreementEmail,
  pagePriceLine,
  pagePriceParagraphs,
  type PlanEmailFacts,
} from "@/lib/roof-care-email";
import { pagePriceWords, readPagePrice } from "@/lib/roof-care-plan";
import { ROOF_CARE_TERMS_VERSION } from "@/lib/roof-care-plan";

const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(resolve(process.cwd(), p), "utf8"));
const SQL_FILE = "supabase/migrations/20261130200000_request_price_choice_and_form_lock.sql";
const SQL = read(SQL_FILE);
/** One function's body in the file, comments out. */
function fnBody(name: string): string {
  const sql = readFileSync(resolve(process.cwd(), SQL_FILE), "utf8");
  const head = new RegExp(`create or replace function public\\.${name}\\(`).exec(sql);
  expect(head, name).not.toBeNull();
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

describe("16. does the office have to pick a price?", () => {
  it("only when the page showed a price and it is not today's, to the dollar", () => {
    expect(carePriceAsk(1111, 1234)).toEqual({ shown: 1111, today: 1234 });
    expect(carePriceAsk(1234, 1111)).toEqual({ shown: 1234, today: 1111 });
    expect(carePriceAsk(1234, 1234)).toBeNull();
    // Cents that round to the same dollar are the same price.
    expect(carePriceAsk(1234.4, 1233.6)).toBeNull();
  });
  it("never when the page showed no single price, or today's is not known", () => {
    expect(carePriceAsk(null, 1234)).toBeNull();
    expect(carePriceAsk(undefined, 1234)).toBeNull();
    expect(carePriceAsk(0, 1234)).toBeNull();
    expect(carePriceAsk(1111, null)).toBeNull();
    expect(carePriceAsk(1111, 0)).toBeNull();
    expect(carePriceAsk(Number.NaN, 1234)).toBeNull();
  });
  it("the box says both prices and each button says its own", () => {
    const ask = { shown: 1111, today: 1234 };
    expect(carePriceAskWords(ask)).toBe(
      "The page showed them $1,111 a year. Today's price at this property is $1,234 a year. Choose which price the plan starts at.",
    );
    expect(carePriceShownButton(ask)).toBe("Start at $1,111, the price they were shown");
    expect(carePriceTodayButton(ask)).toBe("Start at $1,234, today's price");
    expect(CARE_PRICE_CHOICE_NOTE).toContain("their agreement email says");
  });
});

describe("16. the server signs nothing until the pick is made", () => {
  const fns = read("src/lib/roof-care-plan.functions.ts");
  // Nov 30, 2026, later (the audit of that day, numbers 1 and 16). The question was asked by
  // the Start button's own function, so the sign-up window opened from a request went around
  // it. It is now asked inside the sign-up both of them run (signUpPlan), which is handed the
  // request, and answered to the page by one wrapper. What is asked, and when, is as it was;
  // request-plan-server-fix-nov30.test.ts and public-request-fixes-nov26.test.ts run it.
  it("two different prices and no pick: both are answered and nothing is signed", () => {
    const at = fns.indexOf("const priceAsk = own ? carePriceAsk(q.shown_price, now.price) : null;");
    const answer = fns.indexOf(
      "if (priceAsk && !from.price_choice) throw new PlanPriceQuestion(priceAsk);",
    );
    const sign = fns.indexOf("? await signFromRequest(sb, {", at);
    expect(at).toBeGreaterThan(-1);
    expect(answer).toBeGreaterThan(at);
    expect(sign).toBeGreaterThan(answer);
    // The page is answered both prices, and that nothing was signed.
    expect(fns).toContain(
      "if (e instanceof PlanPriceQuestion) return { plan: null, tied: false, ...(e.ask ? { price: e.ask } : {}),",
    );
  });
  it("the pick is one of two words, and goes to the database only when the prices differ", () => {
    expect(fns).toContain('price_choice: z.enum(["shown", "today"]).optional(),');
    expect(fns).toContain("if (priceAsk) priceChoice = from.price_choice;");
    expect(fns).toContain("...(priceChoice ? { p_price_choice: priceChoice } : {}),");
  });
  it("the request box shows the two buttons and sends the pick with the press", () => {
    const strip = read("src/components/opportunity-request-strip.tsx");
    expect(strip).toContain("if (made.price) {");
    // Nov 30, 2026, later (the audit's number 6): what the box draws is one rule now
    // (requestStartBox), so a reason from a try that did not go no longer hides the question.
    expect(strip).toContain("{box.prices && priceAsk && (");
    expect(strip).toContain('data-action="request-start-price-shown"');
    expect(strip).toContain('data-action="request-start-price-today"');
    expect(strip).toContain('priceChoice: "shown",');
    expect(strip).toContain('priceChoice: "today",');
    expect(strip).toContain("...(at.priceChoice ? { price_choice: at.priceChoice } : {}),");
    // The plain Start button is not offered beside the two.
    expect(strip).toContain("{box.start && (");
    const asked = requestStartBox({
      auto: { ok: true },
      startWhy: null,
      priceAsk: true,
      sameAddress: true,
      again: false,
    });
    expect(asked).toMatchObject({ prices: true, start: null });
  });
});

describe("16. the database asks the same question", () => {
  const f = fnBody("roof_care_sign_up_from_request");
  it("the price the page showed is the request's own, for its own plan and size only", () => {
    expect(f).toContain(
      "if q.shown_price > 0 and q.plan = p_plan and q.sqft is not null and round(q.sqft) = round(p_sqft) then",
    );
    expect(f).toContain("v_shown := round(q.shown_price);");
    expect(f).toContain("v_price := public.roof_care_price(p_sqft, p_hours, p_miles);");
  });
  it("two different prices and no pick: refused before anything is signed", () => {
    const refuse = f.indexOf("Choose which price the plan starts at.");
    const sign = f.indexOf("v_plan := public.roof_care_sign_up_await_payment(");
    expect(refuse).toBeGreaterThan(-1);
    expect(sign).toBeGreaterThan(refuse);
    expect(f).toContain(
      "if p_price_choice is null or p_price_choice not in ('shown', 'today') then",
    );
  });
  it("at the price shown the plan is saved at it, and the pick is kept either way", () => {
    expect(f).toContain(
      "set price = case when p_price_choice = 'shown' then v_shown else price end,",
    );
    expect(f).toContain(
      "list_price = case when p_price_choice = 'shown' then v_shown - travel_price else list_price end,",
    );
    expect(f).toContain("page_price = jsonb_build_object(");
    expect(f).toContain("'choice', p_price_choice,");
  });
  it("a size from the public page still waits for a manager, and the request is still tied", () => {
    expect(f).toContain("set size_map_sqft = v_ref, size_unchecked = true where id = v_plan;");
    expect(f).toContain("set roof_care_plan_id = v_plan,");
  });
  it("the older fifteen-setting function is dropped, and only the office calls the new one", () => {
    expect(SQL).toContain(
      "drop function if exists public.roof_care_sign_up_from_request( uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text, text, numeric);",
    );
    expect(SQL).toContain("text, numeric, text) from public, anon;");
    expect(SQL).toContain("text, numeric, text) to authenticated;");
    expect(SQL).toContain("add column if not exists page_price jsonb;");
  });
});

describe("16. what the plan keeps and says", () => {
  it("reads the stored record, and nothing from anything else", () => {
    expect(
      readPagePrice({ shown: 1111, today: 1234, choice: "today", by_name: " Pat ", at: "x" }),
    ).toEqual({ shown: 1111, today: 1234, choice: "today", by_name: "Pat" });
    expect(readPagePrice(null)).toBeNull();
    expect(readPagePrice({ shown: 1111, today: 1234, choice: "other" })).toBeNull();
    expect(readPagePrice({ shown: 0, today: 1234, choice: "shown" })).toBeNull();
  });
  it("one sentence on the plan for each pick, and none when the prices were the same", () => {
    expect(
      pagePriceWords({ page_price: { shown: 1111, today: 1234, choice: "shown", by_name: "Pat" } }),
    ).toBe(
      "The public page showed them $1,111 a year and the price that day was $1,234: started at the price they were shown by Pat.",
    );
    expect(
      pagePriceWords({ page_price: { shown: 1111, today: 1234, choice: "today", by_name: "" } }),
    ).toBe(
      "The public page showed them $1,111 a year: started at that day's price, $1,234, and their agreement email said so.",
    );
    expect(pagePriceWords({ page_price: null })).toBe("");
    expect(pagePriceWords({})).toBe("");
  });
  it("the amounts reach only those who see invoices", () => {
    expect(read("src/lib/roof-care-plan.functions.ts")).toContain(
      "page_price: money ? (pagePrices.get(p.id) ?? null) : null,",
    );
  });
});

describe("16. the agreement email", () => {
  const facts = (over: Partial<PlanEmailFacts> = {}): PlanEmailFacts => ({
    plan: "care",
    plan_number: 7077,
    site: "North warehouse",
    address: "1 Made Up Rd, London, KY 40741",
    agreed_by: "Pat Doe",
    signed_on: "2026-11-30",
    price: 1234,
    pay_method: "check",
    first_visit: "window",
    first_days: null,
    terms_version: ROOF_CARE_TERMS_VERSION,
    benefits: null,
    company: "JBK Commercial Roofing",
    contact: "",
    ...over,
  });
  // Nov 30, 2026, evening. The owner read the first wording ("The price of your plan is $1,234
  // for the year, not the $1,111 our page showed when you signed up: we worked the price out
  // again ...") and said: "we need some sort of explanation that's friendly and they can
  // understand not just were jacking up pricing". These are the words now.
  it("a price that came out higher: how it comes about, sorry, not charged, how to cancel", () => {
    const [how, sorry, ...more] = pagePriceParagraphs(1234, 1111);
    expect(more).toEqual([]);
    expect(how).toBe(
      "A word about your price. The price on our page is an instant one, worked out by the website the moment you signed up. Before any plan starts, our office goes over the sign-up and the price is worked out again for the building itself. For yours that comes to $1,234 for the year, not the $1,111 the page showed.",
    );
    expect(sorry).toBe(
      "We are sorry for the difference, and we wanted you to know before anything is paid. You have not been charged. If you would rather not go ahead at this price, reply to this email and we will cancel the plan at no cost.",
    );
    expect(pagePriceLine(1234, 1111)).toBe(`${how} ${sorry}`);
    const mail = agreementEmail(facts({ page_price: { shown: 1111 } }))!;
    expect(mail.text).toContain(how);
    expect(mail.text).toContain(sorry);
    // Right after the thank you, in this order, before the plan's own lines.
    expect(mail.text.indexOf(how!)).toBeLessThan(mail.text.indexOf(sorry!));
    expect(mail.text.indexOf(sorry!)).toBeLessThan(mail.text.indexOf("Your plan"));
    expect(mail.html).toContain("A word about your price.");
  });
  it("a price that came out lower is good news in one paragraph, with nothing to cancel", () => {
    expect(pagePriceParagraphs(1111, 1234)).toEqual([
      "Good news about your price. Before any plan starts, our office goes over the sign-up and the price is worked out again for the building itself. For yours that comes to $1,111 for the year, less than the $1,234 our page showed.",
    ]);
  });
  it("the explanation never says what the distance adds (owner, Nov 19)", () => {
    for (const words of [pagePriceLine(1234, 1111), pagePriceLine(1111, 1234)])
      expect(words).not.toMatch(/drive|distance|travel|miles|far|trip/i);
  });
  it("a plan at the price they saw says nothing of it", () => {
    for (const mail of [
      agreementEmail(facts())!,
      agreementEmail(facts({ page_price: null }))!,
      agreementEmail(facts({ page_price: { shown: 1234 } }))!,
    ]) {
      expect(mail.text).not.toContain("our page showed");
      expect(mail.text).not.toContain("the page showed");
      expect(mail.text).not.toContain("about your price");
    }
  });
  it("the email run reads the pick, and only a plan started at today's price gets the sentence", () => {
    const run = read("src/lib/roof-care-email.server.ts");
    expect(run).toContain('if (page?.choice === "today") pageShown.set(r.id, page.shown);');
    expect(run).toContain(
      "...(pageShown.has(p.id) ? { page_price: { shown: pageShown.get(p.id)! } } : {}),",
    );
  });
});

describe("5. the opportunity's own form asks the one answer lock", () => {
  const f = fnBody("crm_opportunities_request_follow");
  it("a customer is not put on the opportunity while another person holds its request", () => {
    const held = f.indexOf(
      "where q.opportunity_id = new.id and q.status = 'new' and q.claimed_by is not null and q.claimed_by <> auth.uid() and q.claimed_at is not null and q.claimed_at > now() - interval '2 minutes'",
    );
    const refuse = f.indexOf(
      "raise exception '% is answering this request right now. Wait a minute, then reload the page.',",
    );
    const answer = f.indexOf("set status = 'matched', account_id = new.account_id");
    expect(held).toBeGreaterThan(-1);
    expect(refuse).toBeGreaterThan(held);
    // Refused before the request is answered.
    expect(answer).toBeGreaterThan(refuse);
  });
  it("everything else in it is as it was (20261123200000), line for line", () => {
    const sql = readFileSync(
      resolve(
        process.cwd(),
        "supabase/migrations/20261123200000_public_requests_become_opportunities.sql",
      ),
      "utf8",
    );
    const head = sql.indexOf(
      "create or replace function public.crm_opportunities_request_follow()",
    );
    const open = sql.indexOf("$function$", head);
    const was = flat(
      sql
        .slice(open + 10, sql.indexOf("$function$", open + 10))
        .split("\n")
        .filter((l) => !l.trim().startsWith("--"))
        .join("\n"),
    );
    const start = f.indexOf("select coalesce(nullif(btrim(coalesce(q.claimed_by_name");
    const end =
      f.indexOf("end if;", f.indexOf("raise exception '% is answering")) + "end if;".length;
    const now = flat(
      (f.slice(0, start) + f.slice(end)).replace("declare v_held text; begin", "begin"),
    );
    expect(now).toBe(was);
  });
  it("the trigger itself is not touched, and nobody calls the function directly", () => {
    expect(SQL).not.toContain("create trigger crm_opportunities_request_follow");
    expect(SQL).toContain(
      "revoke all on function public.crm_opportunities_request_follow() from public, anon, authenticated;",
    );
  });
});
