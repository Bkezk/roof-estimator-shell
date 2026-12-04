import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { applyKeptTopGap } from "@/lib/top-gap";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth-store";
import { canAccess, hasDocumentsAccess, homeFor, pageForPath } from "@/lib/access";
import { closedPageGoesTo } from "@/lib/menu-places";
import {
  blockedForProfile,
  gateDecision,
  landingDecision,
  PROFILE_MISSING_TOAST,
  PROFILE_RETRY_MS,
  SIGN_IN_STALL_MS,
} from "@/lib/auth-flow";
import { committedPathname } from "@/lib/committed-pathname";
import { dispatchRemindersIfDue } from "@/lib/followups.functions";
import { AppSidebar } from "@/components/app-sidebar";
import { NotificationsBell } from "@/components/notifications-bell";
import { GlobalSearch } from "@/components/global-search";
import { StalledNotice } from "@/components/stalled-sign-in";
import { SidebarProvider, SidebarTrigger, SidebarInset, useSidebar } from "@/components/ui/sidebar";
import { foldMenuOnArrival } from "@/lib/narrow-menu";
import { isPublicFormPath } from "@/lib/public-forms";
import { isPublicPayPath } from "@/lib/roof-care-pay-link";
import { isPublicRenewalPath } from "@/lib/roof-care-auto-renew";
import { onRecoveryChange, recoveryState } from "@/lib/recovery-link";

/**
 * On a narrow screen (an iPad; owner, Nov 3) the app menu starts folded so the page has the
 * width; its button opens it for the visit. (Wider screens start open, as before.)
 *
 * Once, on arrival (owner, Nov 6: "on half screen i cant open the nav bar, it stays collapsed"):
 * the sidebar's setOpen is remade on every open or close, and an effect keyed on it ran the
 * fold again at each attempt to open the menu between 768 and 1099 px.
 */
export function NarrowMenuDefault() {
  const { setOpen } = useSidebar();
  const done = useRef(false);
  useEffect(() => foldMenuOnArrival(done, window.innerWidth, setOpen), [setOpen]);
  return null;
}

function FullScreen({ children }: { children: ReactNode }) {
  return <div className="flex min-h-svh items-center justify-center bg-background">{children}</div>;
}

/**
 * The gate's spinner, with an escape hatch: after a few seconds (SIGN_IN_STALL_MS) it explains
 * itself and offers Reload / Sign in again (components/stalled-sign-in.tsx: clear the stored
 * session), so a sign-in that never settles is never a blank spinner on someone's phone.
 */
function Waiting() {
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setStalled(true), SIGN_IN_STALL_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <FullScreen>
      <div className="flex flex-col items-center gap-3 px-6 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        {stalled && <StalledNotice />}
      </div>
    </FullScreen>
  );
}

// Users the lazy reminder dispatcher already ran for in this page load.
const dispatchedFor = new Set<string>();

/**
 * The lazy reminder dispatcher: once per page load, an office user's app asks the server to fire
 * any due follow-up reminders (the server itself skips it when the last pass was under ten
 * minutes ago). Fire and forget; failures only reach the console.
 */
function useLazyReminderDispatch() {
  const { profile } = useAuth();
  const officeLike =
    !!profile &&
    (canAccess(profile, "customers") ||
      canAccess(profile, "service") ||
      canAccess(profile, "estimate"));
  const userId = profile?.id;
  useEffect(() => {
    if (!officeLike || !userId || dispatchedFor.has(userId)) return;
    dispatchedFor.add(userId);
    dispatchRemindersIfDue().catch((e: unknown) => console.error("Reminder dispatch failed", e));
  }, [officeLike, userId]);
}

function AuthedShell({ children }: { children: ReactNode }) {
  useLazyReminderDispatch();
  // A top-bar spacing kept on this iPhone (My account) replaces the stylesheet's own.
  useEffect(() => applyKeptTopGap(), []);
  return (
    <SidebarProvider>
      <NarrowMenuDefault />
      <div className="flex min-h-svh w-full">
        <AppSidebar />
        {/* min-w-0 (Nov 3): a wide table inside (the Invoices list) used to grow this flex
            column past the phone's width, so the whole page zoomed out; now it scrolls inside. */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* data-app-header: the iPhone Home Screen app pushes this row clear of the status
              bar (styles.css, lib/top-gap.ts; owner, Nov 13). */}
          <header data-app-header className="flex h-14 items-center gap-3 border-b px-4">
            <SidebarTrigger />
            <span className="font-semibold">JBK Portal</span>
            {/* One search over everything, Ctrl / ⌘ K (owner, Oct 6, as CenterPoint's header). */}
            <div className="flex flex-1 justify-center px-2">
              <GlobalSearch />
            </div>
            <div className="flex items-center gap-1">
              <NotificationsBell />
            </div>
          </header>
          <SidebarInset className="min-w-0 p-4 sm:p-6">{children}</SidebarInset>
        </div>
      </div>
    </SidebarProvider>
  );
}

// Central access control. UI routing here is convenience; the real enforcement
// is RLS + the admin checks inside every server function.
export function AuthGate({ children }: { children: ReactNode }) {
  const { session, profile, profileFailed, loading, refreshProfile } = useAuth();
  const navigate = useNavigate();
  // The pathname of what the Outlet is RENDERING (Oct 20): the committed matches' leaf, which
  // moves in the same router commit as the Outlet's content (lib/committed-pathname.ts). Reading
  // `location` here let the signed-out redirect to /login flip `isLogin` on while the Outlet
  // still held the page being left — so that page (Work Overview, five column tooltips) rendered
  // once outside AuthedShell, with no TooltipProvider, and the error boundary caught "Tooltip
  // must be used within TooltipProvider" ×5 on the way to the sign-in screen. Reading
  // `resolvedLocation` (the first fix) had the opposite leg: it moves in a layout effect AFTER
  // the commit that renders the destination, so leaving /login after a sign-in rendered the
  // destination once bare — a cached Work Overview, the same five tooltips, the same boundary.
  const pathname = useRouterState({ select: committedPathname });

  const isLogin = pathname === "/login";
  // Forgot password (owner, Nov 14; lib/recovery-link.ts). The reset page is bare like the
  // sign-in screen and open with or without a session. While this tab is in a reset (its link
  // signed the person in for that one purpose) or its link was refused, the tab is kept on that
  // page, wherever the link happened to land: no app page shows until a password is set or the
  // reset is walked away from, which signs the tab out.
  const isReset = pathname === "/reset-password";
  // The two pages the printed QR codes open (Roof Care step 4, Nov 21; lib/public-forms.ts):
  // /care and /request. Bare like the sign-in screen, and open with or without a session.
  // Nothing else is opened by this: every other path still sends a visitor to the sign-in.
  // Nov 23: and a Roof Care customer's own card payment link, a path that is exactly
  // /pay/<token> (lib/roof-care-pay-link.ts). The same bare page, the same rule.
  // Dec 4, 2026: the customer's renewal page, where automatic renewal is turned off online.
  const isPublicForm =
    isPublicFormPath(pathname) || isPublicPayPath(pathname) || isPublicRenewalPath(pathname);
  const recovery = useSyncExternalStore(
    onRecoveryChange,
    () => recoveryState(window.sessionStorage),
    () => null,
  );
  // Per-page access (src/lib/access.ts): a route belongs to a page; a user without that page is
  // sent to the first page they may open. Until the profile has loaded nothing is blocked; once
  // its load has FAILED (Oct 20, lib/auth-flow.ts gateDecision) a page that needs it is blocked
  // instead of rendered — the routes every signed-in user may open (pageForPath null: Work
  // Overview, /account, Inventory …) stay open.
  const page = pageForPath(pathname);
  const blocked = gateDecision(session, profile, profileFailed, page) === "blocked";
  const home = homeFor(profile);
  const closedTo = closedPageGoesTo(pathname, { documents: hasDocumentsAccess(profile) }, home);

  // Oct 20 (d): a signed-in visitor of /login with no profile yet is not sent anywhere — the
  // profile is asked for again, a few times (landingDecision; refreshProfile runs loadProfile's
  // own retry each time), and only then do they land on homeFor(null), told why. Until then the
  // login page keeps its "Signing in…" (and, after SIGN_IN_STALL_MS, its way out).
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!session) setTries(0);
  }, [session]);
  const refreshRef = useRef(refreshProfile);
  useEffect(() => {
    refreshRef.current = refreshProfile;
  }, [refreshProfile]);

  const decision = !loading && session && isLogin ? landingDecision(session, profile, tries) : null;

  useEffect(() => {
    if (recovery && !isReset) {
      navigate({ to: "/reset-password" });
      return;
    }
    if (loading) return;
    if (!session && !isLogin && !isReset && !isPublicForm) {
      navigate({ to: "/login" });
    } else if (session && isLogin) {
      if (decision === "home") {
        navigate({ to: home });
      } else if (decision === "home-without-profile") {
        toast.warning(PROFILE_MISSING_TOAST);
        navigate({ to: homeFor(null) });
      }
      // "retry": the effect below asks for the profile again.
    } else if (session && blocked) {
      // Home, except Setup for a person whose one Setup tab is Documents: they land there
      // (Nov 16 audit, fix 26; menu-places.ts closedPageGoesTo).
      navigate({ to: closedTo });
    }
  }, [
    loading,
    session,
    pathname,
    isLogin,
    isReset,
    isPublicForm,
    recovery,
    blocked,
    home,
    closedTo,
    navigate,
    decision,
  ]);

  // One ask per try, PROFILE_RETRY_MS after the last answer (`tries` moves when it settles).
  useEffect(() => {
    if (decision !== "retry") return undefined;
    const t = setTimeout(() => {
      void refreshRef.current().finally(() => setTries((n) => n + 1));
    }, PROFILE_RETRY_MS);
    return () => clearTimeout(t);
  }, [decision, tries]);

  // Oct 21 (the sixth audit): a block on a FAILED profile load (not a real access miss) is said
  // out loud — once per block, with "Try again" running refreshProfile — instead of a silent
  // redirect home. A block with a profile in hand is the page's own rule and stays quiet.
  const profileBlock = blockedForProfile(blocked, profile, profileFailed);
  useEffect(() => {
    if (loading || !profileBlock) return;
    toast.warning(PROFILE_MISSING_TOAST, {
      action: { label: "Try again", onClick: () => void refreshRef.current() },
    });
  }, [loading, profileBlock]);

  // On its way to the reset page: nothing of the app shows in between.
  if (recovery && !isReset) return <Waiting />;

  // The login screen, the reset page and the two public pages render full-bleed, with no app
  // chrome: no menu, no search, no bell, signed in or not.
  if (isLogin || isReset || isPublicForm) return <>{children}</>;

  // Oct 20 (b): with a session the shell renders through a profile load — `loading` only holds
  // the /login redirect (above). A tab wake that re-read a null profile used to swap the whole
  // page for the spinner and remount it.
  if (!session) return <Waiting />;

  // Mid-redirect away from a page this user may not open: don't flash the other UI.
  if (blocked) return <Waiting />;

  return <AuthedShell>{children}</AuthedShell>;
}
