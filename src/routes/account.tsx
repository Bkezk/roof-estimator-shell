import { Link, createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Inbox } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-store";
import {
  getNotifyOff,
  getNotifyOwn,
  getNotifyPrefs,
  sendTestNotification,
  setNotifyOff,
  setNotifyOwn,
  setNotifyPrefs,
  type NotifyPrefs,
} from "@/lib/followups.functions";
import {
  NOTICE_CATEGORIES,
  NOTICE_CATEGORY_COLUMNS,
  NOTICE_CATEGORY_HELP,
  NOTICE_CATEGORY_LABELS,
} from "@/lib/notice-categories";
import { noticeChoiceFailure, withNoticeChoice } from "@/lib/notice-types";
import { OWN_NOTICES_HELP, OWN_NOTICES_LABEL } from "@/lib/own-notices";
import {
  IOS_INSTALL_HINT,
  disablePushHere,
  enablePush,
  iosNeedsInstall,
  pushStateHere,
  type PushState,
} from "@/lib/push-client";
import { PUSH_HINT_OFF_KEY } from "@/lib/push-hint";
import {
  TOP_GAP_DEFAULT,
  TOP_GAP_MAX,
  applyTopGap,
  iosHomeScreenApp,
  readTopGap,
  saveTopGap,
  stepTopGap,
} from "@/lib/top-gap";
import { NavDotChoices } from "@/components/nav-dot-choices";
import { NoticeChoices } from "@/components/notice-choices";
import { NOTIFICATIONS_QUERY_KEY } from "@/components/notifications-bell";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/account")({
  head: () => ({ meta: [{ title: "Account — JBK Portal" }] }),
  component: AccountPage,
});

function AccountPage() {
  const { profile } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    if (password !== confirm) {
      toast.error("Passwords do not match");
      return;
    }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setPassword("");
    setConfirm("");
    toast.success("Password updated");
  };

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My account</h1>
        <p className="text-sm text-muted-foreground">Signed in as {profile?.email}</p>
      </div>
      {/* First on the page, so the top bar is in view while Less / More are pressed. */}
      <TopBarSpacingCard />
      {profile && (
        <Card>
          <CardHeader>
            <CardTitle>{profile.full_name || profile.email}</CardTitle>
            <CardDescription>
              {profile.role === "admin" ? "Admin" : "User"}
              {profile.technician ? " · Technician" : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p>
              <span className="text-muted-foreground">Email: </span>
              {profile.email}
            </p>
            {/* Owner, Oct 12: the list of pages this login can open is gone from here (it is
                the sidebar, after all); an admin still sees it under Users & access. */}
            <p className="text-xs text-muted-foreground">
              An admin changes names, roles and pages under Admin › Settings › Users &amp; access.
            </p>
          </CardContent>
        </Card>
      )}
      <NotificationsCard />
      {/* Dark mode (owner, Oct 2): the same toggle as the sidebar footer's sun / moon. */}
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            Light or dark (a charcoal grey). Saved to your account, so it follows you to other
            devices.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ThemeToggle variant="account" />
          {/* Menu dots (owner, Dec 1, 2026: "individual users should have the option to customize
              the nav bar by putting a small colored dot by whichever nav menu option they want,
              this should be under my account and appearance"). The person's own; it saves at
              the tap, as the theme does. */}
          <NavDotChoices />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
          <CardDescription>
            Use at least 8 characters. Choose something only you know.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-password">New password</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirm new password</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Update password"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The iPhone Home Screen app only (owner, Nov 13): space above the top bar, so its row sits clear
 * of the clock and battery where iOS softens it. Less / More move it a little at a time; the
 * number is kept on this phone (lib/top-gap.ts).
 */
function TopBarSpacingCard() {
  // Only knowable in the browser, so it starts hidden.
  const [show, setShow] = useState(false);
  const [gap, setGap] = useState(TOP_GAP_DEFAULT);
  useEffect(() => {
    setShow(iosHomeScreenApp());
    setGap(readTopGap() ?? TOP_GAP_DEFAULT);
  }, []);
  if (!show) return null;
  const move = (dir: -1 | 1) => {
    const next = stepTopGap(gap, dir);
    setGap(next);
    saveTopGap(next);
    applyTopGap(next);
  };
  return (
    <Card data-card="top-bar-spacing">
      <CardHeader>
        <CardTitle>Top bar on this iPhone</CardTitle>
        <CardDescription>
          If the top bar looks faded, or sits too close to the clock and battery, press More until
          it is clear. This is kept on this phone only.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={gap <= 0}
          onClick={() => move(-1)}
          aria-label="Less space above the top bar"
        >
          Less
        </Button>
        <span className="min-w-16 text-center tabular-nums" aria-live="polite">
          {gap} px
        </span>
        <Button
          type="button"
          variant="outline"
          disabled={gap >= TOP_GAP_MAX}
          onClick={() => move(1)}
          aria-label="More space above the top bar"
        >
          More
        </Button>
      </CardContent>
    </Card>
  );
}

const PREFS_KEY = ["notify-prefs"] as const;
const OWN_KEY = ["notify-own"] as const;
const OFF_KEY = ["notify-off"] as const;
type OffList = { notify_off: string[] };
type Prefs = NotifyPrefs & { devices: number };
/** One or several switches at a time (the page saves the one that was flipped). */
type PrefsPatch = Partial<NotifyPrefs>;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function devicesLine(n: number) {
  if (n === 0) return "No devices have push on yet.";
  return n === 1 ? "1 device has push on." : `${n} devices have push on.`;
}

/** Reminder channels for the signed-in user, and web push on this particular device. */
function NotificationsCard() {
  const { session } = useAuth();
  const qc = useQueryClient();
  const getFn = useServerFn(getNotifyPrefs);
  const setFn = useServerFn(setNotifyPrefs);
  const testFn = useServerFn(sendTestNotification);

  const prefs = useQuery({ queryKey: PREFS_KEY, queryFn: () => getFn(), enabled: !!session });

  // "My own changes" (owner, Nov 13): its own small read and save (own-notices.ts).
  const getOwnFn = useServerFn(getNotifyOwn);
  const setOwnFn = useServerFn(setNotifyOwn);
  const own = useQuery({ queryKey: OWN_KEY, queryFn: () => getOwnFn(), enabled: !!session });
  const saveOwn = useMutation({
    mutationFn: (on: boolean) => setOwnFn({ data: { on } }),
    onMutate: (on) => {
      const before = qc.getQueryData<{ notify_own: boolean }>(OWN_KEY);
      qc.setQueryData(OWN_KEY, { notify_own: on });
      return { before };
    },
    onError: (e, _on, ctx) => {
      if (ctx?.before) qc.setQueryData(OWN_KEY, ctx.before);
      toast.error(errText(e));
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: OWN_KEY }),
  });

  // "Choose which" (owner, Nov 24; notice-types.ts): the notice types this person turned off
  // under their switches. Its own small read and save, like "My own changes". A tick saves at
  // once, like a switch; one that could not be saved goes back and says so.
  const getOffFn = useServerFn(getNotifyOff);
  const setOffFn = useServerFn(setNotifyOff);
  const offList = useQuery({ queryKey: OFF_KEY, queryFn: () => getOffFn(), enabled: !!session });
  const saveOff = useMutation({
    mutationFn: (off: string[]) => setOffFn({ data: { off } }),
    onMutate: async (off) => {
      // A read still on its way must not put an older list over this press.
      await qc.cancelQueries({ queryKey: OFF_KEY });
      const before = qc.getQueryData<OffList>(OFF_KEY);
      qc.setQueryData<OffList>(OFF_KEY, { notify_off: off });
      return { before };
    },
    onError: (e, _off, ctx) => {
      if (ctx?.before) qc.setQueryData(OFF_KEY, ctx.before);
      // One of two plain lines, never the browser's own words ("Failed to fetch").
      toast.error(noticeChoiceFailure(e));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: OFF_KEY });
      // What the bell shows and counts follows the ticks at once, as it follows the switches.
      void qc.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    },
  });
  const pressChoice = (key: string, on: boolean) =>
    saveOff.mutate(withNoticeChoice(qc.getQueryData<OffList>(OFF_KEY)?.notify_off ?? [], key, on));

  const save = useMutation({
    mutationFn: (patch: PrefsPatch) => setFn({ data: patch }),
    onMutate: (patch) => {
      const before = qc.getQueryData<Prefs>(PREFS_KEY);
      if (before) qc.setQueryData<Prefs>(PREFS_KEY, { ...before, ...patch });
      return { before };
    },
    onError: (e, _patch, ctx) => {
      if (ctx?.before) qc.setQueryData(PREFS_KEY, ctx.before);
      toast.error(errText(e));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: PREFS_KEY });
      // A notice category switched off (or on) changes what the bell shows and counts at once:
      // the bell's list and its unread count both live under NOTIFICATIONS_QUERY_KEY.
      void qc.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    },
  });

  // Push on THIS device — only knowable in the browser, so it starts unknown (null).
  const [here, setHere] = useState<PushState | null>(null);
  const [needsInstall, setNeedsInstall] = useState(false);
  const [busy, setBusy] = useState(false);
  const refreshHere = useCallback(async () => {
    setNeedsInstall(iosNeedsInstall());
    setHere(await pushStateHere());
  }, []);
  useEffect(() => {
    void refreshHere();
  }, [refreshHere]);

  const turnOn = async () => {
    setBusy(true);
    try {
      await enablePush();
      try {
        window.localStorage.removeItem(PUSH_HINT_OFF_KEY);
      } catch {
        /* private mode */
      }
      if (prefs.data && !prefs.data.notify_push) await setFn({ data: { notify_push: true } });
      toast.success("Notifications are on for this device");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
      await refreshHere();
      void qc.invalidateQueries({ queryKey: PREFS_KEY });
    }
  };

  const turnOff = async () => {
    setBusy(true);
    try {
      await disablePushHere();
      // Turned off here on purpose: the bell does not ask about this device again.
      try {
        window.localStorage.setItem(PUSH_HINT_OFF_KEY, "1");
      } catch {
        /* private mode */
      }
      toast.success("Notifications are off for this device");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
      await refreshHere();
      void qc.invalidateQueries({ queryKey: PREFS_KEY });
    }
  };

  const test = useMutation({
    mutationFn: () => testFn(),
    onSuccess: (r) => {
      if (r.email_configured) {
        toast.success("Test sent", {
          description: "Check the bell, your email and this device's notifications.",
        });
      } else {
        toast.warning(
          "Email is not set up yet (RESEND_API_KEY); the in-app and push copies were sent",
        );
      }
    },
    onError: (e) => toast.error(errText(e)),
    onSettled: () => void qc.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY }),
  });

  const p = prefs.data;
  const hereText: Record<PushState, string> = {
    unsupported: "This browser cannot receive push notifications.",
    denied:
      "Notifications are blocked for this site. Allow them in the browser's site settings, then reload this page.",
    off: "Push is off on this device.",
    on: "Push is on for this device.",
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Notifications</CardTitle>
        <CardDescription>
          Follow-up reminders always appear under the bell. Choose where else they reach you.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* The whole inbox, grouped by day, with Mark unread (owner, Oct 12). */}
        <Button asChild variant="outline" size="sm">
          <Link to="/notifications">
            <Inbox /> Notifications
          </Link>
        </Button>
        {prefs.isError ? (
          <p className="text-sm text-destructive">{errText(prefs.error)}</p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="notify-email">Email reminders</Label>
                <p className="text-xs text-muted-foreground">Sent to your sign-in address.</p>
              </div>
              <Switch
                id="notify-email"
                checked={p?.notify_email ?? false}
                disabled={!p}
                onCheckedChange={(v) => save.mutate({ notify_email: v })}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="notify-push">Push reminders</Label>
                <p className="text-xs text-muted-foreground">
                  To every device where you turn notifications on.
                </p>
              </div>
              <Switch
                id="notify-push"
                checked={p?.notify_push ?? false}
                disabled={!p}
                onCheckedChange={(v) => save.mutate({ notify_push: v })}
              />
            </div>
            {/* Owner, Oct 13: which notices reach this person at all — the bell, email and push
                alike (notice-categories.ts). Leads (Oct 12) and storm alerts are opt-in, off by
                default; opportunities, service and bids are on by default. Each saves through the same prefs function as the two
                switches above, and the bell re-reads after a change. */}
            <div className="space-y-4 border-t pt-4">
              <div>
                <p className="text-sm font-medium">Which notices you get</p>
                <p className="text-xs text-muted-foreground">
                  Turn off what you do not deal with. Tasks and mentions always come through.
                </p>
              </div>
              {NOTICE_CATEGORIES.map((category) => {
                const column = NOTICE_CATEGORY_COLUMNS[category];
                return (
                  <div key={category} data-notice-category={category}>
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <Label htmlFor={`notify-${category}`}>
                          {NOTICE_CATEGORY_LABELS[category]}
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          {NOTICE_CATEGORY_HELP[category]}
                        </p>
                      </div>
                      <Switch
                        id={`notify-${category}`}
                        checked={p?.[column] ?? false}
                        disabled={!p}
                        onCheckedChange={(v) => save.mutate({ [column]: v })}
                      />
                    </div>
                    {/* Owner, Nov 24 ("Option A"): one tick per notice under the switch. Nothing
                        for a switch with one notice (leads, storms). */}
                    <NoticeChoices
                      category={category}
                      switchOn={p?.[column] ?? false}
                      off={offList.data?.notify_off ?? []}
                      ready={!!p && !!offList.data}
                      onChange={pressChoice}
                    />
                  </div>
                );
              })}
              {/* Owner, Nov 13: "notifications should go out to myself even if im the one who
                  did it", then "It should be on for everyone": on unless a person turns their
                  own off (own-notices.ts). */}
              <div className="flex items-center justify-between gap-4" data-row="notify-own">
                <div>
                  <Label htmlFor="notify-own">{OWN_NOTICES_LABEL}</Label>
                  <p className="text-xs text-muted-foreground">{OWN_NOTICES_HELP}</p>
                </div>
                <Switch
                  id="notify-own"
                  checked={own.data?.notify_own ?? false}
                  disabled={!own.data}
                  onCheckedChange={(v) => saveOwn.mutate(v)}
                />
              </div>
            </div>
          </>
        )}

        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm font-medium">This device</p>
          {here === null ? (
            <p className="text-sm text-muted-foreground">Checking…</p>
          ) : needsInstall && here !== "on" ? (
            <p className="text-sm text-muted-foreground">{IOS_INSTALL_HINT}</p>
          ) : (
            <p className="text-sm text-muted-foreground">{hereText[here]}</p>
          )}
          {here === "on" && p && !p.notify_push && (
            <p className="text-xs text-muted-foreground">
              Push reminders are off above, so this device will not receive them.
            </p>
          )}
          {here === "off" && !needsInstall && (
            <Button size="sm" onClick={() => void turnOn()} disabled={busy}>
              {busy ? "Turning on…" : "Turn on notifications on this device"}
            </Button>
          )}
          {here === "on" && (
            <Button size="sm" variant="outline" onClick={() => void turnOff()} disabled={busy}>
              {busy ? "Turning off…" : "Turn off on this device"}
            </Button>
          )}
          {p && <p className="text-xs text-muted-foreground">{devicesLine(p.devices)}</p>}
        </div>

        <Button
          variant="outline"
          onClick={() => test.mutate()}
          disabled={test.isPending || !session}
        >
          {test.isPending ? "Sending…" : "Send me a test"}
        </Button>
      </CardContent>
    </Card>
  );
}
