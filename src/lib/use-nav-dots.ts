/**
 * The read of a person's own menu dots (owner, Dec 1, 2026: "individual users should have the
 * option to customize the nav bar by putting a small colored dot by whichever nav menu option
 * they want ... this allows for quicker navigation.").
 *
 * The menu (components/app-sidebar.tsx) and My account › Appearance
 * (components/nav-dot-choices.tsx) read this same small query, so a dot picked on My account is
 * on the menu at once. The rule is lib/nav-dots.ts.
 */
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { useAuth } from "@/lib/auth-store";
import { NO_NAV_DOTS, type NavDots } from "@/lib/nav-dots";
import { getMyNavDots } from "@/lib/nav-dots.functions";

/** The signed-in person's dots as read (emptied at sign-out with every other query). */
export const NAV_DOTS_QUERY_KEY = ["nav-dots"] as const;
export type NavDotsRead = { nav_dots: NavDots };

/**
 * The person's own dots. Until they are read, and when they cannot be read (the column is not
 * in the database yet), there are none: the menu is drawn as it always was.
 */
export function useNavDots(): { dots: NavDots; ready: boolean; failed: boolean } {
  const { session } = useAuth();
  const getFn = useServerFn(getMyNavDots);
  const read = useQuery({
    queryKey: NAV_DOTS_QUERY_KEY,
    queryFn: () => getFn(),
    enabled: !!session,
    // A person's dots change only by their own hand: no need to ask again on every page.
    staleTime: 5 * 60_000,
  });
  return {
    dots: read.data?.nav_dots ?? NO_NAV_DOTS,
    ready: !!read.data,
    // The read itself did not come back (no connection): My account says so.
    failed: read.isError && !read.data,
  };
}
