/**
 * Roof Care › Measure on the aerial: the server side (owner, Nov 30, 2026; the rules and the
 * words are in roof-care-measure.ts).
 *
 * roofCareMeasureAerial tells the measure window which picture a property gets: where its
 * building is, the building's outline when our map has one, which state's pictures to draw and
 * the size the map has for the roof. It asks the same address finder the ticket's Aerial and
 * the sign-up's map size ask (aerialForAddress), with the caller's own sign-in.
 *
 * READ ONLY: it writes nothing, anywhere. The window stores nothing either. It is for the people
 * who confirm and correct a plan's roof size: a manager or an admin, the gate of
 * roofCareSizeOffer.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import { managesTickets } from "@/lib/access";
import { parseStreetAddress } from "@/lib/aerial-address";
import { readProfile } from "@/lib/profile-cache.server";
import { measurePicture, outsidePictures, type MeasureAerial } from "@/lib/roof-care-measure";
import { SIZE_CORRECT_MANAGERS } from "@/lib/roof-care-plan";
import { SITE_NOT_YOURS } from "@/lib/roof-care-plan.functions";
import { aerialForAddress } from "@/lib/service-aerial.functions";

/** What is read of the property: its address, the point on its record and the map's size. */
const SITE_SELECT = "id, name, address1, city, state, zip, lat, lng, map_roof_sqft" as const;

/**
 * The address line the finder is asked: the street, the town, the state and the zip code, as
 * the sign-up's map size asks it (siteMapSize), so both find the same building.
 */
export function measureAddressLine(site: {
  address1: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
}): string {
  const street = (site.address1 ?? "").trim();
  if (!street) return "";
  const tail = [site.city, [site.state, site.zip].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  return [street, tail].filter(Boolean).join(", ");
}

export const roofCareMeasureAerial = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ site_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<MeasureAerial> => {
    const sb = context.supabase;
    const p = await readProfile(sb, context.userId);
    if (!p) throw new Error("Sign in first");
    if (!managesTickets(p)) throw new Error(SIZE_CORRECT_MANAGERS);
    const { data: site, error } = await sb
      .from("crm_sites")
      .select(SITE_SELECT)
      .eq("id", data.site_id)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!site) throw new Error(SITE_NOT_YOURS);
    const line = measureAddressLine(site);
    // The state box first; an empty box leaves the state the address line itself ends in.
    const state = (site.state ?? "").trim() || parseStreetAddress(line)?.state || null;
    const point = { lat: site.lat, lng: site.lng };
    const keptSqft = site.map_roof_sqft == null ? null : Number(site.map_roof_sqft);
    // Another state: said at once, with no lookup made.
    if (outsidePictures(state) || !line)
      return measurePicture({
        state,
        point,
        found: null,
        note: null,
        addressState: null,
        keptSqft,
      });
    const a = await aerialForAddress(sb, line, { stateHint: site.state, propertyName: site.name });
    return measurePicture({
      state,
      point,
      found: a.found,
      note: a.note,
      addressState: a.addressState,
      keptSqft,
    });
  });
