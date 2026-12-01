/**
 * The signed-in person's menu dots on their own profile (owner, Dec 1, 2026: "individual users
 * should have the option to customize the nav bar by putting a small colored dot by whichever
 * nav menu option they want"), so they follow the person to every device. The rule is
 * lib/nav-dots.ts.
 *
 * Kept apart from the profile read of the sign-in (getMyProfile does not name the column), as
 * the theme and the Work Overview layout are: the column is new
 * (20261201300000_profiles_nav_dots.sql), and until that migration is applied the read answers
 * "no dots" and the save says plainly that it cannot be done yet. Nothing else depends on it.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import type { Json } from "@/integrations/supabase/types";
import { databaseRpc, profilesWithNavDots } from "@/lib/database-rpc";
import { isMissingRpc } from "@/lib/followup-holds";
import {
  NAV_DOTS_NOT_READY,
  NAV_DOTS_NOT_SAVED,
  NO_NAV_DOTS,
  cleanNavDots,
  sameNavDots,
  type NavDots,
} from "@/lib/nav-dots";

/** The caller's own dots; none when there is nothing to read. */
export const getMyNavDots = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ nav_dots: NavDots }> => {
    try {
      const { data, error } = await profilesWithNavDots(context.supabase)
        .select("nav_dots")
        .eq("id", context.userId)
        .maybeSingle();
      if (error) return { nav_dots: NO_NAV_DOTS };
      return { nav_dots: cleanNavDots(data?.nav_dots) };
    } catch {
      return { nav_dots: NO_NAV_DOTS };
    }
  });

/** What the page may send: a map, never a long one. Its entries are cleaned, not trusted. */
const dotsSchema = z.object({
  dots: z
    .record(z.string().max(64), z.unknown())
    .refine((d) => Object.keys(d).length <= 100, "Too many dots"),
});

/**
 * Save the caller's whole map of dots through set_my_nav_dots: their own row, keyed on
 * auth.uid(), and that one column (only admins may update profiles, so there is no direct
 * write). What is sent is cleaned first: a key the menu does not have and a colour that is not
 * one of the eight are dropped, so they are gone from the profile at this save. The function
 * hands back the map as kept; anything but the map asked for is an error, so a save that did
 * nothing can never pass as one. Before the migration is applied the function is not there:
 * that is said plainly as "not yet", and nothing is changed.
 */
export const setMyNavDots = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => dotsSchema.parse(d))
  .handler(async ({ data, context }): Promise<{ nav_dots: NavDots }> => {
    const asked = cleanNavDots(data.dots);
    const { data: saved, error } = await databaseRpc(context.supabase)("set_my_nav_dots", {
      p_dots: { ...asked } as Json,
    });
    if (isMissingRpc(error)) throw new Error(NAV_DOTS_NOT_READY);
    const kept = typeof saved === "object" && saved !== null && !Array.isArray(saved);
    if (error || !kept || !sameNavDots(saved, asked)) throw new Error(NAV_DOTS_NOT_SAVED);
    return { nav_dots: asked };
  });
