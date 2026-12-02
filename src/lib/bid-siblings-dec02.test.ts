/**
 * When a bid is marked Won, the project's other bids are offered as Unused, and the project's
 * opportunity follows the won bid (owner, Dec 2, 2026: "go on 5 but show the bids that will be
 * marked unused."). He was answering what he was told on Dec 1: "A copied bid does not move the
 * opportunity. If the picked bid is a copy and you mark it Won, the opportunity stays where it
 * was. Solution: when a bid is marked Won, ask 'mark the other bids of this project Unused?'
 * and tie the opportunity to the won one."
 *
 * Four parts: the rule and its words (lib/bid-siblings.ts), the server against the stand-in
 * database (lib/bid-siblings.functions.ts), a reading of every screen where a bid can become
 * Won, and a reading of the two database files.
 *
 * None of it passes on the code before: there was no rule file, no server function, no popup,
 * a copy did not remember its source, and a bid marked Won left the others as they were.
 *
 * Every name, title and amount below is made up.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const notified = vi.hoisted(() => ({ calls: [] as { ids: string[]; kind: string }[] }));
vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/notify.server", () => ({
  serverClient: async (fallback: unknown) => fallback,
  // The published site: the server may read the public requests itself.
  hasServiceRole: () => true,
  notify: vi.fn(async (ids: string[], n: { kind: string }) => {
    notified.calls.push({ ids, kind: n.kind });
    return ids.length;
  }),
}));
// The follow-up's own timer is not what is tested here (job-handback-nov26.test.ts does).
vi.mock("@/lib/followups.server", () => ({ syncFollowup: vi.fn(async () => "unchanged") }));

import {
  bidBaseName,
  copyRoots,
  FOLLOW_NOT_WRITTEN,
  followedSentence,
  followErrorSentence,
  followForTicks,
  followStatusErrorSentence,
  hasCopyEnding,
  markedSentence,
  markedToasts,
  NOT_OF_PROJECT,
  notWonAnyMore,
  opportunityFollowLine,
  opportunityToFollow,
  projectSiblings,
  refusedSentence,
  sameTrade,
  SIBLING_REASON_WORDS,
  SIBLING_REASONS,
  siblingReasons,
  siblingRefusal,
  SIBLINGS_NOT_READ,
  siblingTotal,
  siblingWhy,
  UNUSED_OFFER_LEAVE,
  UNUSED_OFFER_TITLE,
  unusedOfferButton,
  unusedOfferLine,
  type ProjectBid,
  type SiblingOpportunity,
  type SiblingsAsk,
  type SiblingsMarked,
} from "@/lib/bid-siblings";
import { listBidSiblings, markBidSiblingsUnused } from "@/lib/bid-siblings.functions";
import { oppStatusFromBid } from "@/lib/bid-status";
import { duplicateBid, setBidStatus } from "@/lib/bids.functions";
import { copiedFromMissing, COPIED_FROM_COLUMN } from "@/lib/duplicate-bid";
import { linkBid } from "@/lib/opportunities.functions";
import { fakeSupabase, type FakeRpc } from "@/test/fake-supabase";

type Row = Record<string, unknown>;

const ROOT = process.cwd();
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");

const ACC = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER_ACC = "aaaaaaaa-0000-4000-8000-000000000002";
const SITE = "bbbbbbbb-0000-4000-8000-000000000001";
const OTHER_SITE = "bbbbbbbb-0000-4000-8000-000000000002";
const JOB = "cccccccc-0000-4000-8000-000000000001";
const TAKEOFF = "dddddddd-0000-4000-8000-000000000001";
const OPP = "eeeeeeee-0000-4000-8000-000000000001";
const OPP2 = "eeeeeeee-0000-4000-8000-000000000002";

let n = 0;
/** A bid with nothing in common with any other but its customer. */
function bid(over: Partial<ProjectBid> = {}): ProjectBid {
  n += 1;
  return {
    id: `b-${n}`,
    name: `Made-up job ${n}`,
    status: "draft",
    kind: "roof",
    deleted_at: null,
    account_id: ACC,
    site_id: null,
    building_id: null,
    roof_id: null,
    from_job_id: null,
    takeoff_id: null,
    copied_from: null,
    opportunity_ids: [],
    grand_total: 1000,
    ...over,
  };
}

// ══ 1. the rule ════════════════════════════════════════════════════════════════════════════

describe("a job name with its copy ending taken off", () => {
  it("takes off (copy) and (copy 2), however many, and evens out the letters", () => {
    expect(bidBaseName("Gym Reroof (copy)")).toBe("gym reroof");
    expect(bidBaseName("Gym Reroof (copy 2)")).toBe("gym reroof");
    expect(bidBaseName("Gym  Reroof (copy) (copy 3)")).toBe("gym reroof");
    expect(bidBaseName("  gym reroof ")).toBe("gym reroof");
    expect(bidBaseName("Gym Reroof (COPY)")).toBe("gym reroof");
  });
  it("leaves a name that only looks like it: an option, a number, the word inside", () => {
    expect(bidBaseName("Gym Reroof (option 2)")).toBe("gym reroof (option 2)");
    expect(bidBaseName("Gym Reroof (1)")).toBe("gym reroof (1)");
    expect(bidBaseName("Photocopy room")).toBe("photocopy room");
  });
  it("a bid with no job name of its own has no base name", () => {
    expect(bidBaseName("")).toBe("");
    expect(bidBaseName(null)).toBe("");
    expect(bidBaseName("Untitled bid")).toBe("");
    expect(bidBaseName("Untitled bid (copy)")).toBe("");
  });
  it("knows a copy by its ending", () => {
    expect(hasCopyEnding("Gym Reroof (copy)")).toBe(true);
    expect(hasCopyEnding("Gym Reroof (copy 4) ")).toBe(true);
    expect(hasCopyEnding("Gym Reroof")).toBe(false);
    expect(hasCopyEnding("Gym Reroof (copy) adhered")).toBe(false);
  });
});

describe("the line of copies", () => {
  it("every bid is its own start until a row says otherwise", () => {
    const a = bid();
    const b = bid();
    const roots = copyRoots([a, b]);
    expect(roots.get(a.id)).toBe(a.id);
    expect(roots.get(b.id)).toBe(b.id);
  });
  it("a copy, a copy of the copy and a second copy all start at the first bid", () => {
    const a = bid();
    const b = bid({ copied_from: a.id });
    const c = bid({ copied_from: b.id });
    const d = bid({ copied_from: a.id });
    const roots = copyRoots([d, c, b, a]);
    for (const x of [a, b, c, d]) expect(roots.get(x.id)).toBe(a.id);
  });
  it("two copies of a bid that is no longer on file still share its id", () => {
    const b = bid({ copied_from: "gone" });
    const c = bid({ copied_from: "gone" });
    const roots = copyRoots([b, c]);
    expect(roots.get(b.id)).toBe("gone");
    expect(roots.get(c.id)).toBe("gone");
  });
  it("a loop made by hand does not hang it", () => {
    const a = bid({ id: "loop-a", copied_from: "loop-b" });
    const b = bid({ id: "loop-b", copied_from: "loop-a" });
    expect(() => copyRoots([a, b])).not.toThrow();
  });
});

describe("why a bid is one of the project's others", () => {
  const won = () =>
    bid({ name: "Dock reroof", status: "won", site_id: SITE, opportunity_ids: [OPP] });
  it("nothing in common but the customer: not on the list", () => {
    expect(siblingReasons(won(), bid())).toEqual([]);
  });
  it("the same opportunity, from either side of the link", () => {
    expect(siblingReasons(won(), bid({ opportunity_ids: [OPP] }))).toEqual(["opportunity"]);
    expect(siblingReasons(won(), bid({ opportunity_ids: [OPP2, OPP] }))).toEqual(["opportunity"]);
    expect(siblingReasons(won(), bid({ opportunity_ids: [OPP2] }))).toEqual([]);
  });
  it("a copy by the row: the copy of the won bid, its source, and its sister copy", () => {
    const w = won();
    const child = bid({ copied_from: w.id });
    expect(siblingReasons(w, child, copyRoots([w, child]))).toEqual(["copy"]);
    const source = bid();
    const copyWon = bid({ status: "won", copied_from: source.id });
    const sister = bid({ copied_from: source.id });
    const roots = copyRoots([source, copyWon, sister]);
    expect(siblingReasons(copyWon, source, roots)).toEqual(["copy"]);
    expect(siblingReasons(copyWon, sister, roots)).toEqual(["copy"]);
  });
  it("an older copy is found by its name, with or without the ending on the won one", () => {
    const w = bid({ name: "Dock reroof adhered", status: "won" });
    expect(siblingReasons(w, bid({ name: "Dock Reroof Adhered (copy)" }))).toEqual(["copy"]);
    expect(siblingReasons(w, bid({ name: "dock reroof adhered (copy 2)" }))).toEqual(["copy"]);
    const copyWon = bid({ name: "Dock reroof adhered (copy)", status: "won" });
    expect(siblingReasons(copyWon, bid({ name: "Dock reroof adhered" }))).toEqual(["copy"]);
    expect(siblingReasons(copyWon, bid({ name: "Dock reroof adhered (copy 2)" }))).toEqual([
      "copy",
    ]);
  });
  it("the very same job name with no copy ending says so: same name", () => {
    const w = bid({ name: "Dock reroof", status: "won" });
    expect(siblingReasons(w, bid({ name: "dock  reroof" }))).toEqual(["name"]);
    expect(siblingReasons(w, bid({ name: "Dock reroof east" }))).toEqual([]);
  });
  it("two bids with no job name are not tied by it", () => {
    const w = bid({ name: "Untitled bid", status: "won" });
    expect(siblingReasons(w, bid({ name: "Untitled bid" }))).toEqual([]);
    expect(siblingReasons(w, bid({ name: "Untitled bid (copy)" }))).toEqual([]);
  });
  it("the same inspection, the same takeoff", () => {
    const w = bid({ status: "won", from_job_id: JOB, takeoff_id: TAKEOFF });
    expect(siblingReasons(w, bid({ from_job_id: JOB }))).toEqual(["inspection"]);
    expect(siblingReasons(w, bid({ takeoff_id: TAKEOFF }))).toEqual(["takeoff"]);
    expect(siblingReasons(w, bid({ from_job_id: "other", takeoff_id: "other" }))).toEqual([]);
    // Neither has one: nothing is the same.
    expect(siblingReasons(bid({ status: "won" }), bid())).toEqual([]);
  });
  it("the same property, when both have one", () => {
    expect(siblingReasons(won(), bid({ site_id: SITE }))).toEqual(["property"]);
    expect(siblingReasons(won(), bid({ site_id: OTHER_SITE }))).toEqual([]);
    expect(siblingReasons(bid({ status: "won", site_id: null }), bid({ site_id: null }))).toEqual(
      [],
    );
  });
  it("two buildings, or two roofs, on one property are two jobs", () => {
    const w = bid({ status: "won", site_id: SITE, building_id: "bldg-1", roof_id: "roof-1" });
    expect(siblingReasons(w, bid({ site_id: SITE, building_id: "bldg-2" }))).toEqual([]);
    expect(
      siblingReasons(w, bid({ site_id: SITE, building_id: "bldg-1", roof_id: "roof-2" })),
    ).toEqual([]);
    // The same building, or one of them names none: the property still ties them.
    expect(siblingReasons(w, bid({ site_id: SITE, building_id: "bldg-1" }))).toEqual(["property"]);
    expect(siblingReasons(w, bid({ site_id: SITE }))).toEqual(["property"]);
  });
  it("trade bids: the same property counts only for the same trade", () => {
    const paint = {
      kind: "trade",
      site_id: SITE,
      trade_type_id: "t-paint",
      trade_name: "Painting",
    };
    const w = bid({ ...paint, status: "won" });
    expect(siblingReasons(w, bid(paint))).toEqual(["property"]);
    expect(
      siblingReasons(
        w,
        bid({ kind: "trade", site_id: SITE, trade_type_id: "t-siding", trade_name: "Siding" }),
      ),
    ).toEqual([]);
    // A deleted trade leaves no id on the bid: the name it was saved with decides.
    expect(
      sameTrade({ trade_type_id: null, trade_name: "Painting" }, { trade_name: " painting " }),
    ).toBe(true);
    expect(sameTrade({ trade_name: "" }, { trade_name: "" })).toBe(false);
    // A copy of a trade bid is still a copy, whatever the property.
    const child = bid({ kind: "trade", copied_from: w.id });
    expect(siblingReasons(w, child, copyRoots([w, child]))).toEqual(["copy"]);
  });
  it("every reason that holds is said, the strongest first, in a few plain words", () => {
    const w = bid({
      name: "Dock reroof",
      status: "won",
      site_id: SITE,
      from_job_id: JOB,
      takeoff_id: TAKEOFF,
      opportunity_ids: [OPP],
    });
    const all = bid({
      name: "Dock reroof (copy)",
      site_id: SITE,
      from_job_id: JOB,
      takeoff_id: TAKEOFF,
      opportunity_ids: [OPP],
    });
    const reasons = siblingReasons(w, all);
    expect(reasons).toEqual(["opportunity", "copy", "inspection", "takeoff", "property"]);
    expect(siblingWhy(reasons)).toBe(
      "same opportunity, a copy, same inspection, same takeoff, same property",
    );
    expect(SIBLING_REASONS.map((r) => SIBLING_REASON_WORDS[r])).toEqual([
      "same opportunity",
      "a copy",
      "same inspection",
      "same takeoff",
      "same property",
      "same name",
    ]);
  });
});

describe("which bids can be marked at all", () => {
  const w = bid({ name: "Dock reroof", status: "won", site_id: SITE });
  const tied = (over: Partial<ProjectBid> = {}) => bid({ site_id: SITE, ...over });
  it("a Draft and a Submitted one of the same customer and kind", () => {
    expect(siblingRefusal(w, tied())).toBeNull();
    expect(siblingRefusal(w, tied({ status: "submitted" }))).toBeNull();
    // A status from Bid-Advantage days reads as Draft, as everywhere else.
    expect(siblingRefusal(w, tied({ status: "in_progress" }))).toBeNull();
  });
  it("not one that is already Won, Lost or Unused, and it says which", () => {
    expect(siblingRefusal(w, tied({ status: "won" }))).toBe("it is already Won");
    expect(siblingRefusal(w, tied({ status: "lost" }))).toBe("it is already Lost");
    expect(siblingRefusal(w, tied({ status: "unused" }))).toBe("it is already Unused");
  });
  it("not a deleted one, not one that is not there, not the won bid itself", () => {
    expect(siblingRefusal(w, tied({ deleted_at: "2026-12-01T12:00:00Z" }))).toBe("it was deleted");
    expect(siblingRefusal(w, null)).toBe("it was not found");
    expect(siblingRefusal(w, w)).toBe("it is the bid you marked Won");
  });
  it("not another customer's, not the other kind, not one with nothing in common", () => {
    expect(siblingRefusal(w, tied({ account_id: OTHER_ACC }))).toBe(NOT_OF_PROJECT);
    expect(siblingRefusal(w, tied({ account_id: null }))).toBe(NOT_OF_PROJECT);
    expect(siblingRefusal(w, tied({ kind: "trade" }))).toBe(NOT_OF_PROJECT);
    expect(siblingRefusal(w, bid())).toBe(NOT_OF_PROJECT);
    expect(NOT_OF_PROJECT).toBe("it is not one of this project's bids");
  });
  it("a won bid with no customer has no others: the customer is never empty on both", () => {
    const lone = bid({ status: "won", account_id: null, site_id: SITE });
    expect(projectSiblings(lone, [lone, bid({ account_id: null, site_id: SITE })])).toEqual([]);
  });
  it("a row from before bids had a kind is a roofing bid", () => {
    expect(siblingRefusal(w, tied({ kind: null }))).toBeNull();
  });
});

describe("the list", () => {
  it("is every other bid that passes, the strongest tie first, then by name", () => {
    const w = bid({ name: "Dock reroof", status: "won", site_id: SITE, opportunity_ids: [OPP] });
    const byProperty = bid({ name: "Alpha canopy", site_id: SITE });
    const byOpp = bid({ name: "Zeta option", opportunity_ids: [OPP] });
    const copyB = bid({ name: "Beta", copied_from: w.id });
    const copyA = bid({ name: "Alpha", copied_from: w.id });
    const found = projectSiblings(w, [
      byProperty,
      bid(),
      byOpp,
      bid({ site_id: SITE, status: "lost" }),
      w,
      copyB,
      bid({ site_id: SITE, deleted_at: "2026-12-01T12:00:00Z" }),
      copyA,
    ]);
    expect(found.map((f) => f.bid.id)).toEqual([byOpp.id, copyA.id, copyB.id, byProperty.id]);
    expect(found.map((f) => f.reasons[0])).toEqual(["opportunity", "copy", "copy", "property"]);
  });
  it("a copy is found through a bid between them that is closed or deleted", () => {
    const first = bid({ name: "First", status: "lost" });
    const second = bid({
      name: "Second",
      copied_from: first.id,
      deleted_at: "2026-12-01T12:00:00Z",
    });
    const third = bid({ name: "Third", copied_from: second.id });
    const w = bid({ name: "Fourth", status: "won", copied_from: first.id });
    const found = projectSiblings(w, [first, second, third, w]);
    expect(found.map((f) => f.bid.id)).toEqual([third.id]);
    expect(found[0]!.reasons).toEqual(["copy"]);
  });
});

// ══ 2. the opportunity follows the won bid ══════════════════════════════════════════════════

describe("which opportunity follows the won bid", () => {
  const opp = (over: Partial<SiblingOpportunity> = {}): SiblingOpportunity => ({
    id: OPP,
    title: "Dock leak",
    bid_id: "s-1",
    care: false,
    ...over,
  });
  const marked = [{ id: "s-1", opportunity_ids: [OPP] }, { id: "s-2" }];
  it("the one opportunity tied to the bids being marked, when the won bid has none", () => {
    expect(
      opportunityToFollow({ wonHasOpportunity: false, marked, opportunities: [opp()] }),
    ).toEqual(opp());
  });
  it("nothing when the won bid already has its own", () => {
    expect(
      opportunityToFollow({ wonHasOpportunity: true, marked, opportunities: [opp()] }),
    ).toBeNull();
  });
  it("nothing when two different opportunities are involved, and nothing when none is", () => {
    expect(
      opportunityToFollow({
        wonHasOpportunity: false,
        marked: [...marked, { id: "s-3", opportunity_ids: [OPP2] }],
        opportunities: [opp(), opp({ id: OPP2, bid_id: "s-3" })],
      }),
    ).toBeNull();
    expect(
      opportunityToFollow({ wonHasOpportunity: false, marked: [{ id: "s-2" }], opportunities: [] }),
    ).toBeNull();
  });
  it("two marked bids tied to the same one opportunity: that one", () => {
    expect(
      opportunityToFollow({
        wonHasOpportunity: false,
        marked: [
          { id: "s-1", opportunity_ids: [OPP] },
          { id: "s-2", opportunity_ids: [OPP] },
        ],
        opportunities: [opp()],
      })?.id,
    ).toBe(OPP);
  });
  it("an opportunity from a Roof Care request is left alone, and so is one that cannot be asked", () => {
    for (const care of [true, null])
      expect(
        opportunityToFollow({ wonHasOpportunity: false, marked, opportunities: [opp({ care })] }),
      ).toBeNull();
  });
  it("its own pointer only moves from a bid that is being marked", () => {
    // It names a bid that stays as it is (a tick taken off, or a closed bid): nothing is tied.
    expect(
      opportunityToFollow({
        wonHasOpportunity: false,
        marked,
        opportunities: [opp({ bid_id: "somebody-else" })],
      }),
    ).toBeNull();
    // An empty pointer (the bid names it from its own side only) can be filled.
    expect(
      opportunityToFollow({
        wonHasOpportunity: false,
        marked,
        opportunities: [opp({ bid_id: null })],
      })?.id,
    ).toBe(OPP);
  });
  it("the popup's line follows the ticks", () => {
    const ask: SiblingsAsk = {
      won: { id: "w", name: "Dock reroof (copy)" },
      won_has_opportunity: false,
      siblings: [
        {
          id: "s-1",
          name: "Dock reroof",
          status: "draft",
          grand_total: 100,
          reasons: ["copy"],
          opportunity_ids: [OPP],
        },
        {
          id: "s-2",
          name: "Dock reroof (copy 2)",
          status: "draft",
          grand_total: 100,
          reasons: ["copy"],
          opportunity_ids: [],
        },
      ],
      opportunities: [opp()],
    };
    const line = 'The opportunity "Dock leak" will follow the bid you marked Won.';
    expect(followForTicks(ask, new Set(["s-1", "s-2"]))).toBe(line);
    expect(followForTicks(ask, new Set(["s-1"]))).toBe(line);
    // The bid that holds the opportunity is unticked: nothing follows, nothing is said.
    expect(followForTicks(ask, new Set(["s-2"]))).toBeNull();
    expect(followForTicks(ask, new Set())).toBeNull();
    expect(followForTicks({ ...ask, won_has_opportunity: true }, new Set(["s-1"]))).toBeNull();
    expect(opportunityFollowLine("Dock leak")).toBe(line);
  });
});

// ══ 3. the words ════════════════════════════════════════════════════════════════════════════

describe("the popup's words", () => {
  it("the title and the two buttons, as he was told them", () => {
    expect(UNUSED_OFFER_TITLE).toBe("Mark the other bids of this project Unused?");
    expect(UNUSED_OFFER_LEAVE).toBe("Leave them as they are");
    expect(unusedOfferButton(2)).toBe("Mark 2 Unused");
    expect(unusedOfferButton(1)).toBe("Mark 1 Unused");
    expect(unusedOfferButton(0)).toBe("Mark 0 Unused");
  });
  it("says nothing changes until the button is pressed", () => {
    expect(unusedOfferLine("Dock reroof (copy)")).toBe(
      '"Dock reroof (copy)" is marked Won. These bids look like the same project. Nothing changes until you press the button.',
    );
  });
  it("a total reads as it does on the Bids list", () => {
    expect(siblingTotal(48250)).toBe("$48,250.00");
    expect(siblingTotal("1234.5")).toBe("$1,234.50");
    expect(siblingTotal(null)).toBe("$0.00");
    // The Bids list's own formatter, word for word.
    const list = 'n.toLocaleString("en-US", { style: "currency", currency: "USD" })';
    expect(read("src/routes/bids.tsx")).toContain(`const money = (n: number) => ${list};`);
    expect(flat(read("src/lib/bid-siblings.ts"))).toContain(
      '.toLocaleString("en-US", { style: "currency", currency: "USD" })',
    );
  });
  it("no dash, no arrow and no jargon in anything shown", () => {
    const shown = [
      UNUSED_OFFER_TITLE,
      UNUSED_OFFER_LEAVE,
      unusedOfferButton(3),
      unusedOfferLine("A"),
      opportunityFollowLine("B"),
      SIBLINGS_NOT_READ,
      NOT_OF_PROJECT,
      notWonAnyMore("A"),
      markedSentence(2)!,
      refusedSentence({ name: "A", reason: "it was deleted" }),
      followedSentence({ title: "B", status: "won" }),
      ...Object.values(SIBLING_REASON_WORDS),
    ].join(" ");
    expect(shown).not.toMatch(/[—–→]|->|sibling|lineage|null|undefined/i);
  });
});

describe("what the screen says afterwards", () => {
  it("how many were marked", () => {
    expect(markedSentence(2)).toBe("Marked 2 bids Unused.");
    expect(markedSentence(1)).toBe("Marked 1 bid Unused.");
    expect(markedSentence(0)).toBeNull();
  });
  it("each one that was refused, with the reason", () => {
    expect(refusedSentence({ name: "Dock reroof (copy)", reason: "it is already Won" })).toBe(
      '"Dock reroof (copy)" could not be marked: it is already Won.',
    );
    expect(refusedSentence({ name: null, reason: "it was not found" })).toBe(
      "A bid could not be marked: it was not found.",
    );
  });
  it("that the opportunity followed, and that it is Won when it is", () => {
    expect(followedSentence({ title: "Dock leak", status: "won" })).toBe(
      'The opportunity "Dock leak" now follows the bid you marked Won. It is Won.',
    );
    expect(followedSentence({ title: "Dock leak", status: "quoted" })).toBe(
      'The opportunity "Dock leak" now follows the bid you marked Won.',
    );
  });
  it("both, each in its own line: what went well and every thing that did not", () => {
    const done: SiblingsMarked = {
      marked: [
        { id: "1", name: "A" },
        { id: "2", name: "B" },
      ],
      refused: [{ id: "3", name: "C", reason: "it is already Lost" }],
      followed: { id: OPP, title: "Dock leak", status: "won" },
      follow_error: null,
    };
    expect(markedToasts(done)).toEqual({
      ok: [
        "Marked 2 bids Unused.",
        'The opportunity "Dock leak" now follows the bid you marked Won. It is Won.',
      ],
      errors: ['"C" could not be marked: it is already Lost.'],
    });
    // An opportunity that should have followed and did not: said as an error, in whole.
    expect(followErrorSentence(FOLLOW_NOT_WRITTEN)).toBe(
      "The opportunity could not be tied to the bid you marked Won: it was changed a moment ago, or it could not be written.",
    );
    expect(followStatusErrorSentence("Forbidden.")).toBe(
      "The opportunity's status did not change: Forbidden.",
    );
    expect(
      markedToasts({
        marked: [],
        refused: [],
        followed: null,
        follow_error: followErrorSentence("no way in."),
      }),
    ).toEqual({
      ok: [],
      errors: ["The opportunity could not be tied to the bid you marked Won: no way in."],
    });
  });
  it("the whole press is refused when the bid is not Won any more", () => {
    expect(notWonAnyMore("Dock reroof")).toBe(
      'Nothing was marked. "Dock reroof" is no longer Won.',
    );
  });
});

// ══ 4. the server ═══════════════════════════════════════════════════════════════════════════

const EST = "ffffffff-0000-4000-8000-000000000001";
const OWNER_OF_OPP = "ffffffff-0000-4000-8000-000000000002";
const WON = "10000000-0000-4000-8000-000000000001";
const SRC = "10000000-0000-4000-8000-000000000002";
const SIS = "10000000-0000-4000-8000-000000000003";
const FAR = "10000000-0000-4000-8000-000000000004";

/** The database function as 20261202110000 writes it (the rule's twin, plus its two steps). */
const syncRpc: FakeRpc = (args, tables) => {
  const b = (tables["bids"] ?? []).find((r) => r["id"] === args["p_bid"]);
  if (!b) return { action: "none", reason: "no bid" };
  const live = (tables["crm_opportunities"] ?? []).filter(
    (x) => !x["deleted_at"] && (x["bid_id"] === b["id"] || x["id"] === b["opportunity_id"]),
  );
  const o = live.find((x) => x["bid_id"] === b["id"]) ?? live[0];
  if (!o) return { action: "none", reason: "no opportunity" };
  const holder = (tables["bids"] ?? []).find((r) => r["id"] === o["bid_id"] && !r["deleted_at"]);
  if (o["bid_id"] !== b["id"] && holder)
    return {
      action: "unchanged",
      reason: "other bid",
      opportunity_id: o["id"],
      status: o["status"],
    };
  const to = oppStatusFromBid(b["status"] as string, o["status"] as string);
  if (!to) return { action: "unchanged", opportunity_id: o["id"], status: o["status"] };
  const care = (tables["public_requests"] ?? []).some(
    (q) => q["opportunity_id"] === o["id"] && q["kind"] === "care",
  );
  if ((to === "won" || to === "lost") && care)
    return { action: "unchanged", reason: "care", opportunity_id: o["id"], wanted: to };
  const from = o["status"];
  o["status"] = to;
  return { action: "updated", opportunity_id: o["id"], from, to };
};

const bidRow = (over: Row): Row => ({
  name: "Made-up job",
  kind: "roof",
  status: "draft",
  grand_total: 1000,
  data: {},
  lost_reason: null,
  account_id: ACC,
  site_id: null,
  building_id: null,
  roof_id: null,
  opportunity_id: null,
  from_job_id: null,
  takeoff_id: null,
  copied_from: null,
  trade_type_id: null,
  submitted_at: null,
  status_changed_at: "2026-12-01T12:00:00Z",
  won_on: null,
  due_date: "2026-12-10",
  deleted_at: null,
  updated_at: "2026-12-01T12:00:00Z",
  created_at: "2026-11-20T12:00:00Z",
  created_by: EST,
  ...over,
});
const oppRow = (over: Row): Row => ({
  id: OPP,
  title: "Dock leak",
  account_id: ACC,
  site_id: null,
  bid_id: null,
  assignee_id: OWNER_OF_OPP,
  status: "quoted",
  expected_close: null,
  deleted_at: null,
  created_at: "2026-11-20T12:00:00Z",
  updated_at: "2026-11-21T12:00:00Z",
  ...over,
});

let env: ReturnType<typeof fakeSupabase>;
/**
 * The owner's case: the first bid holds the opportunity, a copy of it was marked Won, and a
 * second copy is still a draft. A fourth bid of the customer has nothing in common with them.
 */
function setup(o: { bids?: Row[]; opps?: Row[]; care?: string[] } = {}) {
  notified.calls.length = 0;
  env = fakeSupabase(
    {
      profiles: [
        {
          id: EST,
          role: "user",
          access: ["estimate"],
          technician: false,
          full_name: "Eve Estimator",
          email: "eve@example.com",
        },
        {
          id: OWNER_OF_OPP,
          role: "user",
          access: ["customers"],
          technician: false,
          full_name: "Sam Sales",
          email: "sam@example.com",
        },
      ],
      bids: o.bids ?? [
        bidRow({ id: SRC, name: "Dock reroof adhered", opportunity_id: OPP, grand_total: 48250 }),
        bidRow({
          id: WON,
          name: "Dock reroof adhered (copy)",
          status: "won",
          won_on: "2026-12-02",
          copied_from: SRC,
          grand_total: 51900,
        }),
        bidRow({
          id: SIS,
          name: "Dock reroof fastened",
          status: "submitted",
          submitted_at: "2026-11-28T12:00:00Z",
          copied_from: SRC,
          grand_total: 44100,
        }),
        bidRow({ id: FAR, name: "Office canopy" }),
      ],
      crm_opportunities: o.opps ?? [oppRow({ bid_id: SRC })],
      public_requests: (o.care ?? []).map((id, i) => ({
        id: `q${i}`,
        opportunity_id: id,
        kind: "care",
      })),
      crm_followups: [],
      crm_contact_log: [],
      crm_accounts: [{ id: ACC, name: "Made-up Schools" }],
      crm_sites: [],
      bid_locks: [],
      service_jobs: [],
      tasks: [],
      crm_settings: [{ id: 1, opportunity_close_days: 30 }],
    },
    { rpcs: { sync_opportunity_from_bid: syncRpc } },
  );
}
const call = <T>(fn: unknown, data: Row, db: unknown = env.db) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: db, userId: EST },
  });
const bidOf = (id: string) => env.tables["bids"]!.find((b) => b["id"] === id)!;
const oppOf = (id: string = OPP) => env.tables["crm_opportunities"]!.find((x) => x["id"] === id)!;
const bidWrites = () => env.writes.filter((w) => w.table === "bids");
beforeEach(() => setup());

describe("the server lists the project's other bids", () => {
  it("each with its name, status, total, why, and the opportunity tied to it", async () => {
    const ask = await call<SiblingsAsk>(listBidSiblings, { id: WON });
    expect(ask.won).toEqual({ id: WON, name: "Dock reroof adhered (copy)" });
    expect(ask.won_has_opportunity).toBe(false);
    expect(ask.siblings).toEqual([
      {
        id: SRC,
        name: "Dock reroof adhered",
        status: "draft",
        grand_total: 48250,
        reasons: ["copy"],
        opportunity_ids: [OPP],
      },
      {
        id: SIS,
        name: "Dock reroof fastened",
        status: "submitted",
        grand_total: 44100,
        reasons: ["copy"],
        opportunity_ids: [],
      },
    ]);
    expect(ask.opportunities).toEqual([{ id: OPP, title: "Dock leak", bid_id: SRC, care: false }]);
  });
  it("only reads: nothing is written by asking", async () => {
    await call(listBidSiblings, { id: WON });
    expect(env.writes).toEqual([]);
  });
  it("none for a bid that is not Won, and none when nothing is tied to it", async () => {
    expect((await call<SiblingsAsk>(listBidSiblings, { id: SRC })).siblings).toEqual([]);
    setup({
      bids: [bidRow({ id: WON, status: "won" }), bidRow({ id: FAR, name: "Office canopy" })],
    });
    expect((await call<SiblingsAsk>(listBidSiblings, { id: WON })).siblings).toEqual([]);
  });
  it("an opportunity tied only by its own pointer is found too", async () => {
    setup({
      bids: [
        bidRow({ id: SRC, name: "Dock reroof" }),
        bidRow({ id: WON, name: "Dock reroof (copy)", status: "won" }),
      ],
      opps: [oppRow({ bid_id: SRC })],
    });
    const ask = await call<SiblingsAsk>(listBidSiblings, { id: WON });
    expect(ask.siblings[0]!.opportunity_ids).toEqual([OPP]);
  });
  it("says when an opportunity came from a Roof Care request", async () => {
    setup({ care: [OPP] });
    const ask = await call<SiblingsAsk>(listBidSiblings, { id: WON });
    expect(ask.opportunities[0]!.care).toBe(true);
    expect(followForTicks(ask, new Set([SRC, SIS]))).toBeNull();
  });
  it("a bid that is gone is said, not passed over", async () => {
    await expect(
      call(listBidSiblings, { id: "10000000-0000-4000-8000-00000000dead" }),
    ).rejects.toThrow("Bid not found");
  });
});

describe("the server marks the ticked ones Unused", () => {
  it("writes each as a hand change to Unused does: status, stamps, who, no lost reason", async () => {
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SRC, SIS] });
    expect(out.marked).toEqual([
      { id: SRC, name: "Dock reroof adhered" },
      { id: SIS, name: "Dock reroof fastened" },
    ]);
    expect(out.refused).toEqual([]);
    for (const id of [SRC, SIS]) {
      const b = bidOf(id);
      expect(b["status"]).toBe("unused");
      expect(b["lost_reason"]).toBeNull();
      expect(b["won_on"]).toBeNull();
      expect(b["updated_by_name"]).toBe("Eve Estimator");
      expect(b["status_changed_at"]).not.toBe("2026-12-01T12:00:00Z");
    }
    // The first time it was submitted stays on the bid.
    expect(bidOf(SIS)["submitted_at"]).toBe("2026-11-28T12:00:00Z");
    // The won bid and the unrelated one are as they were.
    expect(bidOf(WON)["status"]).toBe("won");
    expect(bidOf(FAR)["status"]).toBe("draft");
  });
  it("is the same write as setBidStatus makes for one bid by hand", async () => {
    await call(markBidSiblingsUnused, { id: WON, ids: [SIS] });
    const viaPopup = { ...bidOf(SIS) };
    setup();
    await call(setBidStatus, { id: SIS, status: "unused" });
    const byHand = { ...bidOf(SIS) };
    for (const k of ["updated_at", "status_changed_at"]) {
      delete viaPopup[k];
      delete byHand[k];
    }
    expect(viaPopup).toEqual(byHand);
  });
  it("only the ticked ones", async () => {
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SIS] });
    expect(out.marked.map((m) => m.id)).toEqual([SIS]);
    expect(bidOf(SRC)["status"]).toBe("draft");
  });
  it("refuses a bid that is not one of the project's others, and marks the rest", async () => {
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [FAR, SIS] });
    expect(out.marked.map((m) => m.id)).toEqual([SIS]);
    expect(out.refused).toEqual([{ id: FAR, name: "Office canopy", reason: NOT_OF_PROJECT }]);
    expect(bidOf(FAR)["status"]).toBe("draft");
  });
  it("refuses one that is closed, deleted, gone, or the won bid itself, with the reason", async () => {
    bidOf(SRC)["status"] = "lost";
    bidOf(SIS)["deleted_at"] = "2026-12-02T10:00:00Z";
    const gone = "10000000-0000-4000-8000-00000000dead";
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, {
      id: WON,
      ids: [SRC, SIS, gone, WON],
    });
    expect(out.marked).toEqual([]);
    expect(out.refused).toEqual([
      { id: SRC, name: "Dock reroof adhered", reason: "it is already Lost" },
      { id: SIS, name: "Dock reroof fastened", reason: "it was deleted" },
      { id: gone, name: null, reason: "it was not found" },
      { id: WON, name: "Dock reroof adhered (copy)", reason: "it is the bid you marked Won" },
    ]);
    expect(bidWrites()).toEqual([]);
    expect(bidOf(SRC)["status"]).toBe("lost");
  });
  it("another customer's bid is never marked, whatever it has in common", async () => {
    env.tables["bids"]!.push(
      bidRow({
        id: FAR.replace(/4$/, "9"),
        name: "Dock reroof adhered (copy 2)",
        account_id: OTHER_ACC,
      }),
    );
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, {
      id: WON,
      ids: [FAR.replace(/4$/, "9")],
    });
    // It is not read at all (only the won bid's customer's bids are), so it is "not found".
    expect(out.marked).toEqual([]);
    expect(out.refused[0]!.reason).toBe("it was not found");
    expect(bidWrites()).toEqual([]);
  });
  it("marks nothing when the bid is no longer Won (an Undo since the popup opened)", async () => {
    bidOf(WON)["status"] = "draft";
    await expect(call(markBidSiblingsUnused, { id: WON, ids: [SRC, SIS] })).rejects.toThrow(
      'Nothing was marked. "Dock reroof adhered (copy)" is no longer Won.',
    );
    expect(env.writes).toEqual([]);
  });
  it("asks for at least one bid", async () => {
    expect(() => call(markBidSiblingsUnused, { id: WON, ids: [] })).toThrow();
    expect(env.writes).toEqual([]);
  });
});

describe("the opportunity follows the won bid", () => {
  it("both sides of the link are written, and the database's own rule makes it Won", async () => {
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SRC, SIS] });
    expect(oppOf()["bid_id"]).toBe(WON);
    expect(bidOf(WON)["opportunity_id"]).toBe(OPP);
    expect(oppOf()["status"]).toBe("won");
    expect(out.followed).toEqual({ id: OPP, title: "Dock leak", status: "won" });
    expect(out.follow_error).toBeNull();
    // Asked of the database for the won bid, once; never for a bid marked Unused.
    expect(env.rpcCalls.filter((c) => c.fn === "sync_opportunity_from_bid")).toEqual([
      { fn: "sync_opportunity_from_bid", args: { p_bid: WON } },
    ]);
  });
  it("never unties: the bid set aside still says which opportunity it came from", async () => {
    await call(markBidSiblingsUnused, { id: WON, ids: [SRC, SIS] });
    expect(bidOf(SRC)["opportunity_id"]).toBe(OPP);
    for (const w of env.writes) {
      expect(w.op).not.toBe("delete");
      if (w.table === "bids") expect(w.payload).not.toHaveProperty("opportunity_id", null);
      if (w.table === "crm_opportunities") expect(w.payload).not.toHaveProperty("bid_id", null);
    }
  });
  it("the opportunity is tied and Won BEFORE the bids are marked, so its person is not told it is back with them", async () => {
    await call(markBidSiblingsUnused, { id: WON, ids: [SRC, SIS] });
    const order = env.writes.map((w) => `${w.table}:${Object.keys(w.payload ?? {})[0]}`);
    expect(order.indexOf("crm_opportunities:bid_id")).toBeGreaterThan(-1);
    expect(order.indexOf("crm_opportunities:bid_id")).toBeLessThan(order.indexOf("bids:status"));
    expect(notified.calls.filter((c) => c.kind === "followup")).toEqual([]);
  });
  it("the hand-back a hand change to Unused sends still goes when the opportunity stays open", async () => {
    // The first bid's tick is taken off: nothing follows. The one bid marked is the last open
    // step of another open opportunity of its own, and that one's person is told, as always.
    setup({
      bids: [
        bidRow({ id: WON, name: "Dock reroof (copy)", status: "won", copied_from: SRC }),
        bidRow({ id: SRC, name: "Dock reroof", opportunity_id: OPP }),
      ],
      opps: [oppRow({ bid_id: SRC, status: "open" })],
      care: [OPP],
    });
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SRC] });
    expect(out.followed).toBeNull();
    expect(oppOf()["status"]).toBe("open");
    expect(notified.calls.filter((c) => c.kind === "followup")).toEqual([
      { ids: [OWNER_OF_OPP], kind: "followup" },
    ]);
  });
  it("only when the bid that holds it is among those being marked", async () => {
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SIS] });
    expect(out.followed).toBeNull();
    expect(out.follow_error).toBeNull();
    expect(oppOf()["bid_id"]).toBe(SRC);
    expect(oppOf()["status"]).toBe("quoted");
    expect(bidOf(WON)["opportunity_id"]).toBeNull();
  });
  it("two different opportunities: nothing is tied and nothing is said", async () => {
    bidOf(SIS)["opportunity_id"] = OPP2;
    env.tables["crm_opportunities"]!.push(oppRow({ id: OPP2, title: "Dock coating", bid_id: SIS }));
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SRC, SIS] });
    expect(out.marked).toHaveLength(2);
    expect(out.followed).toBeNull();
    expect(out.follow_error).toBeNull();
    expect(oppOf(OPP)["bid_id"]).toBe(SRC);
    expect(oppOf(OPP2)["bid_id"]).toBe(SIS);
    expect(bidOf(WON)["opportunity_id"]).toBeNull();
    expect(markedToasts(out)).toEqual({ ok: ["Marked 2 bids Unused."], errors: [] });
  });
  it("the won bid already has its own opportunity: nothing is tied", async () => {
    bidOf(WON)["opportunity_id"] = OPP2;
    env.tables["crm_opportunities"]!.push(
      oppRow({ id: OPP2, title: "Dock coating", bid_id: WON, status: "won" }),
    );
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SRC, SIS] });
    expect(out.followed).toBeNull();
    expect(oppOf(OPP)["bid_id"]).toBe(SRC);
    expect(bidOf(WON)["opportunity_id"]).toBe(OPP2);
  });
  it("a Roof Care request's opportunity is left alone", async () => {
    setup({ care: [OPP] });
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SRC, SIS] });
    expect(out.marked).toHaveLength(2);
    expect(out.followed).toBeNull();
    expect(oppOf()["bid_id"]).toBe(SRC);
    expect(oppOf()["status"]).toBe("quoted");
    expect(bidOf(WON)["opportunity_id"]).toBeNull();
    expect(env.rpcCalls.filter((c) => c.fn === "sync_opportunity_from_bid")).toEqual([]);
  });
  it("a deleted opportunity is nobody's", async () => {
    setup({ opps: [oppRow({ bid_id: SRC, deleted_at: "2026-12-01T09:00:00Z" })] });
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SRC, SIS] });
    expect(out.followed).toBeNull();
    expect(oppOf()["bid_id"]).toBe(SRC);
  });
  it("a bid tied only by the opportunity's own pointer keeps its tie when the pointer moves", async () => {
    // A link from before Oct 12: the opportunity names the bid, the bid names nothing.
    setup({
      bids: [
        bidRow({ id: SRC, name: "Dock reroof" }),
        bidRow({ id: WON, name: "Dock reroof (copy)", status: "won" }),
      ],
      opps: [oppRow({ bid_id: SRC })],
    });
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SRC] });
    expect(out.followed).toEqual({ id: OPP, title: "Dock leak", status: "won" });
    expect(oppOf()["bid_id"]).toBe(WON);
    expect(bidOf(WON)["opportunity_id"]).toBe(OPP);
    // The bid set aside now says which opportunity it came from, on its own side.
    expect(bidOf(SRC)["opportunity_id"]).toBe(OPP);
  });
  it("somebody moved the opportunity to another bid meanwhile: nothing is tied, and it is said", async () => {
    // Between the read and the write the opportunity's pointer went to a bid that is not being
    // marked: the tie writes nothing and answers so.
    const real = env.db as unknown as { from: (t: string) => Row; rpc: unknown };
    let reads = 0;
    const racing = {
      rpc: real.rpc,
      from: (table: string) => {
        const b = real.from(table);
        if (table !== "crm_opportunities") return b;
        const select = b["select"] as (cols?: string) => unknown;
        b["select"] = (cols?: string) => {
          // The third read of the table is the tie's own, just before it writes.
          reads += 1;
          if (reads === 3) oppOf()["bid_id"] = FAR;
          return select(cols);
        };
        return b;
      },
    };
    const out = await call<SiblingsMarked>(
      markBidSiblingsUnused,
      { id: WON, ids: [SRC, SIS] },
      racing,
    );
    expect(out.followed).toBeNull();
    expect(out.follow_error).toBe(followErrorSentence(FOLLOW_NOT_WRITTEN));
    expect(oppOf()["bid_id"]).toBe(FAR);
    expect(bidOf(WON)["opportunity_id"]).toBeNull();
    // The bids are still marked: that part was asked for and could be done.
    expect(out.marked.map((m) => m.id)).toEqual([SRC, SIS]);
  });
  it("tied, but the database refuses to move its status: both are said", async () => {
    const real = env.db as unknown as { from: unknown; rpc: (f: string, a: Row) => unknown };
    const refusing = {
      from: real.from,
      rpc: async (fn: string, args: Row) =>
        fn === "sync_opportunity_from_bid"
          ? { data: null, error: { code: "42501", message: "Forbidden" } }
          : real.rpc(fn, args),
    };
    const out = await call<SiblingsMarked>(
      markBidSiblingsUnused,
      { id: WON, ids: [SRC] },
      refusing,
    );
    expect(oppOf()["bid_id"]).toBe(WON);
    expect(out.followed).toEqual({ id: OPP, title: "Dock leak", status: null });
    expect(out.follow_error).toBe("The opportunity's status did not change: Forbidden.");
    expect(markedToasts(out)).toEqual({
      ok: [
        "Marked 1 bid Unused.",
        'The opportunity "Dock leak" now follows the bid you marked Won.',
      ],
      errors: ["The opportunity's status did not change: Forbidden."],
    });
  });
  it("afterwards the bid that was set aside no longer moves the opportunity", async () => {
    await call(markBidSiblingsUnused, { id: WON, ids: [SRC, SIS] });
    // Somebody marks the set-aside bid Lost by hand: the opportunity follows the bid it names.
    await call(setBidStatus, { id: SRC, status: "lost", lostReason: "price" });
    expect(bidOf(SRC)["status"]).toBe("lost");
    expect(oppOf()["status"]).toBe("won");
  });
});

describe("linkBid still ties a bid and an opportunity as before", () => {
  it("an opportunity that names another bid is refused; an empty one is tied on both sides", async () => {
    await expect(call(linkBid, { opportunityId: OPP, bidId: SIS })).rejects.toThrow(
      "This opportunity is already linked to another bid",
    );
    setup({ opps: [oppRow({ bid_id: null })] });
    const r = await call<{ linked: boolean }>(linkBid, { opportunityId: OPP, bidId: SIS });
    expect(r.linked).toBe(true);
    expect(oppOf()["bid_id"]).toBe(SIS);
    expect(bidOf(SIS)["opportunity_id"]).toBe(OPP);
  });
});

// ── a copy remembers its source, and the column may not be there yet ────────────────────────

/** The stand-in, behaving as a database that has no `copied_from` column yet. */
function withoutTheColumn(db: unknown): { db: unknown; refused: string[] } {
  const refused: string[] = [];
  const failing = (error: Row) => {
    const b: Row = {};
    for (const k of ["eq", "limit", "select", "is", "in"]) b[k] = () => b;
    b["maybeSingle"] = async () => ({ data: null, error });
    b["single"] = async () => ({ data: null, error });
    b["then"] = (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error }).then(res);
    return b;
  };
  const real = db as { from: (t: string) => Row; rpc: unknown; storage: unknown };
  return {
    refused,
    db: {
      rpc: real.rpc,
      storage: real.storage,
      from: (table: string) => {
        const b = real.from(table);
        if (table !== "bids") return b;
        const select = b["select"] as (cols?: string) => unknown;
        const insert = b["insert"] as (p: Row) => unknown;
        b["select"] = (cols?: string) => {
          if (!(cols ?? "").includes("copied_from")) return select(cols);
          refused.push("select");
          return failing({ code: "42703", message: "column bids.copied_from does not exist" });
        };
        b["insert"] = (p: Row) => {
          if (!("copied_from" in p)) return insert(p);
          refused.push("insert");
          return failing({
            code: "PGRST204",
            message: "Could not find the 'copied_from' column of 'bids' in the schema cache",
          });
        };
        return b;
      },
    },
  };
}

describe("a copy remembers which bid it was made from", () => {
  it("the copy of a project bid carries its source", async () => {
    const copy = await call<Row>(duplicateBid, { id: SRC, dueDate: "2026-12-20" });
    const row = bidOf(copy["id"] as string);
    expect(row["copied_from"]).toBe(SRC);
    expect(row["name"]).toBe("Dock reroof adhered (copy)");
    expect(row["opportunity_id"]).toBeNull();
  });
  it("and so does the copy of a trade bid: the one copy path serves both", async () => {
    bidOf(FAR)["kind"] = "trade";
    const copy = await call<Row>(duplicateBid, { id: FAR, dueDate: "2026-12-20" });
    expect(bidOf(copy["id"] as string)["copied_from"]).toBe(FAR);
    expect(bidOf(copy["id"] as string)["kind"]).toBe("trade");
    // Neither list has a copy call of its own.
    for (const f of ["src/routes/bids.tsx", "src/components/trade/trade-bids-list.tsx"])
      expect(read(f)).toContain("useServerFn(duplicateBid)");
    expect(read("src/lib/trade-bids.functions.ts")).not.toContain("duplicateBidRow");
  });
  it("a copy made today is then one of its source's others, whatever it was named", async () => {
    const copy = await call<Row>(duplicateBid, {
      id: FAR,
      name: "Canopy, second option",
      dueDate: "2026-12-20",
    });
    bidOf(FAR)["status"] = "won";
    const ask = await call<SiblingsAsk>(listBidSiblings, { id: FAR });
    expect(ask.siblings.map((s) => [s.id, s.reasons])).toEqual([[copy["id"], ["copy"]]]);
  });
  it("knows the database's two ways of saying the column is not there, and no other error", () => {
    expect(COPIED_FROM_COLUMN).toBe("copied_from");
    expect(
      copiedFromMissing({ code: "42703", message: "column bids.copied_from does not exist" }),
    ).toBe(true);
    expect(
      copiedFromMissing({
        code: "PGRST204",
        message: "Could not find the 'copied_from' column of 'bids' in the schema cache",
      }),
    ).toBe(true);
    expect(copiedFromMissing({ code: "42703", message: "column bids.other does not exist" })).toBe(
      false,
    );
    expect(copiedFromMissing({ code: "42501", message: "permission denied for table bids" })).toBe(
      false,
    );
    expect(copiedFromMissing(null)).toBe(false);
  });
  it("before the column is there a copy is still made, without it", async () => {
    const old = withoutTheColumn(env.db);
    const copy = await call<Row>(duplicateBid, { id: SRC, dueDate: "2026-12-20" }, old.db);
    expect(old.refused).toEqual(["insert"]);
    const row = bidOf(copy["id"] as string);
    expect(row["name"]).toBe("Dock reroof adhered (copy)");
    expect(row["due_date"]).toBe("2026-12-20");
    expect(row).not.toHaveProperty("copied_from");
  });
  it("before the column is there the others are still found, by name and the rest", async () => {
    for (const b of env.tables["bids"]!) delete b["copied_from"];
    const old = withoutTheColumn(env.db);
    const ask = await call<SiblingsAsk>(listBidSiblings, { id: WON }, old.db);
    // The one read that names the column is refused once, and goes again without it.
    expect(old.refused).toEqual(["select"]);
    // "Dock reroof adhered" is the won "(copy)"'s name without its ending. The third bid has
    // another name and nothing else in common, so it is not found until the column is there.
    expect(ask.siblings.map((s) => [s.id, s.reasons])).toEqual([[SRC, ["copy"]]]);
    const out = await call<SiblingsMarked>(markBidSiblingsUnused, { id: WON, ids: [SRC] }, old.db);
    expect(out.marked.map((m) => m.id)).toEqual([SRC]);
    expect(oppOf()["bid_id"]).toBe(WON);
  });
  it("any other error from the database is said, not taken for a missing column", async () => {
    const real = env.db as unknown as { from: (t: string) => Row; rpc: unknown };
    const broken = {
      rpc: real.rpc,
      from: (table: string) => {
        const b = real.from(table);
        if (table !== "bids") return b;
        const fail: Row = {};
        for (const k of ["eq", "limit"]) fail[k] = () => fail;
        fail["then"] = (res: (v: unknown) => unknown) =>
          Promise.resolve({
            data: null,
            error: { code: "57014", message: "the database is busy" },
          }).then(res);
        b["select"] = () => fail;
        return b;
      },
    };
    await expect(call(listBidSiblings, { id: WON }, broken)).rejects.toThrow(
      "the database is busy",
    );
  });
});

// ══ 5. the screens ══════════════════════════════════════════════════════════════════════════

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

describe("every screen where a bid can become Won asks afterwards", () => {
  const SCREENS = [
    "src/components/my-work-actions.tsx",
    "src/components/trade/trade-bid-screen.tsx",
    "src/components/trade/trade-bids-list.tsx",
    "src/routes/bids.tsx",
    "src/routes/estimate.tsx",
  ];
  it("these five are every file that saves a bid's status, and a new one fails here", () => {
    const callers = sources()
      .filter((f) => /useServerFn\((setBidStatus|setBidStatusFn|saveBid)\)/.test(read(rel(f))))
      .map(rel)
      .sort();
    expect(callers).toEqual(SCREENS);
  });
  it("each draws the one popup and offers it once its bid is saved as Won", () => {
    for (const file of SCREENS) {
      const src = read(file);
      expect(src, file).toContain(
        'import { useMarkOthersUnused } from "@/components/bid-siblings-offer";',
      );
      expect(src, file).toMatch(/const others = useMarkOthersUnused\(/);
      expect(src, file).toContain("{others.dialog}");
      expect(src.match(/\{others\.dialog\}/g), file).toHaveLength(1);
      expect(src, file).toMatch(/"won"[^\n]*\) others\.offer\(/);
    }
  });
  it("the lists and Work Overview: after the status came back Won", () => {
    for (const file of [
      "src/routes/bids.tsx",
      "src/components/trade/trade-bids-list.tsx",
      "src/components/my-work-actions.tsx",
    ])
      expect(flat(read(file)), file).toContain(
        'if (asBidStatus(b.status) === "won") others.offer(b.id);',
      );
    expect(flat(read("src/components/trade/trade-bid-screen.tsx"))).toContain(
      'if (v.status === "won") others.offer(row.id);',
    );
  });
  it("the estimator: both Status selects, and a Save that makes the bid Won", () => {
    const est = read("src/routes/estimate.tsx");
    // Both selects go through the one handler, which saves the status on its own.
    expect(est.match(/onValueChange=\{changeStatus\}/g)).toHaveLength(2);
    const e = flat(est);
    expect(e).toContain("void autoSaveStatus(st, null, wonOn);");
    // Typing the won day over runs the same save: only a change TO Won offers.
    expect(e).toContain('const wasWon = lastSavedHeader.current?.status === "won";');
    expect(e).toContain('if (status === "won" && !wasWon) others.offer(bidId);');
    // A new bid saved as Won, or a status whose own save failed.
    expect(e).toContain(
      'const wasWonBeforeSave = !!bidId && lastSavedHeader.current?.status === "won";',
    );
    expect(e).toContain(
      'if (row && asBidStatus(row.status) === "won" && !wasWonBeforeSave) others.offer(row.id);',
    );
    // The opportunity that followed shows on the "From opportunity" line at once.
    expect(e).toContain("if (done.followed) setLinkedOppId(done.followed.id);");
  });
  it("there is one popup, and no screen has one of its own", () => {
    const withIt = sources()
      .filter((f) => read(rel(f)).includes('data-dialog="bid-siblings"'))
      .map(rel);
    expect(withIt).toEqual(["src/components/bid-siblings-dialog.tsx"]);
    const title = sources()
      .filter((f) => read(rel(f)).includes("Mark the other bids of this project Unused?"))
      .map(rel);
    expect(title).toEqual(["src/lib/bid-siblings.ts"]);
  });
});

describe("the popup", () => {
  const dlg = read("src/components/bid-siblings-dialog.tsx");
  const d = flat(dlg);
  // The hook that opens it for a screen and calls the server.
  const o = flat(read("src/components/bid-siblings-offer.tsx"));
  it("lists each bid with a tick, its name, its status, its total and why", () => {
    for (const hook of [
      "data-sibling={s.id}",
      "data-sibling-tick",
      "data-sibling-name",
      "data-sibling-status",
      "data-sibling-total",
      "data-sibling-why",
    ])
      expect(dlg).toContain(hook);
    expect(d).toContain("{STATUS_LABELS[st]}");
    expect(d).toContain("{siblingTotal(s.grand_total)}");
    expect(d).toContain("{siblingWhy(s.reasons)}");
  });
  it("every tick is on to start", () => {
    expect(o).toContain("setTicked(new Set(found.siblings.map((s) => s.id)));");
  });
  it("nothing is shown when there are none", () => {
    expect(o).toContain("if (!found.siblings.length) return;");
    expect(d).toContain("open={!!ask}");
  });
  it("the button counts the ticks and is off at none; the other one only closes", () => {
    expect(d).toContain("{unusedOfferButton(n)}");
    expect(d).toContain("disabled={busy || n === 0}");
    expect(d).toContain("{UNUSED_OFFER_LEAVE}");
    expect(o).toContain("onLeave={() => setAsk(null)}");
    // The server is called from the button, and from nowhere else.
    expect(o.match(/markFn\(/g)).toHaveLength(1);
    expect(o).toContain("onMark={() => void mark()}");
    expect(d).toContain("onClick={onMark}");
    expect(d).toContain("onClick={onLeave}");
  });
  it("says the opportunity line only when one will follow", () => {
    expect(d).toContain("const follows = shown ? followForTicks(shown, ticked) : null;");
    expect(d).toContain('{follows && ( <p className="text-sm" data-line="opportunity-follows">');
  });
  it("says what was marked and what was refused, and a failure to look is said too", () => {
    expect(o).toContain("for (const line of said.ok) toast.success(line);");
    expect(o).toContain("for (const line of said.errors) toast.error(line, { duration: 15_000 });");
    expect(o).toContain(
      ".catch((e: unknown) => toast.error(`${SIBLINGS_NOT_READ} ${errText(e)}`));",
    );
    expect(o).toContain("toast.error(errText(e), { duration: 15_000 });");
  });
  it("fits a phone: full width below the sm size, long names wrap, the list scrolls", () => {
    expect(dlg).toContain('<DialogContent className="sm:max-w-md" data-dialog="bid-siblings">');
    // The dialog's own width is the screen's until the sm size.
    expect(read("src/components/ui/dialog.tsx")).toContain("w-full max-w-lg");
    expect(dlg).toContain("break-words");
    expect(dlg).toContain("min-w-0 flex-1");
    expect(dlg).toContain("flex-wrap");
    expect(dlg).toContain("max-h-[50vh] min-w-0 divide-y overflow-y-auto");
  });
});

describe("the server's own file", () => {
  const fn = flat(read("src/lib/bid-siblings.functions.ts"));
  it("writes a status only through the one function a hand change uses", () => {
    expect(fn).toContain('await setBidStatusWith(context, { id: bid.id, status: "unused" });');
    expect(fn).not.toContain(".update(");
    expect(fn).not.toContain(".insert(");
    expect(fn).not.toContain(".delete(");
    const bids = flat(read("src/lib/bids.functions.ts"));
    expect(bids).toContain(".handler(({ data, context }) => setBidStatusWith(context, data));");
  });
  it("ties through the code linkBid ties with, then runs the existing sync", () => {
    const tie = fn.indexOf("await tieOpportunityToBid(context, {");
    const sync = fn.indexOf("await syncOpportunityFromBid(context, won.id);");
    const mark = fn.indexOf("await setBidStatusWith(");
    expect(tie).toBeGreaterThan(-1);
    expect(sync).toBeGreaterThan(tie);
    expect(mark).toBeGreaterThan(sync);
    // Dec 2, 2026, later: found by its start. linkBid also hands it the deleted bid a new one
    // takes the place of (opportunity-bid-gone.ts), so its arguments are not one word.
    expect(flat(read("src/lib/opportunities.functions.ts"))).toContain(
      "const linked = await tieOpportunityToBid( context,",
    );
  });
  it("reads everything again itself before it marks", () => {
    const mark = fn.slice(fn.indexOf("export const markBidSiblingsUnused"));
    expect(mark).toContain("const project = await readProject(context, data.id);");
    expect(mark).toContain("const why = siblingRefusal(won, bid, roots);");
  });
  it("sends no notice of its own", () => {
    const raw = read("src/lib/bid-siblings.functions.ts");
    expect(raw).not.toMatch(/\bnotify\(|tellStep\(|from "@\/lib\/work-steps/);
  });
  it("the generated database types are not edited: the column rides on a loose cast", () => {
    expect(read("src/integrations/supabase/types.ts")).not.toContain("copied_from");
    expect(fn).toContain("as unknown as Promise<Read>");
    expect(flat(read("src/lib/bids.functions.ts"))).toContain(
      "{ ...row, [COPIED_FROM_COLUMN]: source.id } as typeof row",
    );
  });
});

// ══ 6. the database files ═══════════════════════════════════════════════════════════════════

describe("20261202100000: the column a copy remembers its source in", () => {
  const sql = flat(read("supabase/migrations/20261202100000_bids_copied_from.sql"));
  const code = flat(
    read("supabase/migrations/20261202100000_bids_copied_from.sql")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n"),
  );
  it("adds one empty column, and can be run twice", () => {
    expect(code).toContain("alter table public.bids add column if not exists copied_from uuid;");
    expect(code).not.toMatch(/not null|default /i);
  });
  it("changes nothing the published site reads, and removes nothing", () => {
    expect(code).not.toMatch(/\bdrop\b|\bdelete\b|\bupdate\b|\btruncate\b|create or replace/i);
    expect(code).not.toMatch(/\breferences\b|foreign key/i);
    expect(code).toContain("notify pgrst, 'reload schema';");
  });
  it("says it can go live before or after the site", () => {
    expect(sql).toContain("so either can go first");
  });
});

describe("20261202110000: an opportunity follows the bid it names", () => {
  const DIR = resolve(ROOT, "supabase/migrations");
  const NEW = "20261202110000_opportunity_follows_its_bid.sql";
  const BEFORE = "20261130700000_care_request_bid_and_paid_guard.sql";
  function body(file: string): string {
    const sql = readFileSync(resolve(DIR, file), "utf8");
    const head = sql.indexOf("function public.sync_opportunity_from_bid(p_bid uuid)");
    const from = sql.indexOf("declare", head);
    const end = /\nend \$(function)?\$;/.exec(sql.slice(from));
    return flat(
      sql
        .slice(from, from + end!.index)
        .split("\n")
        .filter((l) => !l.trim().startsWith("--"))
        .join("\n"),
    );
  }
  const STEP =
    "if v_opp.bid_id is distinct from p_bid and exists ( select 1 from public.bids b where b.id = v_opp.bid_id and b.deleted_at is null) then return jsonb_build_object('action', 'unchanged', 'reason', 'other bid', 'opportunity_id', v_opp.id, 'status', v_opp.status); end if;";
  const now = body(NEW);
  it("adds one step and changes no other word of the function", () => {
    expect(now).toContain(STEP);
    expect(now.replace(` ${STEP}`, "")).toBe(body(BEFORE));
  });
  it("asks straight after the opportunity is found, before anything is worked out or written", () => {
    const at = now.indexOf(STEP);
    expect(at).toBeGreaterThan(now.indexOf("'reason', 'no opportunity'"));
    expect(at).toBeLessThan(
      now.indexOf("v_to := public.opportunity_status_from_bid(v_bid.status, v_opp.status);"),
    );
    expect(at).toBeLessThan(now.indexOf("update public.crm_opportunities"));
  });
  it("is the last file that writes the function, runs twice, and changes no grant", () => {
    const writers = readdirSync(DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .filter((f) =>
        readFileSync(resolve(DIR, f), "utf8").includes(
          "function public.sync_opportunity_from_bid(",
        ),
      );
    expect(writers[writers.length - 1]).toBe(NEW);
    const sql = flat(readFileSync(resolve(DIR, NEW), "utf8"));
    expect(sql).toContain(
      "create or replace function public.sync_opportunity_from_bid(p_bid uuid)",
    );
    const code = sql.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code).not.toMatch(/drop function|\bgrant\b|\brevoke\b/i);
    expect(code).not.toMatch(/alter table|create table/i);
  });
  it("tells whoever runs it to compare with the live function first", () => {
    expect(flat(readFileSync(resolve(DIR, NEW), "utf8"))).toContain(
      "pg_get_functiondef('public.sync_opportunity_from_bid(uuid)'::regprocedure)",
    );
  });
});
