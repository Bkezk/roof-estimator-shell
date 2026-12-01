/**
 * A menu dot as it is drawn (owner, Dec 1, 2026: "individual users should have the option to
 * customize the nav bar by putting a small colored dot by whichever nav menu option they want
 * ... this allows for quicker navigation.").
 *
 * The rule (colours, keys, places) is lib/nav-dots.ts; the person's own dots are read by
 * lib/use-nav-dots.ts.
 */
import {
  NAV_DOT_BASE,
  NAV_DOT_CLASS,
  NAV_DOT_PLACE_CLASS,
  type NavDotColour,
  type NavDotPlace,
} from "@/lib/nav-dots";
import { cn } from "@/lib/utils";

/**
 * The dot. Nothing at all when the option has none, so a row with no dot is the row it was.
 * It says nothing to a screen reader: My account says the colour in words.
 */
export function NavDot({
  colour,
  place,
}: {
  colour: NavDotColour | undefined;
  place: NavDotPlace;
}) {
  if (!colour) return null;
  return (
    <span
      aria-hidden="true"
      data-nav-dot={colour}
      data-nav-dot-place={place}
      className={cn(NAV_DOT_BASE, NAV_DOT_CLASS[colour], NAV_DOT_PLACE_CLASS[place])}
    />
  );
}
