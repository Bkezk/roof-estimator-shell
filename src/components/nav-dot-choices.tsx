/**
 * "Menu dots" on My account › Appearance (owner, Dec 1, 2026: "individual users should have the
 * option to customize the nav bar by putting a small colored dot by whichever nav menu option
 * they want, this should be under my account and appearance, this allows for quicker
 * navigation.").
 *
 * The menu options this person sees, in the menu's own order and under the menu's own headings
 * (lib/nav-dots.ts menuGroupsFor), each with the eight colours. A tap on a colour puts that dot
 * on the option; a tap on the picked colour takes it off. It saves at the tap, as the theme
 * does, and the menu shows it at once (the menu reads the same query). A save that fails is
 * said in a toast and the dot goes back.
 *
 * Closed until asked for, as the notice ticks are, so the page stays short: an owner has twenty
 * options. The line beside the button says how many dots there are.
 *
 * Only the signed-in person's own dots: nothing here reads or writes anybody else's profile.
 */
import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";

import { NAV_DOTS_QUERY_KEY, useNavDots, type NavDotsRead } from "@/lib/use-nav-dots";
import { useAuth } from "@/lib/auth-store";
import {
  NAV_DOTS_CLEAR,
  NAV_DOTS_HEADING,
  NAV_DOTS_LINE,
  NAV_DOTS_NOT_READ,
  NAV_DOTS_OPEN,
  NAV_DOT_CLASS,
  NAV_DOT_COLOURS,
  NAV_DOT_NAMES,
  NO_NAV_DOTS,
  countNavDots,
  menuGroupsFor,
  navDotSwatchName,
  navDotsCountLine,
  navDotsFailure,
  toggleNavDot,
  type NavDotColour,
  type NavDots,
} from "@/lib/nav-dots";
import { setMyNavDots } from "@/lib/nav-dots.functions";
import { cn } from "@/lib/utils";

const SAVE_KEY = ["nav-dots-save"] as const;

export function NavDotChoices() {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const { dots, ready, failed } = useNavDots();
  const [open, setOpen] = useState(false);
  const id = useId();
  const panel = `${id}-dots`;

  const setFn = useServerFn(setMyNavDots);
  const save = useMutation({
    mutationKey: SAVE_KEY,
    mutationFn: (next: NavDots) => setFn({ data: { dots: { ...next } } }),
    onMutate: async (next) => {
      // A read still on its way must not put older dots over this tap.
      await qc.cancelQueries({ queryKey: NAV_DOTS_QUERY_KEY });
      const before = qc.getQueryData<NavDotsRead>(NAV_DOTS_QUERY_KEY);
      // The menu reads this same entry: the dot is on it before the save comes back.
      qc.setQueryData<NavDotsRead>(NAV_DOTS_QUERY_KEY, { nav_dots: next });
      return { before };
    },
    onError: (e, _next, ctx) => {
      // The dot goes back, and it is said: one of two plain lines, never the browser's words.
      if (ctx?.before) qc.setQueryData(NAV_DOTS_QUERY_KEY, ctx.before);
      toast.error(navDotsFailure(e));
    },
    onSettled: () => {
      // Read again once the last of several quick taps is back, not in between them.
      if (qc.isMutating({ mutationKey: SAVE_KEY }) <= 1)
        void qc.invalidateQueries({ queryKey: NAV_DOTS_QUERY_KEY });
    },
  });
  // What is on the screen now (a tap not yet saved included) is what the next tap changes.
  const shown = (): NavDots => qc.getQueryData<NavDotsRead>(NAV_DOTS_QUERY_KEY)?.nav_dots ?? dots;
  const press = (key: string, colour: NavDotColour) =>
    save.mutate(toggleNavDot(shown(), key, colour));

  const groups = menuGroupsFor(profile);
  if (groups.length === 0) return null;
  const count = countNavDots(dots);

  return (
    <div data-menu-dots="" className="space-y-1 border-t pt-4">
      <div>
        <p className="text-sm font-medium">{NAV_DOTS_HEADING}</p>
        <p className="text-xs text-muted-foreground">{NAV_DOTS_LINE}</p>
        {/* The colours cannot be pressed until the dots are read: say why when they were not. */}
        {failed && (
          <p className="text-sm text-destructive" role="alert" data-dot-not-read="">
            {NAV_DOTS_NOT_READ}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panel}
          data-dot-open=""
          onClick={() => setOpen((o) => !o)}
          // In px: this site's rem is 13 px, so min-h-11 would be 36, not 44.
          className="-ml-2 inline-flex min-h-[44px] items-center gap-1 rounded-md px-2 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:min-h-[32px]"
        >
          {NAV_DOTS_OPEN}
          <ChevronDown
            aria-hidden
            className={cn("size-4 transition-transform", open && "rotate-180")}
          />
        </button>
        <span className="text-xs text-muted-foreground" data-dot-count={count}>
          {navDotsCountLine(dots)}
        </span>
        {count > 0 && (
          <button
            type="button"
            data-dot-clear=""
            disabled={!ready}
            onClick={() => save.mutate(NO_NAV_DOTS)}
            className="inline-flex min-h-[44px] items-center rounded-md px-2 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 sm:min-h-[32px]"
          >
            {NAV_DOTS_CLEAR}
          </button>
        )}
      </div>
      {/* Always in the page, hidden while closed, so the button's aria-controls names something. */}
      <div id={panel} hidden={!open} data-dot-list="" className="space-y-3 pt-1">
        {groups.map((group) => (
          <div key={group.id} role="group" aria-label={group.label ?? "Menu"}>
            {group.label && (
              <p className="pb-1 text-xs font-medium text-muted-foreground">{group.label}</p>
            )}
            <ul className="space-y-2">
              {group.options.map((option) => (
                <li
                  key={option.key}
                  data-dot-row={option.key}
                  // The pages under Estimate Pricing sit a step in, as they do in the menu.
                  className={cn(option.under && "ml-2 border-l pl-3")}
                >
                  <p className="text-sm">{option.title}</p>
                  {/* Eight in a row where they fit, onto a second row where they do not: no
                      sideways scroll on a phone. Each is a real button, 40 px tall. */}
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(32px,1fr))] gap-1">
                    {NAV_DOT_COLOURS.map((colour) => {
                      const picked = dots[option.key] === colour;
                      const name = navDotSwatchName(colour, option.title);
                      return (
                        <button
                          key={colour}
                          type="button"
                          aria-label={name}
                          aria-pressed={picked}
                          title={picked ? `${name}. Tap to take it off.` : NAV_DOT_NAMES[colour]}
                          data-dot-pick={`${option.key}:${colour}`}
                          data-picked={picked ? "" : undefined}
                          disabled={!ready}
                          onClick={() => press(option.key, colour)}
                          className="flex h-[40px] items-center justify-center rounded-md hover:bg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "rounded-full",
                              NAV_DOT_CLASS[colour],
                              picked
                                ? "size-[20px] ring-2 ring-foreground ring-offset-2 ring-offset-card"
                                : "size-[16px] ring-1 ring-black/15 dark:ring-white/25",
                            )}
                          />
                        </button>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
