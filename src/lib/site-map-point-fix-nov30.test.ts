/**
 * A property whose address is changed lets go of its old map point and old map size (the audit
 * of Nov 30, 2026, fault 13).
 *
 * Before: saveSite emptied only the aerial cover photo when the address changed. The point on
 * the property's record (lat, lng) and the map's roof size (map_roof_sqft, with map_found_how
 * and map_checked_at) stayed those of the OLD address. Measure on the aerial then centred on the
 * old building and said "The map shows about N sq ft" with the old size, and the Roof Care
 * plan's drive was priced to the old point.
 *
 * Now a changed address empties all five in the same save, and each is looked up again the next
 * time it is needed. A change of name or of a note leaves them alone. Every "now" test fails on
 * the code before. Sizes, names and addresses are made up; no price is in this file.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const lookups: string[] = [];
const finder: { answer: unknown } = { answer: null };
const drives: { address: unknown; known: unknown }[] = [];
vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/service-aerial.functions", async (original) => ({
  ...(await original<typeof import("@/lib/service-aerial.functions")>()),
  aerialForAddress: async (_sb: unknown, line: string) => {
    lookups.push(line);
    return finder.answer;
  },
}));
vi.mock("@/lib/roof-care.functions", async (original) => ({
  ...(await original<typeof import("@/lib/roof-care.functions")>()),
  officeOrigin: async () => ({ line: "1 Office Rd, London, KY", state: "KY" }),
  driveTo: async (_sb: unknown, _from: unknown, address: unknown, _f: unknown, known: unknown) => {
    drives.push({ address, known });
    return null;
  },
}));

import { SITE_MAP_CLEARED, saveSite } from "@/lib/crm.functions";
import { measureLead, type MeasureAerial } from "@/lib/roof-care-measure";
import { roofCareMeasureAerial } from "@/lib/roof-care-measure.functions";
import { siteDrive, siteMapSize } from "@/lib/roof-care-plan.functions";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACC = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SITE = "11111111-1111-4111-8111-111111111111";

/** A property that was looked up at its first address: a point, a size, how and when. */
const site = (over: Row = {}): Row => ({
  id: SITE,
  account_id: ACC,
  name: "Main plant",
  address1: "120 Mill St",
  address2: null,
  city: "London",
  state: "KY",
  zip: "40741",
  technician_instructions: null,
  notes: null,
  county_code_id: null,
  cover_photo_path: null,
  cover_photo_source: "photo",
  aerial_tried_at: null,
  aerial_note: null,
  lat: 37.1291,
  lng: -84.0834,
  map_roof_sqft: 18_240,
  map_found_how: "address",
  map_checked_at: "2026-11-19T15:00:00Z",
  deleted_at: null,
  ...over,
});
const world = (s: Row = site()) =>
  fakeSupabase({
    profiles: [{ id: ADMIN, role: "admin", access: [], technician: false, full_name: "Ann Admin" }],
    crm_accounts: [{ id: ACC, deleted_at: null }],
    crm_sites: [s],
  });
type Env = ReturnType<typeof world>;
const call = <T>(fn: unknown, data: Row, env: Env) =>
  (fn as (a: { data: Row; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId: ADMIN },
  });
const SAME = {
  id: SITE,
  account_id: ACC,
  name: "Main plant",
  address1: "120 Mill St",
  city: "London",
  state: "KY",
  zip: "40741",
};
const kept = (env: Env) => env.tables["crm_sites"]![0]!;

beforeEach(() => {
  lookups.length = 0;
  drives.length = 0;
  finder.answer = { address: "", addressState: "KY", found: null, note: "No match", near: null };
});

describe("saving a property", () => {
  it("a new street empties the point and the map's size, in the same save", async () => {
    const env = world();
    const row = await call<Row>(saveSite, { ...SAME, address1: "45 Other Rd" }, env);
    expect(row).toMatchObject({
      address1: "45 Other Rd",
      lat: null,
      lng: null,
      map_roof_sqft: null,
      map_found_how: null,
      map_checked_at: null,
    });
    // One write to the property, carrying the address and the five emptied columns together.
    const writes = env.writes.filter((w) => w.table === "crm_sites");
    expect(writes).toHaveLength(1);
    expect(writes[0]!.payload).toMatchObject({ address1: "45 Other Rd", ...SITE_MAP_CLEARED });
  });

  it("any part of the address counts: the town, the state, the zip code, the second line", async () => {
    for (const change of [
      { city: "Corbin" },
      { state: "TN" },
      { zip: "40701" },
      { address2: "Dock 4" },
    ]) {
      const env = world();
      await call<Row>(saveSite, { ...SAME, ...change }, env);
      expect(kept(env), JSON.stringify(change)).toMatchObject(SITE_MAP_CLEARED);
    }
  });

  it("the same address keeps them: a new name, a note, capitals or a blank at the end", async () => {
    for (const change of [
      { name: "North plant" },
      { notes: "Gate code at the office" },
      { technician_instructions: "Ladder at the east wall" },
      { address1: "120 mill st " },
      {},
    ]) {
      const env = world();
      await call<Row>(saveSite, { ...SAME, ...change }, env);
      expect(kept(env), JSON.stringify(change)).toMatchObject({
        lat: 37.1291,
        lng: -84.0834,
        map_roof_sqft: 18_240,
        map_found_how: "address",
        map_checked_at: "2026-11-19T15:00:00Z",
      });
      // And nothing about the map is written at all.
      const payload = env.writes.find((w) => w.table === "crm_sites")!.payload as Row;
      for (const col of Object.keys(SITE_MAP_CLEARED)) expect(payload, col).not.toHaveProperty(col);
    }
  });

  it("a property with an aerial cover still drops the cover, and now the point with it", async () => {
    const env = world(
      site({ cover_photo_source: "aerial", cover_photo_path: `sites/${SITE}/aerial-u-1.jpg` }),
    );
    await call<Row>(saveSite, { ...SAME, address1: "45 Other Rd" }, env);
    expect(kept(env)).toMatchObject({
      cover_photo_path: null,
      aerial_tried_at: null,
      aerial_note: null,
      ...SITE_MAP_CLEARED,
    });
  });

  it("the five columns are the map's own, by their real names", () => {
    expect(SITE_MAP_CLEARED).toEqual({
      lat: null,
      lng: null,
      map_roof_sqft: null,
      map_found_how: null,
      map_checked_at: null,
    });
    const types = readFileSync("src/integrations/supabase/types.ts", "utf8");
    const sites = types.slice(
      types.indexOf("crm_sites: {"),
      types.indexOf("Insert: {", types.indexOf("crm_sites: {")),
    );
    for (const col of Object.keys(SITE_MAP_CLEARED))
      expect(sites, col).toMatch(new RegExp(`\\b${col}: (number|string) \\| null`));
  });
});

describe("what reads them afterwards finds nothing old", () => {
  const measure = (env: Env) => call<MeasureAerial>(roofCareMeasureAerial, { site_id: SITE }, env);

  it("Measure on the aerial no longer centres on the old building or says its size", async () => {
    // The map does not know the new address (yet): nothing found.
    const env = world();
    const before = await measure(env);
    expect(before).toMatchObject({
      none: null,
      at: { lat: 37.1291, lng: -84.0834 },
      map_sqft: 18_200,
    });
    await call<Row>(saveSite, { ...SAME, address1: "45 Other Rd" }, env);
    const after = await measure(env);
    expect(lookups.at(-1)).toBe("45 Other Rd, London, KY 40741");
    expect(after).toMatchObject({ none: "not_placed", at: null, map_sqft: null });
    expect(measureLead(25_000, after.map_sqft)).toBe(
      "The plan has 25,000 sq ft. The map has no size for this roof.",
    );
  });

  it("when the map finds the new address, the picture and the size are the new building's", async () => {
    const env = world();
    await call<Row>(saveSite, { ...SAME, address1: "45 Other Rd" }, env);
    finder.answer = {
      address: "",
      addressState: "KY",
      found: { lat: 37.2, lng: -84.1, footprint: null, state: "KY", areaSqFt: null },
      note: null,
      near: null,
    };
    // No outline at the new address: the old size is not said in its place.
    await expect(measure(env)).resolves.toMatchObject({
      none: null,
      at: { lat: 37.2, lng: -84.1 },
      map_sqft: null,
    });
  });

  it("the Roof Care drive goes by the new address, not to the old point", async () => {
    const env = world();
    await siteDrive(env.db, kept(env) as never);
    expect(drives.at(-1)!.known).toEqual({ lat: 37.1291, lng: -84.0834 });
    await call<Row>(saveSite, { ...SAME, address1: "45 Other Rd" }, env);
    await siteDrive(env.db, kept(env) as never);
    expect(drives.at(-1)).toEqual({
      address: { address: "45 Other Rd", city: "London", state: "KY", zip: "40741" },
      known: null,
    });
  });

  it("the sign-up's map size is asked of the map again, not read from the old address", async () => {
    const env = world();
    // Before the change: the size kept on the property, with no lookup.
    await expect(siteMapSize(env.db, kept(env) as never)).resolves.toMatchObject({ sqft: 18_200 });
    expect(lookups).toEqual([]);
    await call<Row>(saveSite, { ...SAME, address1: "45 Other Rd" }, env);
    await expect(siteMapSize(env.db, kept(env) as never)).resolves.toBeNull();
    expect(lookups).toEqual(["45 Other Rd, London, KY 40741"]);
  });
});

describe("every reader treats empty as not looked up yet", () => {
  const flat = (p: string) => readFileSync(p, "utf8").replace(/\s+/g, " ");
  it("the drive, the sign-up, the measure window and the takeoff's address list", () => {
    const plan = flat("src/lib/roof-care-plan.functions.ts");
    expect(plan).toContain(
      "const known = site.lat != null && site.lng != null ? { lat: site.lat, lng: site.lng } : null;",
    );
    expect(plan).toContain(
      "const kept = mapRoofSize({ areaSqFt: site.map_roof_sqft }, null); if (kept) return kept;",
    );
    expect(plan).toContain(
      "const map = site.map_roof_sqft == null ? null : Number(site.map_roof_sqft);",
    );
    expect(flat("src/lib/roof-care-measure.functions.ts")).toContain(
      "const keptSqft = site.map_roof_sqft == null ? null : Number(site.map_roof_sqft);",
    );
    expect(flat("src/lib/takeoff/address-suggest.ts")).toContain(
      'lat: typeof s.lat === "number" && Number.isFinite(s.lat) ? s.lat : null,',
    );
    expect(flat("src/components/takeoff/aerial-pick.tsx")).toContain(
      "s.lat !== null && s.lng !== null ? { address: s.address, point: { lat: s.lat, lng: s.lng } } : { address: s.address },",
    );
  });
  it("the database's sign-up reads an empty map size as no size from the map", () => {
    const sql = flat("supabase/migrations/20261120842000_roof_care_first_inspection_must_fit.sql");
    expect(sql).toContain(
      "v_map := case when v_site.map_roof_sqft >= 500 then v_site.map_roof_sqft end;",
    );
  });
});
