/**
 * A public Roof Care request becoming a plan: the box on its opportunity, and the database's
 * part. Six faults the audit of Nov 30, 2026 found (owner: "do an in depth audit ... Try to
 * break it then list issues ... and their solutions", then go on all of them).
 *
 *  6.   After any refused or failed start the Start button was gone until the page was reloaded.
 *  7.   A plan started from a request and ended before it was ever paid closed the box for good.
 *  14c. After the plan was made, moving the opportunity left the box showing another
 *       property's plan under "signed and waits for its payment".
 *  14d. The opportunity's dollar value stayed the price the public page showed.
 *  16.  The pick of a price was not checked against the number on the button.
 *  1.   (the database's part) the sign-up window's "The typed size is right" tick has to reach
 *       the door a request's plan is signed through.
 *
 * None of these pass on the code before: the rules, the words and the database file were not
 * there. The server's side is in request-plan-server-fix-nov30.test.ts. Every amount is made up.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  CARE_CHANGE_FIRST,
  CARE_OPEN_SIGN_UP,
  CARE_START_AGAIN_BUTTON,
  CARE_START_BUTTON,
  CARE_START_HERE_BUTTON,
  CARE_TRY_AGAIN,
  careEndedBeforeWords,
  carePickStands,
  carePriceAskFromRefusal,
  carePriceMovedWords,
  endedNeverPaid,
  planElsewhereWords,
  requestStartBox,
  requestStep,
  requestStepWords,
} from "@/lib/public-requests";

const flat = (s: string) => s.replace(/\s+/g, " ");
const read = (p: string) => flat(readFileSync(resolve(process.cwd(), p), "utf8"));
const DIR = "supabase/migrations";
const NEW = "20261130500000_request_box_fixes.sql";
const STRIP = read("src/components/opportunity-request-strip.tsx");

/** One function's body in one database file, comments out. */
function fnBody(file: string, name: string, which: "first" | "last" = "last"): string {
  const sql = readFileSync(resolve(process.cwd(), DIR, file), "utf8");
  const head = `create or replace function public.${name}(`;
  const at = which === "last" ? sql.lastIndexOf(head) : sql.indexOf(head);
  expect(at, `${name} in ${file}`).toBeGreaterThan(-1);
  const open = sql.indexOf("$function$", at);
  const close = sql.indexOf("$function$", open + 10);
  return flat(
    sql
      .slice(open + 10, close)
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n"),
  );
}
/** `was` with one piece of it changed: the piece must be there, exactly once. */
function withChange(was: string, from: string, to: string): string {
  expect(was.split(from), from).toHaveLength(2);
  return was.replace(from, to);
}

// ── 6. The reason stays, and so does the button ─────────────────────────────────────────────

describe("6. after a start that did not go, the button is still there", () => {
  const OK = { ok: true } as const;
  const base = { auto: OK, startWhy: null, priceAsk: false, sameAddress: true, again: false };
  it("before any try: Start the plan, and the quiet link to the window", () => {
    expect(requestStartBox(base)).toEqual({
      reason: null,
      addresses: false,
      prices: false,
      start: "Start the plan",
      window: { words: "Change something first", main: false },
    });
    expect(CARE_START_BUTTON).toBe("Start the plan");
    expect(CARE_CHANGE_FIRST).toBe("Change something first");
  });
  it("a try was refused: the reason is said, and the button stays beside it as Try again", () => {
    const box = requestStartBox({ ...base, startWhy: "The map could not place this address." });
    expect(box.reason).toBe("The map could not place this address.");
    expect(box.start).toBe("Try again");
    expect(CARE_TRY_AGAIN).toBe("Try again");
    // The window is named plainly beside it, for a reason only the window can answer.
    expect(box.window).toEqual({ words: "Open the sign-up", main: false });
  });
  it("the two addresses are not lost to a reason", () => {
    const box = requestStartBox({ ...base, sameAddress: false, startWhy: "Not sent. Try again." });
    expect(box.addresses).toBe(true);
    expect(box.start).toBe("Try again");
    // With no reason the button says what the press means.
    expect(requestStartBox({ ...base, sameAddress: false }).start).toBe(CARE_START_HERE_BUTTON);
  });
  it("the price question is not lost to a reason: its two buttons stay, in the Start button's place", () => {
    const box = requestStartBox({ ...base, priceAsk: true, startWhy: "Not sent. Try again." });
    expect(box.prices).toBe(true);
    expect(box.reason).toBe("Not sent. Try again.");
    expect(box.start).toBeNull();
  });
  it("a request that cannot start by itself: its own reason, and the window is the one button", () => {
    const box = requestStartBox({
      ...base,
      auto: { ok: false, why: "They typed no roof size." },
    });
    expect(box).toEqual({
      reason: "They typed no roof size.",
      addresses: false,
      prices: false,
      start: null,
      window: { words: CARE_OPEN_SIGN_UP, main: true },
    });
  });
  it("the box draws from that rule: no part of it is hidden by a reason any more", () => {
    expect(STRIP).toContain("const box = requestStartBox({");
    expect(STRIP).toContain("{box.reason ? (");
    expect(STRIP).toContain("{box.addresses && (");
    expect(STRIP).toContain("{box.prices && priceAsk && (");
    expect(STRIP).toContain("{box.start && (");
    expect(STRIP).toContain("{box.start} </Button>");
    expect(STRIP).toContain("{box.window.words}");
    // The three places a reason used to switch off.
    expect(STRIP).not.toContain("!startWhy &&");
  });
  it("the reason is taken off at the next press, and when the request no longer waits to be started", () => {
    expect(STRIP).toContain("onMutate: () => setStartWhy(null),");
    const at = STRIP.indexOf(
      "const step = r ? requestStep(r, opp, q.data?.plan_status, q.data?.plan_paid) : null;",
    );
    expect(at).toBeGreaterThan(-1);
    const effect = STRIP.slice(at, at + 260);
    expect(effect).toContain('if (step === "sign_up") return;');
    expect(effect).toContain("setStartWhy(null);");
    expect(effect).toContain("}, [step]);");
    // The same press as before, with the same checks.
    expect(STRIP).toContain(
      "onClick={() => start.mutate({ siteId: opp.site_id!, addressOk: !sameAddress })}",
    );
  });
});

// ── 7. A plan that was ended before it was ever paid ────────────────────────────────────────

describe("7. a plan ended before it was paid does not close the request", () => {
  const care = { kind: "care", shown_price: 205, plan: "care", roof_care_plan_id: "p1" } as const;
  const opp = { account_id: "a1", site_id: "s1" };
  it("never paid: the request waits to be started again, at whatever property the opportunity is on", () => {
    expect(requestStep(care, opp, "ended", false)).toBe("sign_up");
    expect(requestStep(care, { account_id: "a1", site_id: null }, "ended", false)).toBe("property");
  });
  it("paid and later ended is a finished sale: it stays ended", () => {
    expect(requestStep(care, opp, "ended", true)).toBe("ended");
  });
  it("an answer that does not say whether it was paid is never read as not paid", () => {
    expect(requestStep(care, opp, "ended")).toBe("ended");
    expect(requestStep(care, opp, "ended", null)).toBe("ended");
    expect(endedNeverPaid("ended", undefined)).toBe(false);
    expect(endedNeverPaid("ended", false)).toBe(true);
    expect(endedNeverPaid("awaiting_payment", false)).toBe(false);
    expect(endedNeverPaid("active", false)).toBe(false);
  });
  it("a plan that waits or is in force reads as before", () => {
    expect(requestStep(care, opp, "awaiting_payment", false)).toBe("signed");
    expect(requestStep(care, opp, "active", true)).toBe("paid");
  });
  it("with no customer on the opportunity it stays ended: the customer is picked on the form first", () => {
    expect(requestStep(care, { account_id: null, site_id: null }, "ended", false)).toBe("ended");
  });
  it("one plain sentence says the earlier plan was ended, and the button says again", () => {
    expect(careEndedBeforeWords("2026-11-25")).toBe(
      "The plan made from this request was ended on Nov 25, 2026, before it was paid. It can be started again.",
    );
    expect(careEndedBeforeWords(null)).toBe(
      "The plan made from this request was ended, before it was paid. It can be started again.",
    );
    expect(CARE_START_AGAIN_BUTTON).toBe("Start the plan again");
    const box = requestStartBox({
      auto: { ok: true },
      startWhy: null,
      priceAsk: false,
      sameAddress: true,
      again: true,
    });
    expect(box.start).toBe("Start the plan again");
    // The sentence the box still says for a plan that was paid and ended.
    expect(requestStepWords("ended", care, { ended_on: "2027-03-02", paid: true })).toBe(
      "The plan made from this request was ended on Mar 2, 2027. Nothing waits here.",
    );
  });
  it("the box asks the rule, and says the sentence above what comes next", () => {
    expect(STRIP).toContain(
      "const endedBefore = !!r.roof_care_plan_id && endedNeverPaid(q.data?.plan_status, q.data?.plan_paid);",
    );
    expect(STRIP).toContain('{endedBefore && step !== "ended" && (');
    expect(STRIP).toContain("{careEndedBeforeWords(q.data?.plan_ended_on)}");
    expect(STRIP).toContain("again: endedBefore,");
  });

  describe("in the database", () => {
    const NEVER_PAID =
      "exists (select 1 from public.roof_care_plans pl where pl.id = public_requests.roof_care_plan_id and pl.status = 'ended' and pl.paid_on is null)";
    it("the opportunity's form moves the request again while its plan is ended and was never paid", () => {
      const now = fnBody(NEW, "crm_opportunities_request_follow");
      expect(now).toContain(`and (roof_care_plan_id is null or ${NEVER_PAID})`);
    });
    it("everything else in that step is as it was, the Nov 30 refusal included", () => {
      const was = fnBody(
        "20261130200000_request_price_choice_and_form_lock.sql",
        "crm_opportunities_request_follow",
      );
      expect(fnBody(NEW, "crm_opportunities_request_follow")).toBe(
        withChange(
          was,
          "and roof_care_plan_id is null and (status = 'new'",
          `and (roof_care_plan_id is null or ${NEVER_PAID}) and (status = 'new'`,
        ),
      );
      expect(was).toContain(
        "raise exception '% is answering this request right now. Wait a minute, then reload the page.',",
      );
    });
    it("an answer that names where the request's own opportunity is now is taken for such a request", () => {
      const now = fnBody(NEW, "public_request_handle");
      expect(now).toContain(
        "v_follows := q.roof_care_plan_id is not null and exists ( select 1 from public.roof_care_plans pl where pl.id = q.roof_care_plan_id and pl.status = 'ended' and pl.paid_on is null) and exists ( select 1 from public.crm_opportunities o where o.id = q.opportunity_id and o.deleted_at is null and o.account_id = coalesce(p_account, q.account_id) and o.site_id is not distinct from coalesce(p_site, q.site_id));",
      );
      expect(now).toContain(
        "if (q.status = 'matched' or q.roof_care_plan_id is not null) and not v_open_again and not v_follows and ((p_account is not null",
      );
    });
    it("everything else in the answer is as it was (the last one in 20261125300000)", () => {
      const was = fnBody("20261125300000_public_request_fixes.sql", "public_request_handle");
      let want = withChange(
        was,
        "v_open_again boolean; begin",
        "v_open_again boolean; v_follows boolean; begin",
      );
      const follows =
        "v_follows := q.roof_care_plan_id is not null and exists ( select 1 from public.roof_care_plans pl where pl.id = q.roof_care_plan_id and pl.status = 'ended' and pl.paid_on is null) and exists ( select 1 from public.crm_opportunities o where o.id = q.opportunity_id and o.deleted_at is null and o.account_id = coalesce(p_account, q.account_id) and o.site_id is not distinct from coalesce(p_site, q.site_id)); ";
      want = withChange(
        want,
        "if (q.status = 'matched' or q.roof_care_plan_id is not null) and not v_open_again and ((",
        `${follows}if (q.status = 'matched' or q.roof_care_plan_id is not null) and not v_open_again and not v_follows and ((`,
      );
      expect(fnBody(NEW, "public_request_handle")).toBe(want);
    });
  });
});

// ── 14c. The plan's own property ────────────────────────────────────────────────────────────

describe("14c. the box shows the plan where the plan is", () => {
  it("one plain sentence names the plan's property", () => {
    expect(planElsewhereWords({ name: "Plant 2", address: "9 Quarry Rd, London, KY 40741" })).toBe(
      "The plan is at Plant 2, 9 Quarry Rd, London, KY 40741, not at the property on this opportunity.",
    );
    expect(planElsewhereWords({ name: "", address: "9 Quarry Rd" })).toBe(
      "The plan is at 9 Quarry Rd, not at the property on this opportunity.",
    );
    expect(planElsewhereWords({ name: " ", address: "" })).toBe(
      "The plan is at another property, not the one on this opportunity.",
    );
  });
  it("the plan's steps and the link are drawn from the plan's property, not the opportunity's", () => {
    expect(STRIP).toContain("const planSite = q.data?.plan_site ?? null;");
    expect(STRIP).toContain("const planSiteId = planSite?.id ?? opp.site_id;");
    expect(STRIP).toContain(
      '{step === "signed" && planSiteId && ( <RoofCareCard siteId={planSiteId} brief className="bg-background" /> )}',
    );
    expect(STRIP).toContain('<Link to="/properties/$id" params={{ id: planSiteId }}>');
    expect(STRIP).not.toContain("<RoofCareCard siteId={opp.site_id}");
  });
  it("and the sentence is said only when that is another property", () => {
    expect(STRIP).toContain(
      "const planElsewhere = planSite && planSite.id !== opp.site_id ? planSite : null;",
    );
    expect(STRIP).toContain("{planElsewhereWords(planElsewhere)}");
  });
});

// ── 16. The pick against the number on the button ───────────────────────────────────────────

describe("16. the number on the pressed button is still the price", () => {
  const seen = { shown: 1111, today: 1234 };
  it("nothing moved: the pick stands", () => {
    expect(carePickStands("shown", seen, seen, 1234)).toBe(true);
    expect(carePickStands("today", seen, seen, 1234)).toBe(true);
  });
  it("today's price moved: a press on today's price does not stand, one on the price shown does", () => {
    const now = { shown: 1111, today: 1250 };
    expect(carePickStands("today", seen, now, 1250)).toBe(false);
    expect(carePickStands("shown", seen, now, 1250)).toBe(true);
  });
  it("the two prices are the same again: only the button that said that number stands", () => {
    expect(carePickStands("shown", seen, null, 1111)).toBe(true);
    expect(carePickStands("today", seen, null, 1111)).toBe(false);
  });
  it("a press that sent no numbers (a page from before this) is taken as it was", () => {
    expect(carePickStands("today", undefined, { shown: 1111, today: 1250 }, 1250)).toBe(true);
    expect(carePickStands("shown", null, null, 1111)).toBe(true);
  });
  it("what the office is told, in plain words, with the prices as they stand", () => {
    expect(carePriceMovedWords({ shown: 1111, today: 1250 }, 1250)).toBe(
      "The prices changed while you were choosing, so nothing was started. The page showed them $1,111 a year and today's price is now $1,250 a year. Choose again.",
    );
    expect(carePriceMovedWords(null, 1111)).toBe(
      "The prices changed while you were choosing, so nothing was started. Today's price is now $1,111 a year, the price the page showed them. Press again to start at it.",
    );
  });
  it("the box sends the two numbers it showed with the pick, and asks again when told they moved", () => {
    expect(STRIP.split("priceSeen: priceAsk.ask,")).toHaveLength(3);
    expect(STRIP).toContain(
      "...(at.priceChoice && at.priceSeen ? { price_seen: at.priceSeen } : {}),",
    );
    const at = STRIP.indexOf("if (made.price_changed) {");
    expect(at).toBeGreaterThan(-1);
    const told = STRIP.slice(at, at + 420);
    expect(told).toContain("setStartWhy(made.price_changed);");
    expect(told).toContain("made.price ? { ask: made.price, siteId: at.siteId,");
    // Before the plain price question is read, so the new numbers replace the old.
    expect(STRIP.indexOf("if (made.price) {", at)).toBeGreaterThan(at);
  });
  it("the database's own refusal is read into the same question", () => {
    const sql = fnBody(NEW, "roof_care_sign_up_from_request");
    expect(sql).toContain(
      "raise exception 'The page showed them $% a year, and today''s price at this property is $% a year. Choose which price the plan starts at.',",
    );
    expect(
      carePriceAskFromRefusal(
        "The page showed them $1,111 a year, and today's price at this property is $1,234 a year. Choose which price the plan starts at.",
      ),
    ).toEqual({ shown: 1111, today: 1234 });
    expect(carePriceAskFromRefusal("The price changed: this plan is now $1,234.")).toBeNull();
    expect(carePriceAskFromRefusal(null)).toBeNull();
  });
});

// ── 1 and 14d. The door a request's plan is signed through ──────────────────────────────────

describe("1 and 14d. roof_care_sign_up_from_request", () => {
  const SQL = read(`${DIR}/${NEW}`);
  const now = fnBody(NEW, "roof_care_sign_up_from_request");
  it("14d: the opportunity's amount becomes the plan's price, in the step that signs it", () => {
    const tie = now.indexOf("set roof_care_plan_id = v_plan,");
    const amount = now.indexOf(
      "update public.crm_opportunities o set est_value = pl.price, updated_by_name = coalesce(v_name, o.updated_by_name) from public.roof_care_plans pl where pl.id = v_plan and o.id = q.opportunity_id and o.deleted_at is null and o.est_value is distinct from pl.price;",
    );
    expect(tie).toBeGreaterThan(-1);
    expect(amount).toBeGreaterThan(tie);
    // After the price that was picked is on the plan, so it is that price.
    expect(amount).toBeGreaterThan(now.indexOf("page_price = jsonb_build_object("));
    // A fault there never undoes the sign-up.
    expect(now.slice(amount)).toContain("exception when others then raise warning");
  });
  it("1: a manager's tick in the window reaches the sign-up, which still takes it from a manager only", () => {
    expect(SQL).toContain("p_price_choice text default null, p_size_ok boolean default false)");
    expect(now).toContain(
      "p_notes, p_terms, p_pay_method, p_pay_note, coalesce(p_size_ok, false), p_shown_price);",
    );
    expect(SQL).not.toContain("function public.roof_care_sign_up_await_payment(");
  });
  it("a size from a request still waits for a manager, unless one ticked it at the sign-up", () => {
    expect(now).toContain(
      "set size_map_sqft = v_ref, size_unchecked = (size_confirmed_on is null) where id = v_plan;",
    );
  });
  it("nothing else in it changed since 20261130200000", () => {
    let want = fnBody(
      "20261130200000_request_price_choice_and_form_lock.sql",
      "roof_care_sign_up_from_request",
    );
    want = withChange(
      want,
      "p_pay_method, p_pay_note, false, p_shown_price);",
      "p_pay_method, p_pay_note, coalesce(p_size_ok, false), p_shown_price);",
    );
    want = withChange(
      want,
      "size_unchecked = true where id = v_plan;",
      "size_unchecked = (size_confirmed_on is null) where id = v_plan;",
    );
    want = withChange(
      want,
      "where id = p_request; return v_plan; end;",
      "where id = p_request; if q.opportunity_id is not null then begin update public.crm_opportunities o set est_value = pl.price, updated_by_name = coalesce(v_name, o.updated_by_name) from public.roof_care_plans pl where pl.id = v_plan and o.id = q.opportunity_id and o.deleted_at is null and o.est_value is distinct from pl.price; exception when others then raise warning 'Roof Care plan %: its opportunity''s amount was not set (%)', v_plan, sqlerrm; end; end if; return v_plan; end;",
    );
    expect(now).toBe(want);
  });
  it("the site as it is published still calls it: the new setting is last and has a default", () => {
    expect(SQL).toContain(
      "drop function if exists public.roof_care_sign_up_from_request( uuid, uuid, text, numeric, numeric, numeric, boolean, text, integer, text, text, text, text, text, numeric, text);",
    );
    expect(SQL).toContain("text, numeric, text, boolean) from public, anon;");
    expect(SQL).toContain("text, numeric, text, boolean) to authenticated;");
  });
});

describe("the migration", () => {
  const SQL = read(`${DIR}/${NEW}`);
  it("runs twice, says how it is applied, and holds no real amount", () => {
    expect(SQL).toContain("Applied on the live database by hand (AGENTS.md). Safe to run twice.");
    expect(SQL).not.toMatch(/create (function|table|trigger) /);
    expect(SQL).toContain("notify pgrst, 'reload schema';");
    expect(SQL).not.toMatch(/\$\s?\d/);
  });
  it("replaces only these three, and none of the functions patched in place on the live database", () => {
    const made = [...SQL.matchAll(/create or replace function public\.([a-z_0-9]+)\(/g)].map(
      (m) => m[1],
    );
    expect(made).toEqual([
      "roof_care_sign_up_from_request",
      "crm_opportunities_request_follow",
      "public_request_handle",
    ]);
    expect(SQL).not.toContain("create trigger");
    expect(SQL).toContain(
      "revoke all on function public.crm_opportunities_request_follow() from public, anon, authenticated;",
    );
    expect(SQL).toContain(
      "revoke all on function public.public_request_handle(uuid, text, uuid, uuid, uuid, uuid, text) from public, anon; grant execute on function public.public_request_handle(uuid, text, uuid, uuid, uuid, uuid, text) to authenticated;",
    );
  });
});
