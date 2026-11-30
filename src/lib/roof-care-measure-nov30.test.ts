/**
 * Roof Care › Measure on the aerial (owner, Nov 30, 2026: "we should probably have a button
 * beside the manager confirm button that pulls up the aerial imagery of the building with the
 * drawing tools so they can get the Sq footage", then "go on the aerial pictures measure button
 * please").
 *
 * Until this a manager who had to confirm or correct a plan's roof size had nothing on that
 * screen to measure with. Every test here fails on the code before: there was no such button,
 * no such window, no such rules and no such server function.
 *
 *  rules    roof-care-measure.ts
 *  server   roof-care-measure.functions.ts (read only)
 *  screen   components/roof-care/plan-card.tsx (PlanSizeLine, CorrectSizeDialog),
 *           components/roof-care/measure-roof.tsx (also measure-roof-nov30.test.tsx),
 *           components/service/aerial-markup.tsx (Stage, now exported)
 *
 * Sizes, names and addresses are made up. No price is in this file.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const lookups: { line: string; opts: unknown }[] = [];
const finder: { answer: unknown } = { answer: null };
vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/service-aerial.functions", async (original) => ({
  ...(await original<typeof import("@/lib/service-aerial.functions")>()),
  aerialForAddress: async (_sb: unknown, line: string, opts: unknown) => {
    lookups.push({ line, opts });
    return finder.answer;
  },
}));

import { areaLabel } from "@/lib/aerial-area";
import { areaMarkSqFt, areaRows, type Annotation } from "@/lib/aerial-markup";
import {
  MEASURE_LABEL,
  MEASURE_SAME,
  NO_PICTURE_LINES,
  measureLead,
  measurePicture,
  measuredBesideConfirm,
  measuredIntoBox,
  measuredNote,
  measuredSqft,
  outsidePictures,
  pictureNote,
  measuredUseLabel,
  type MeasureAerial,
} from "@/lib/roof-care-measure";
import { measureAddressLine, roofCareMeasureAerial } from "@/lib/roof-care-measure.functions";
import { SIZE_CONFIRM_LABEL, SIZE_CORRECT_MANAGERS, SIZE_CORRECT_SAME } from "@/lib/roof-care-plan";
import { SITE_NOT_YOURS } from "@/lib/roof-care-plan.functions";
import { fakeSupabase } from "@/test/fake-supabase";

const read = (p: string) => readFileSync(p, "utf8");

/** A square outline about 100 ft on a side, near London, Kentucky. */
const OUTLINE = {
  type: "Polygon" as const,
  coordinates: [
    [
      [-84.0836, 37.129],
      [-84.08326, 37.129],
      [-84.08326, 37.12927],
      [-84.0836, 37.12927],
      [-84.0836, 37.129],
    ],
  ],
};
const FOUND = {
  id: null,
  footprint: OUTLINE,
  address: "120 Mill St, London",
  state: "KY" as const,
  how: "address" as const,
  lat: 37.129135,
  lng: -84.08343,
  areaSqFt: 24_310,
};

describe("the words of the window", () => {
  it("the button is named as the owner asked", () => {
    expect(MEASURE_LABEL).toBe("Measure on the aerial");
  });
  it("the top line says what the plan has and what the map shows", () => {
    expect(measureLead(25_000, 24_310)).toBe(
      "The plan has 25,000 sq ft. The map shows about 24,300 sq ft.",
    );
  });
  it("with no size from the map it says so, and never a size of 0", () => {
    const none = "The plan has 25,000 sq ft. The map has no size for this roof.";
    expect(measureLead(25_000, null)).toBe(none);
    expect(measureLead(25_000, undefined)).toBe(none);
    expect(measureLead(25_000, 0)).toBe(none);
    expect(measureLead(25_000, Number.NaN)).toBe(none);
  });
  it("each reason for no picture is one plain sentence", () => {
    for (const line of Object.values(NO_PICTURE_LINES)) {
      expect(line.endsWith(".")).toBe(true);
      expect(line.slice(0, -1)).not.toContain(". ");
      expect(line).not.toMatch(/error|null|undefined|lookup|geocod/i);
    }
    expect(NO_PICTURE_LINES.outside).toContain("Kentucky and Tennessee");
    expect(NO_PICTURE_LINES.not_placed).toContain("could not find this property");
  });
});

describe("Use N sq ft", () => {
  it("N is the total to the whole square foot, with thousands separators", () => {
    expect(measuredUseLabel(4680)).toBe("Use 4,680 sq ft");
    expect(measuredUseLabel(24_310.4)).toBe("Use 24,310 sq ft");
    expect(measuredSqft(24_310.4)).toBe(24_310);
    expect(measuredSqft(24_310.5)).toBe(24_311);
  });
  it("nothing drawn is no size: the button names none and has nothing to hand over", () => {
    for (const nothing of [0, -3, 0.2, Number.NaN, null, undefined]) {
      expect(measuredSqft(nothing)).toBeNull();
      expect(measuredUseLabel(nothing)).toBe("Use this size");
    }
  });
  it("the number on the button is the Area tool's own total, not a second measurement", () => {
    const area = (id: string, dx: number): Annotation => ({
      kind: "area",
      id,
      color: "red",
      points: OUTLINE.coordinates[0]!.slice(0, 4).map(([lng, lat]) => [lng! + dx, lat!]) as [
        number,
        number,
      ][],
    });
    const marks = [area("a", 0), area("b", 0.001)];
    const rows = areaRows(marks);
    const each = marks.map((m) => areaMarkSqFt(m as Extract<Annotation, { kind: "area" }>));
    expect(rows.total).toBe(each[0]! + each[1]!);
    expect(rows.total).toBeGreaterThan(15_000);
    expect(measuredUseLabel(rows.total)).toBe(`Use ${areaLabel(rows.total)}`);
    expect(measuredSqft(rows.total)).toBe(rows.total);
    // The rules and the window hold no area arithmetic of their own.
    for (const f of ["src/lib/roof-care-measure.ts", "src/components/roof-care/measure-roof.tsx"]) {
      const src = read(f);
      for (const maths of ["polygonArea(", "metresPerPixel(", "lngLatAreaSqFt(", "Math.cos("])
        expect(src, `${f} ${maths}`).not.toContain(maths);
    }
    expect(read("src/components/roof-care/measure-roof.tsx")).toContain(
      "const areas = areaRows(history.annotations, view.zoom);",
    );
  });
  it("inside Correct the roof size: N into the size box, and the note when the box is empty", () => {
    expect(measuredNote(4680)).toBe("Measured on the aerial picture: 4,680 sq ft.");
    expect(measuredIntoBox(4680, "")).toEqual({
      text: "4680",
      note: "Measured on the aerial picture: 4,680 sq ft.",
    });
    expect(measuredIntoBox(4680, "   ").note).toBe("Measured on the aerial picture: 4,680 sq ft.");
  });
  it("a note a person typed is left as it is", () => {
    expect(measuredIntoBox(4680, "Walked it with a wheel on Tuesday")).toEqual({
      text: "4680",
      note: "Walked it with a wheel on Tuesday",
    });
  });
  it("measured a second time: the window's own earlier note follows the new size", () => {
    const first = measuredIntoBox(4680, "");
    expect(measuredIntoBox(5120, first.note)).toEqual({
      text: "5120",
      note: "Measured on the aerial picture: 5,120 sq ft.",
    });
  });
  it("beside Confirm: the correction opens with N", () => {
    expect(measuredBesideConfirm(24_310, 25_000)).toEqual({ kind: "correct", sqft: 24_310 });
    expect(measuredBesideConfirm(24_310.4, 25_000)).toEqual({ kind: "correct", sqft: 24_310 });
  });
  it("beside Confirm: the size the plan already has opens nothing and says to confirm it", () => {
    expect(MEASURE_SAME).toBe(
      "That is the size the plan already has. Press Confirm the roof size.",
    );
    expect(MEASURE_SAME).toContain(SIZE_CONFIRM_LABEL);
    expect(measuredBesideConfirm(25_000, 25_000)).toEqual({ kind: "same", say: MEASURE_SAME });
    // It rounds to the plan's size: still the same size.
    expect(measuredBesideConfirm(25_000.4, 25_000).kind).toBe("same");
    expect(measuredBesideConfirm(24_999.6, 25_000).kind).toBe("same");
    expect(measuredBesideConfirm(25_001, 25_000).kind).toBe("correct");
    // The correction's own words for the same size stay as they were.
    expect(SIZE_CORRECT_SAME).toContain("To say it is right, press Confirm the roof size.");
  });
});

describe("which picture a property gets", () => {
  const base = { point: null, note: null, addressState: "KY" as const, keptSqft: null };
  it("a building with an outline: framed on it, with the outline's size as the map's", () => {
    expect(measurePicture({ ...base, state: "KY", found: FOUND })).toEqual({
      none: null,
      at: { lat: FOUND.lat, lng: FOUND.lng },
      footprint: OUTLINE,
      buildingState: "KY",
      addressState: "KY",
      map_sqft: 24_300,
      sure: true,
    } satisfies MeasureAerial);
  });
  it("a building found by the property's name is said as not sure", () => {
    const p = measurePicture({
      ...base,
      state: "KY",
      found: FOUND,
      note: "Found by name: Mill Plaza, 120 Mill St. Check it is the right building.",
    });
    expect(p.sure).toBe(false);
    expect(pictureNote(p)).toContain("Check it is the right building");
  });
  it("a point with no outline: centred there, and the size kept on the property is the map's", () => {
    const p = measurePicture({
      ...base,
      state: "Kentucky",
      found: { ...FOUND, footprint: null, areaSqFt: null },
      keptSqft: 18_240,
    });
    expect(p.none).toBeNull();
    expect(p.at).toEqual({ lat: FOUND.lat, lng: FOUND.lng });
    expect(p.footprint).toBeNull();
    expect(p.map_sqft).toBe(18_200);
    expect(pictureNote(p)).toContain("no outline");
  });
  it("an outline too small to be the roof is no size from the map", () => {
    const p = measurePicture({ ...base, state: "KY", found: { ...FOUND, areaSqFt: 140 } });
    expect(p.none).toBeNull();
    expect(p.map_sqft).toBeNull();
  });
  it("nothing found, but the property's record holds a point in Kentucky or Tennessee", () => {
    const p = measurePicture({
      ...base,
      state: "TN",
      found: null,
      addressState: null,
      point: { lat: 36.16, lng: -86.78 },
    });
    expect(p).toMatchObject({
      none: null,
      at: { lat: 36.16, lng: -86.78 },
      footprint: null,
      addressState: "TN",
    });
  });
  it("another state has no picture, whatever was found", () => {
    expect(outsidePictures("OH")).toBe(true);
    expect(outsidePictures("ky")).toBe(false);
    expect(outsidePictures("Tennessee")).toBe(false);
    expect(outsidePictures(null)).toBe(false);
    const p = measurePicture({
      ...base,
      state: "OH",
      found: FOUND,
      point: { lat: 39.1, lng: -84.5 },
    });
    expect(p.none).toBe("outside");
    expect(p.at).toBeNull();
    expect(p.footprint).toBeNull();
  });
  it("a property that cannot be placed has no picture", () => {
    expect(measurePicture({ ...base, state: "KY", found: null }).none).toBe("not_placed");
    // A point with no state said could be anywhere: it is not drawn.
    expect(
      measurePicture({ ...base, state: null, found: null, point: { lat: 37.1, lng: -84.1 } }).none,
    ).toBe("not_placed");
    expect(
      measurePicture({ ...base, state: "KY", found: null, point: { lat: null, lng: -84.1 } }).none,
    ).toBe("not_placed");
  });
  it("a picture framed on the outline found at the address needs no warning", () => {
    expect(pictureNote(measurePicture({ ...base, state: "KY", found: FOUND }))).toBeNull();
  });
});

// ── The server's read ───────────────────────────────────────────────────────────────────────

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MANAGER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab";
const OFFICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaac";
const TECH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaad";
const SITE = "11111111-1111-4111-8111-111111111111";
const FAR = "22222222-2222-4222-8222-222222222222";
const BARE = "44444444-4444-4444-8444-444444444444";
const GONE = "55555555-5555-4555-8555-555555555555";

const world = () =>
  fakeSupabase({
    profiles: [
      { id: ADMIN, role: "admin", access: [], technician: false, full_name: "Ann Admin" },
      { id: MANAGER, role: "manager", access: [], technician: false, full_name: "Max Manager" },
      {
        id: OFFICE,
        role: "user",
        access: ["estimate", "customers", "service", "invoices"],
        technician: false,
        full_name: "Olive Office",
      },
      { id: TECH, role: "user", access: ["service"], technician: true, full_name: "Tom Tech" },
    ],
    crm_sites: [
      {
        id: SITE,
        name: "Main plant",
        address1: "120 Mill St",
        address2: "Dock 4",
        city: "London",
        state: "KY",
        zip: "40741",
        lat: 37.1291,
        lng: -84.0834,
        map_roof_sqft: 18_240,
        deleted_at: null,
      },
      {
        id: FAR,
        name: "Ohio store",
        address1: "9 River Rd",
        city: "Cincinnati",
        state: "OH",
        zip: "45202",
        lat: 39.1,
        lng: -84.5,
        map_roof_sqft: null,
        deleted_at: null,
      },
      {
        id: BARE,
        name: "No street",
        address1: null,
        city: "Corbin",
        state: "KY",
        zip: null,
        lat: null,
        lng: null,
        map_roof_sqft: null,
        deleted_at: null,
      },
      {
        id: GONE,
        name: "Deleted",
        address1: "1 Old Rd",
        city: "London",
        state: "KY",
        zip: null,
        lat: null,
        lng: null,
        map_roof_sqft: null,
        deleted_at: "2026-11-01T00:00:00Z",
      },
    ],
  });
type Env = ReturnType<typeof world>;
const ask = (env: Env, site_id: string, userId = ADMIN) =>
  (
    roofCareMeasureAerial as unknown as (a: {
      data: unknown;
      context: unknown;
    }) => Promise<MeasureAerial>
  )({ data: { site_id }, context: { supabase: env.db, userId } });

beforeEach(() => {
  lookups.length = 0;
  finder.answer = { address: "", addressState: "KY", found: FOUND, note: null, near: null };
});

describe("the server tells the window which picture to draw, and writes nothing", () => {
  it("asks the address finder the sign-up's own line, and answers the building", async () => {
    const env = world();
    const a = await ask(env, SITE);
    expect(lookups).toEqual([
      {
        line: "120 Mill St, London, KY 40741",
        opts: { stateHint: "KY", propertyName: "Main plant" },
      },
    ]);
    expect(a).toEqual({
      none: null,
      at: { lat: FOUND.lat, lng: FOUND.lng },
      footprint: OUTLINE,
      buildingState: "KY",
      addressState: "KY",
      map_sqft: 24_300,
      sure: true,
    });
    expect(env.writes).toEqual([]);
    expect(env.rpcCalls).toEqual([]);
  });
  it("the line is the one the sign-up's map size asks, so both find the same building", () => {
    expect(
      measureAddressLine({ address1: " 120 Mill St ", city: "London", state: "KY", zip: "40741" }),
    ).toBe("120 Mill St, London, KY 40741");
    expect(
      measureAddressLine({ address1: "120 Mill St", city: null, state: null, zip: null }),
    ).toBe("120 Mill St");
    expect(measureAddressLine({ address1: "  ", city: "London", state: "KY", zip: null })).toBe("");
    const signUp = read("src/lib/roof-care-plan.functions.ts");
    expect(signUp).toContain("find(sb, line, { stateHint: site.state, propertyName: site.name })");
  });
  it("a manager may ask; the office and a technician may not, and no lookup is made", async () => {
    const env = world();
    await expect(ask(env, SITE, MANAGER)).resolves.toMatchObject({ none: null });
    lookups.length = 0;
    await expect(ask(env, SITE, OFFICE)).rejects.toThrow(SIZE_CORRECT_MANAGERS);
    await expect(ask(env, SITE, TECH)).rejects.toThrow(SIZE_CORRECT_MANAGERS);
    await expect(ask(env, SITE, "99999999-9999-4999-8999-999999999999")).rejects.toThrow(
      "Sign in first",
    );
    expect(lookups).toEqual([]);
    expect(env.writes).toEqual([]);
  });
  it("a property in another state is answered at once, with no lookup", async () => {
    const env = world();
    await expect(ask(env, FAR)).resolves.toMatchObject({ none: "outside", at: null });
    expect(lookups).toEqual([]);
  });
  it("nothing found: the point on the property's record, else it is not placed", async () => {
    const env = world();
    finder.answer = { address: "", addressState: "KY", found: null, note: "No match", near: null };
    await expect(ask(env, SITE)).resolves.toEqual({
      none: null,
      at: { lat: 37.1291, lng: -84.0834 },
      footprint: null,
      buildingState: null,
      addressState: "KY",
      map_sqft: 18_200,
      sure: true,
    });
    // No street and no point: nothing to ask the map, and nothing to draw.
    lookups.length = 0;
    await expect(ask(env, BARE)).resolves.toMatchObject({ none: "not_placed" });
    expect(lookups).toEqual([]);
    expect(env.writes).toEqual([]);
  });
  it("a property that is gone or not the caller's is refused in the sign-up's words", async () => {
    const env = world();
    await expect(ask(env, GONE)).rejects.toThrow(SITE_NOT_YOURS);
    await expect(ask(env, "66666666-6666-4666-8666-666666666666")).rejects.toThrow(SITE_NOT_YOURS);
    // Anything that is not a property's id is turned away before the database is asked.
    expect(() => ask(env, "not-an-id")).toThrow();
  });
  it("the file holds one server function with the size gate, and no write of any kind", () => {
    const src = read("src/lib/roof-care-measure.functions.ts");
    expect(src.match(/createServerFn\(/g)).toHaveLength(1);
    expect(src).toContain('createServerFn({ method: "GET" })');
    expect(src).toContain(".middleware([requireSupabaseAuth])");
    expect(src).toContain("if (!managesTickets(p)) throw new Error(SIZE_CORRECT_MANAGERS);");
    // The gate of roofCareSizeOffer, word for word.
    expect(read("src/lib/roof-care-plan.functions.ts")).toContain(
      "if (!managesTickets(p)) throw new Error(SIZE_CORRECT_MANAGERS);",
    );
    for (const write of [".insert(", ".update(", ".upsert(", ".delete(", ".rpc(", ".upload("])
      expect(src, write).not.toContain(write);
    expect(src).not.toMatch(/serverClient|service_role|hasServiceRole/);
  });
});

// ── The plan card ───────────────────────────────────────────────────────────────────────────

describe("the button beside Confirm the roof size", () => {
  const card = read("src/components/roof-care/plan-card.tsx");
  const line = card.slice(
    card.indexOf("function PlanSizeLine("),
    card.indexOf("function SizeBalance("),
  );
  it("is shown to the people who see Confirm, right after it", () => {
    const confirmAt = line.indexOf('data-action="roof-care-size-confirm"');
    const measureAt = line.indexOf('data-action="roof-care-size-measure"');
    const correctAt = line.indexOf('data-action="roof-care-size-correct"');
    expect(confirmAt).toBeGreaterThan(0);
    expect(measureAt).toBeGreaterThan(confirmAt);
    expect(correctAt).toBeGreaterThan(measureAt);
    // The same gate, twice: once for Confirm, once for the new button.
    expect(line.match(/\{manager && unchecked && \(/g)).toHaveLength(2);
    const button = line.slice(line.lastIndexOf("{manager && unchecked && (", measureAt), measureAt);
    expect(button).toContain('className="h-7 text-xs"');
    expect(button).toContain("onClick={() => setMeasuring(true)}");
    expect(line.slice(measureAt, correctAt)).toContain("{MEASURE_LABEL}");
  });
  it("Use N sq ft opens the correction with N, or says the size is the plan's own", () => {
    const use = line.slice(line.indexOf("<MeasureRoofDialog"), line.indexOf("<CorrectSizeDialog"));
    expect(use).toContain("siteId={plan.site_id}");
    expect(use).toContain("planSqft={plan.roof_sqft}");
    expect(use).toContain("const next = measuredBesideConfirm(sqft, plan.roof_sqft);");
    expect(use).toMatch(
      /if \(next\.kind === "same"\) \{\s*toast\.info\(next\.say, \{ duration: 15_000 \}\);\s*return;\s*\}\s*setMeasured\(next\.sqft\);\s*setCorrecting\(true\);/,
    );
    // The measure window is closed either way, and nothing is saved from it.
    expect(use).toContain("setMeasuring(false);");
    expect(use).not.toMatch(/\.mutate\(|confirm\b/);
    expect(line).toContain("measured={measured}");
  });
  it("who confirms, and what Confirm does, are as they were", () => {
    expect(line).toContain("mutationFn: () => fn({ data: { plan_id: plan.id } }),");
    expect(line.match(/confirm\.mutate\(\)/g)).toHaveLength(1);
    expect(line).toContain(
      'const canCorrect = manager && (plan.status === "awaiting_payment" || plan.status === "active");',
    );
    // The plain "Correct the roof size" button still opens an empty box.
    expect(line).toContain("onClick={() => setCorrecting(true)}");
  });
});

describe("the button inside Correct the roof size", () => {
  const card = read("src/components/roof-care/plan-card.tsx");
  const box = card.slice(
    card.indexOf("function CorrectSizeDialog("),
    card.indexOf("// ── What the plan includes"),
  );
  it("sits beside the size box, after Show the new price, and is off when the size is held", () => {
    const row = box.slice(box.indexOf('id="correct-size"'), box.indexOf("{sizeBad &&"));
    const showAt = row.indexOf("{SIZE_CORRECT_SHOW}");
    const measureAt = row.indexOf('data-action="roof-care-size-measure"');
    expect(showAt).toBeGreaterThan(0);
    expect(measureAt).toBeGreaterThan(showAt);
    const button = row.slice(showAt, row.indexOf("{MEASURE_LABEL}"));
    expect(button).toContain("disabled={!!held}");
    expect(button).toContain('size="sm"');
    expect(button).toContain("onClick={() => setMeasuring(true)}");
  });
  it("Use N sq ft fills the size box and the empty note box, and saves nothing", () => {
    const use = box.slice(box.indexOf("<MeasureRoofDialog"));
    expect(use).toMatch(
      /onUse=\{\(sqft\) => \{\s*const box = measuredIntoBox\(sqft, note\);\s*setText\(box\.text\);\s*setNote\(box\.note\);\s*setMeasuring\(false\);\s*\}\}/,
    );
    expect(use).not.toMatch(/\.mutate\(|setOffer|onClose\(\)/);
    // Inside the correction's own window, so closing the one leaves the other.
    expect(box.indexOf("<MeasureRoofDialog")).toBeGreaterThan(box.indexOf("</DialogFooter>"));
    expect(box.indexOf("<MeasureRoofDialog")).toBeLessThan(box.indexOf("</DialogContent>"));
  });
  it("opened from beside Confirm it starts with the measured size and its note", () => {
    expect(box).toContain('useState(measured != null ? String(measured) : "")');
    expect(box).toContain('useState(measured != null ? measuredNote(measured) : "")');
    expect(box).toContain("measured = null,");
  });
  it("Show the new price and Save are as they were: the person still presses both", () => {
    expect(box).toContain(
      "mutationFn: () => offerFn({ data: { plan_id: plan.id, sqft: sqft! } }),",
    );
    expect(box).toMatch(
      /saveFn\(\{\s*data: \{\s*plan_id: plan\.id,\s*sqft: sqft!,\s*shown_price: shown!\.to_price,/,
    );
    expect(box).toContain("disabled={!!held || !shown || save.isPending}");
    expect(box.match(/save\.mutate\(\)/g)).toHaveLength(1);
    expect(box.match(/show\.mutate\(\)/g)).toHaveLength(1);
  });
  it("no other button was added to the plan card", () => {
    expect(card.match(/data-action="roof-care-size-measure"/g)).toHaveLength(2);
    expect(card.match(/<MeasureRoofDialog/g)).toHaveLength(2);
    expect(card.match(/\{MEASURE_LABEL\}/g)).toHaveLength(2);
  });
});

describe("the ticket's own picture is the one the window draws on", () => {
  const ticket = read("src/components/service/aerial-markup.tsx");
  it("Stage is exported from the ticket's Aerial, where its tests still find it", () => {
    expect(ticket).toContain("export function Stage({");
    expect(ticket.indexOf("function Stage(")).toBeGreaterThan(0);
    expect(ticket.indexOf("function AreaDraft(")).toBeGreaterThan(
      ticket.indexOf("function Stage("),
    );
    // The ticket still draws on it, as before.
    expect(ticket.match(/<Stage\b/g)).toHaveLength(1);
    expect(ticket).toContain('tool={canEdit ? tool : "move"}');
  });
});
