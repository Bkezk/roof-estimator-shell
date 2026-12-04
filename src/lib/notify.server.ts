/**
 * Notification delivery — SERVER ONLY (imports the service-role client and web-push). Load it
 * inside a handler with `await import("@/lib/notify.server")`; never from a *.functions.ts
 * top level, which ships to the browser.
 *
 * Channels (owner, Sep 27): in-app inbox always; email through Resend when RESEND_API_KEY is
 * set; web push when the user has enabled it on a device. The push signing keys (VAPID) are
 * generated once and kept in app_secrets, a table no client can read.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import {
  nobodyAlertDue,
  nobodyNotice,
  opportunityUntouchedNotice,
  reminderKey,
  reminderWaits,
  reviewReminderNotice,
} from "@/lib/alert-rules";
import {
  loadAlertContext,
  notToldToday,
  personName,
  recipientsFor,
  watchersFor,
  type AlertContext,
} from "@/lib/alert-who.server";
import { shortDay } from "@/lib/followup-rules";
import { backFromHoldNotice, firstReminderAfterHold, isHeldAt } from "@/lib/followup-holds";
import { chunkIds } from "@/lib/chunk-ids";
import { databaseRpc } from "@/lib/database-rpc";
import { LAST_WORK_CHUNK, workedRecently } from "@/lib/ticket-in-progress";
import { SETUP_QR_PATH } from "@/lib/menu-places";
import { takesNotice } from "@/lib/notice-types";
import { notificationPath } from "@/lib/notification-link";
import {
  dayMorning,
  ticketEscalationDue,
  ticketNextRemindAt,
  ticketReminderNotice,
  ticketUntouchedNotice,
} from "@/lib/ticket-reminders";
import { addWorkingDays, morningReached, officeDay, workingDaysBetween } from "@/lib/working-days";
import { generateVapidKeys, sendWebPush } from "@/lib/webpush";

/**
 * Which client writes: the service-role client when Lovable Cloud provides its key (the
 * published app), else the signed-in user's own client under RLS (the preview has no service
 * key — owner's Sep 27 blank-screen report). Everything here works either way; only the push
 * signing keys need the service role (they live in app_secrets, which no user can read).
 */
export type Client = SupabaseClient<Database>;
export const hasServiceRole = () => !!process.env["SUPABASE_SERVICE_ROLE_KEY"];
export async function serverClient(fallback: Client): Promise<Client> {
  if (!hasServiceRole()) return fallback;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Client;
}
async function adminOrNull(): Promise<Client | null> {
  if (!hasServiceRole()) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Client;
}
export type PushSubRow = Database["public"]["Tables"]["push_subscriptions"]["Row"];

export interface Outgoing {
  kind: string;
  title: string;
  body?: string | null;
  url?: string | null;
  followup_id?: string | null;
}

/** Where email comes from. Resend's onboarding sender only delivers to the account owner. */
export const fromAddress = () =>
  process.env["NOTIFY_FROM_EMAIL"] || "JBK Portal <onboarding@resend.dev>";
const contactSubject = () =>
  `mailto:${process.env["NOTIFY_CONTACT_EMAIL"] || "sales@flatroofonline.com"}`;
/**
 * Where a reply to one of the site's emails goes (owner, Nov 23: "the email that id like to
 * receive responses is Sales@flatroofonline.com"). The site sends from an address on jbkbid.com,
 * which has no mailbox, so a customer who pressed Reply got their email bounced, while the Roof
 * Care emails say "Reply to this email". Every email now names the office's own inbox as its
 * reply address: the reply goes straight there and the conversation carries on as ordinary
 * email. The NOTIFY_REPLY_TO secret changes the inbox without a change to the code.
 */
export const REPLY_TO_DEFAULT = "sales@flatroofonline.com";
export const replyToAddress = () =>
  (process.env["NOTIFY_REPLY_TO"] || "").trim() || REPLY_TO_DEFAULT;
/** The app's public origin for links in emails and push (set APP_URL in Lovable Cloud). */
export const appUrl = () => (process.env["APP_URL"] || "").replace(/\/+$/, "");

export const emailConfigured = () => !!process.env["RESEND_API_KEY"];

/**
 * Why a reminder email would go out broken, or null (audit, Oct 2): without APP_URL its link is
 * a bare "/opportunities?id=…" that opens nothing from a mail client; without NOTIFY_FROM_EMAIL
 * it is sent from Resend's onboarding address, which only delivers to the Resend account owner.
 * notify() records this on the inbox row (email_error) instead of sending. The Reminders page
 * shows it (followups.functions.ts notificationHealth).
 */
export function emailConfigProblem(): string | null {
  const missing: string[] = [];
  if (!appUrl()) missing.push("APP_URL not set");
  if (!process.env["NOTIFY_FROM_EMAIL"]) missing.push("NOTIFY_FROM_EMAIL not set");
  return missing.length ? missing.join("; ") : null;
}

/** Problems already logged in this reminder pass (one console.error each per pass). */
let loggedThisPass = new Set<string>();
function logOncePerPass(problem: string) {
  if (loggedThisPass.has(problem)) return;
  loggedThisPass.add(problem);
  console.error(
    `Reminder email not sent: ${problem} (Lovable Cloud › Secrets). The inbox rows record it.`,
  );
}

/** The email signature: the company's name (Settings › General), else "JBK Portal". */
export const EMAIL_SIGNATURE_FALLBACK = "JBK Portal";
async function emailSignature(admin: Client): Promise<string> {
  try {
    const { data } = await admin.from("company_settings").select("company_name").limit(1);
    const name = (data?.[0]?.company_name ?? "").trim();
    return name || EMAIL_SIGNATURE_FALLBACK;
  } catch {
    return EMAIL_SIGNATURE_FALLBACK;
  }
}

// ── The day's email count (owner, Nov 24: "Go on 4s suggestions") ──────────────────────────
//
// The email service lets a plan send only so many emails in 24 hours (100 on the free plan).
// The site keeps its own count (email_take / email_seen in the database). From four fifths of
// the limit, emails to staff about notices wait, so the rest is kept for customers: agreements,
// receipts, invoices, payment links. A notice that is not emailed is still in the bell and on
// the phone. The admins are told once at four fifths, and once when the service refuses.
//
// Nov 26, 2026 (the audit of Nov 25, fix 25):
//   - Only an email the service accepted counts. The count is taken before the send, as
//     before, and given back when the send fails (email_give_back): a service that refuses
//     every email no longer fills the day with emails nobody got.
//   - An email to somebody who has no bell (a customer, a task's outside person) is never
//     held: every call of sendEmail says who it is for.
//   - A staff email that waited is not a failure: nothing is written on the notice for it
//     (it used to sit under Recent failures on Admin, Reminders). It is counted on Setup, QR
//     pages, with the day's emails.

/** Who an email is for: one of us (a notice), or a customer. */
export type EmailKind = "staff" | "customer";

/**
 * What a staff notice's email answers when it waited because the day's count is nearly used.
 * It is not kept on the notice as an error (Nov 26): notify() leaves it out.
 */
export const EMAIL_HELD =
  "Not emailed: most of today's email limit is used, so emails to staff wait and the rest is kept for customers. The notice is in the bell.";
/** Said when the email service itself refuses because the day's limit is reached. */
export const EMAIL_DAY_FULL =
  "Not sent: the email service's limit for the day is reached. It can be sent again tomorrow.";

/** Notices that go to the bell and the phone only, never by email: they are about a limit. */
export const BELL_ONLY_KINDS: ReadonlySet<string> = new Set(["email_limit", "public_limit"]);

/** The notice the admins get about the day's email count. Pure. */
export function emailLimitNotice(level: "near" | "full", used: number, cap: number): Outgoing {
  const where = "The count is in Setup, QR pages.";
  return level === "near"
    ? {
        kind: "email_limit",
        title: `Email: ${used} of today's ${cap} are used`,
        body: `From now on, emails to staff about notices wait, so the rest is kept for customers. Every notice is still in the bell and on your phone. ${where}`,
        url: SETUP_QR_PATH,
      }
    : {
        kind: "email_limit",
        title: "Email has reached today's limit",
        body: `The email service refused an email because the day's limit of ${cap} is reached. Emails start again as the count drops over the next 24 hours. ${where}`,
        url: SETUP_QR_PATH,
      };
}

type LooseRpc = (
  fn: string,
  args?: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;
const looseRpc =
  (c: Client): LooseRpc =>
  (fn, args) =>
    (c as unknown as { rpc: LooseRpc }).rpc(fn, args);

/** Every admin: who is told about a limit. */
export async function adminIds(admin: Client): Promise<string[]> {
  const { data } = await admin.from("profiles").select("id").eq("role", "admin");
  return (data ?? []).map((p) => p.id);
}

async function tellEmailLimit(admin: Client, level: "near" | "full", used: number, cap: number) {
  try {
    const to = await adminIds(admin);
    if (to.length) await notify(to, emailLimitNotice(level, used, cap), admin);
  } catch (e) {
    console.error("Email limit: the admins were not told —", e);
  }
}

/**
 * One email through the email service, counted. `post` makes the call. Without the server's
 * own key (the preview, the tests) nothing is counted and the email simply goes. A count that
 * cannot be read, or cannot be given back, never stops an email.
 *
 * Only an email the service accepted stays counted (Nov 26). The count is taken first, so two
 * emails at once cannot both slip under the limit; a send that is refused, or never reaches the
 * service, gives its count back, and the "four fifths" notice to the admins goes only once the
 * email that reached it was accepted. The one refusal that stays counted is the service's own
 * "the day is full": its count is the higher one then, and ours is behind it.
 */
export async function countedEmail(
  kind: EmailKind,
  post: () => Promise<Response>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const admin = await adminOrNull();
  /** This email's own row in the count, to give back when it does not go. */
  let taken: number | null = null;
  /** The count reached four fifths with this email: said once it is accepted. */
  let near: { used: number; cap: number } | null = null;
  if (admin) {
    try {
      const { data, error } = await looseRpc(admin)("email_take", { p_kind: kind });
      if (error) console.error("Email count: not read —", error.message);
      const o = (data ?? {}) as Record<string, unknown>;
      if (!error && o["send"] === false) return { ok: false, error: EMAIL_HELD };
      if (!error) {
        const id = Number(o["id"]);
        taken = o["id"] != null && Number.isSafeInteger(id) && id > 0 ? id : null;
        if (o["alert"] === "near")
          near = { used: Number(o["used"]) || 0, cap: Number(o["cap"]) || 0 };
      }
    } catch (e) {
      console.error("Email count: not read —", e);
    }
    // A database from before Nov 26 names no row: nothing can be given back, so the admins are
    // told at once, as they were.
    if (near && taken == null) {
      await tellEmailLimit(admin, "near", near.used, near.cap);
      near = null;
    }
  }
  /** The email did not go: its count is given back, and the notice it would have set off. */
  const giveBack = async () => {
    if (!admin || taken == null) return;
    try {
      const { error } = await looseRpc(admin)("email_give_back", {
        p_id: taken,
        p_alerted: near != null,
      });
      if (error) console.error("Email count: a failed email stayed counted —", error.message);
    } catch (e) {
      console.error("Email count: a failed email stayed counted —", e);
    }
  };
  const tellNear = async () => {
    if (admin && near) await tellEmailLimit(admin, "near", near.used, near.cap);
  };
  try {
    const res = await post();
    const body = res.ok ? "" : await res.text().catch(() => "");
    const dayFull = res.status === 429 && /daily_quota/i.test(body);
    if (admin) {
      // The service's own count for the day, when it gives one (free plans do).
      const said = res.headers.get("x-resend-daily-quota");
      const used = said != null && /^\d+$/.test(said.trim()) ? Number(said.trim()) : null;
      if (used != null || dayFull) {
        try {
          const { data } = await looseRpc(admin)("email_seen", {
            p_used: used,
            p_refused: dayFull,
          });
          const o = (data ?? {}) as Record<string, unknown>;
          if (o["alert"] === "full")
            await tellEmailLimit(admin, "full", used ?? 0, Number(o["cap"]) || 0);
        } catch (e) {
          console.error("Email count: the service's answer was not kept —", e);
        }
      }
    }
    if (dayFull) {
      // The service says the day is used up: this one stays counted, as before.
      await tellNear();
      return { ok: false, error: EMAIL_DAY_FULL };
    }
    if (!res.ok) {
      await giveBack();
      return { ok: false, error: `Resend ${res.status}: ${body.slice(0, 300)}` };
    }
    await tellNear();
    return { ok: true };
  } catch (e) {
    await giveBack();
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /**
   * Who it is for (Nov 24). "staff" is a notice to one of us, who also has it in the bell:
   * those wait first. Anybody with no bell (a customer, a task's outside person) is
   * "customer" and is never held. Every call says which (Nov 26; a test reads them).
   */
  kind?: EmailKind;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const key = process.env["RESEND_API_KEY"];
  if (!key)
    return {
      ok: false,
      error:
        "Email is not set up yet: the RESEND_API_KEY secret is missing (Lovable Cloud › Secrets)",
    };
  return countedEmail(input.kind ?? "staff", () =>
    fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: fromAddress(),
        reply_to: replyToAddress(),
        to: [input.to],
        subject: input.subject,
        text: input.text,
        ...(input.html ? { html: input.html } : {}),
      }),
    }),
  );
}

/** The VAPID pair, generated on first use and kept in app_secrets. */
export async function vapidKeys(): Promise<{
  publicKey: string;
  privateKey: string;
}> {
  const admin = await adminOrNull();
  if (!admin)
    throw new Error(
      "Push needs the server key (SUPABASE_SERVICE_ROLE_KEY); it is set on the published app, not the preview",
    );
  const { data, error } = await admin
    .from("app_secrets")
    .select("key, value")
    .in("key", ["vapid_public", "vapid_private"]);
  if (error) throw new Error(error.message);
  const pub = data?.find((r) => r.key === "vapid_public")?.value;
  const priv = data?.find((r) => r.key === "vapid_private")?.value;
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  const fresh = await generateVapidKeys();
  const { error: upErr } = await admin.from("app_secrets").upsert([
    { key: "vapid_public", value: fresh.publicKey },
    { key: "vapid_private", value: fresh.privateKey },
  ]);
  if (upErr) throw new Error(upErr.message);
  return fresh;
}

export async function sendPush(
  sub: Pick<PushSubRow, "endpoint" | "p256dh" | "auth">,
  payload: { title: string; body?: string | null; url?: string | null; tag?: string },
): Promise<{ ok: true } | { ok: false; gone: boolean; error: string }> {
  try {
    const keys = await vapidKeys();
    const r = await sendWebPush(
      { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
      JSON.stringify({
        title: payload.title,
        body: payload.body ?? "",
        url: payload.url ? `${appUrl()}${payload.url}` : appUrl() || "/",
        // No shared tag (Nov 17): every notice went out tagged "bid-o-matic", and a notice with
        // the tag of one already on the screen REPLACES it without a sound or a banner (Android
        // and desktop browsers; the Notifications standard). A second notice was a silent swap.
        // Each notice now carries its own tag (pushTag), or none.
        ...(payload.tag ? { tag: payload.tag } : {}),
      }),
      { keys, subject: contactSubject(), ttlSeconds: 60 * 60 * 24 },
    );
    if (r.ok) return { ok: true };
    return { ok: false, gone: r.gone, error: r.error ?? `push service answered ${r.status}` };
  } catch (e) {
    return { ok: false, gone: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** One notice's own tag, from its inbox row: never shared, so a notice never replaces another. */
export const pushTag = (notificationId: number): string | undefined =>
  notificationId > 0 ? `jbk-${notificationId}` : undefined;

/** A reminder email's text: title, body, the link, and the company's name to sign it. */
export const emailText = (msg: Outgoing, link: string, signature: string) =>
  `${msg.title}\n\n${msg.body ?? ""}${link ? `\n\nOpen: ${link}` : ""}\n\n— ${signature}`;

/**
 * Write one inbox row per recipient and deliver it by email and push according to each
 * user's channels. Never throws for a delivery failure: the row records the error and the
 * admin screen shows it. Returns how many rows were written.
 *
 * Owner, Oct 13: a recipient who turned the notice's category off (Account › Notifications ›
 * Which notices you get; notice-categories.ts) is left out entirely — no inbox row, no email,
 * no push — so people who do not deal with those things do not see them. A notice with no
 * category (tasks, mentions, the test) reaches everyone asked. Lead notices are narrowed at the
 * source as well (leads.server.ts, lead_notice_user_ids); notify_leads is honoured here too.
 *
 * Owner, Nov 24 ("Option A"): under a switch that is on, a person can turn single notice types
 * off (Account › Choose which; notice-types.ts). One of those is left out entirely too. The
 * rule is takesNotice, the same one the inbox reads follow: this only ever leaves people out,
 * it never adds one. Before the migration is applied nobody has an off list, so nothing changes.
 */
export async function notify(userIds: string[], sent: Outgoing, sb: Client): Promise<number> {
  const requested = [...new Set(userIds.filter(Boolean))];
  if (!requested.length) return 0;
  // A link that is not a page of this site is dropped; the notice still goes out (audit, Nov 16,
  // fix 28). The database refuses a row with such a link (notifications_url_internal), so one
  // bad link on a follow-up used to fail its reminder on every pass, and the "not started"
  // warning to managers with it.
  const msg: Outgoing = { ...sent, url: notificationPath(sent.url) };
  const admin = await serverClient(sb);
  // Recipients' channels, category switches and the notice types each turned off: a SECURITY
  // DEFINER read (profiles RLS hides other users' rows).
  const { data: everyone, error } = await databaseRpc(admin)("notify_recipients", {
    ids: requested,
  });
  if (error) throw new Error(error.message);
  const people = (everyone ?? []).filter((p) => takesNotice(p, msg));
  const ids = people.map((p) => p.id);
  const inserts = people.map((p) => ({
    user_id: p.id,
    kind: msg.kind,
    title: msg.title,
    body: msg.body ?? null,
    url: msg.url ?? null,
    followup_id: msg.followup_id ?? null,
  }));
  if (!inserts.length) return 0;
  // Under RLS a user may insert another user's row but not read it back, so the ids come back
  // only with the service role; the delivery marks are skipped otherwise.
  let rows: { id: number; user_id: string }[] = [];
  if (hasServiceRole()) {
    const { data, error: insErr } = await admin
      .from("notifications")
      .insert(inserts)
      .select("id, user_id");
    if (insErr) throw new Error(insErr.message);
    rows = data ?? [];
  } else {
    const { error: insErr } = await admin.from("notifications").insert(inserts);
    if (insErr) throw new Error(insErr.message);
    rows = inserts.map((r) => ({ id: 0, user_id: r.user_id }));
  }
  const { data: subs } = await admin
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .in("user_id", ids)
    .is("failed_at", null);
  const link = msg.url ? `${appUrl()}${msg.url}` : "";
  // Email: only when it would arrive whole (emailConfigProblem; without RESEND_API_KEY sendEmail
  // records that, as before); the signature is read once.
  const emailProblem = emailConfigured() ? emailConfigProblem() : null;
  const wantsEmail = people.some((p) => p.notify_email);
  if (wantsEmail && emailProblem) logOncePerPass(emailProblem);
  const signature = wantsEmail && !emailProblem ? await emailSignature(admin) : "";
  for (const row of rows ?? []) {
    const p = people.find((x) => x.id === row.user_id);
    if (!p) continue;
    const patch: Database["public"]["Tables"]["notifications"]["Update"] = {};
    // A notice about a limit goes to the bell and the phone only (BELL_ONLY_KINDS).
    if (p.notify_email && !BELL_ONLY_KINDS.has(msg.kind)) {
      if (emailProblem) patch.email_error = emailProblem;
      else {
        const text = emailText(msg, link, signature);
        const r = await sendEmail({ to: p.email, subject: msg.title, text, kind: "staff" });
        if (r.ok) patch.email_sent_at = new Date().toISOString();
        // An email that waited for the day's count is not a failure (Nov 26): the notice is
        // in the bell and on the phone, and Admin › Reminders lists only what needs fixing.
        else if (r.error !== EMAIL_HELD) patch.email_error = r.error;
      }
    }
    if (p.notify_push) {
      const mine = (subs ?? []).filter((s) => s.user_id === p.id);
      // No device with push on is not a failure (owner, Oct 12, item 10b): nothing is recorded,
      // so Admin › Reminders' Recent failures lists real email / push errors only. (It used to
      // write "no device has push turned on" to push_error; the Oct 12 migration clears those.)
      let sent = 0;
      for (const s of mine) {
        const tag = pushTag(row.id);
        const r = await sendPush(s, {
          title: msg.title,
          body: msg.body ?? null,
          url: msg.url ?? null,
          ...(tag ? { tag } : {}),
        });
        if (r.ok) {
          sent++;
          await markPushDevice(admin, s.id, true);
        } else {
          if (r.gone) await markPushDevice(admin, s.id, false);
          patch.push_error = r.error;
        }
      }
      if (sent) {
        patch.push_sent_at = new Date().toISOString();
        patch.push_error = null;
      }
    }
    if (Object.keys(patch).length && row.id)
      await admin.from("notifications").update(patch).eq("id", row.id);
  }
  return rows.length;
}

export type FollowupRow = Database["public"]["Tables"]["crm_followups"]["Row"];
export interface DispatchResult {
  /** Follow-ups whose reminder was due (read at the start of the pass). */
  checked: number;
  /** Assignee reminders delivered (inbox row written). */
  reminded: number;
  /** Untouched-item escalations delivered. */
  escalated: number;
  /**
   * Steps that failed (claim, reminder or escalation); each is logged and recorded on its row. A
   * reminder or escalation that failed to send after its claim is put back (owner, Oct 12, item
   * 10a: `unclaimReminder`), so the next pass retries it.
   */
  failed: number;
  /** Due follow-ups or escalations another pass claimed first (the cron and a page load at once). */
  skipped: number;
  /**
   * Due opportunity follow-ups left alone because the opportunity waits on a step made from it
   * (Nov 26, the audit's 23). They are not among `checked`, and never fill the pass.
   */
  waiting: number;
  /**
   * Due past-due ticket reminders left alone because somebody worked on the ticket in the last
   * three working days (Dec 4, 2026, owner: "go on 1"; ticket-in-progress.ts). Never claimed, so
   * they go out on the first pass after three working days with no work. Not among `checked`.
   */
  inProgress: number;
}

/**
 * A read by a list of ids, 100 to a request (chunk-ids.ts: the ids ride in the request's
 * address, and a long list is refused). Nov 26, 2026 (the audit's 23): the reminder run's own
 * reads sent every id at once, so past a few hundred the read failed and its whole step was
 * skipped on every pass, with one line in the log. The first error is the answer: part of a
 * list is never handed on as the whole. No ids, no request.
 */
async function byIds<T>(
  ids: readonly string[],
  read: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const parts = await Promise.all(chunkIds([...new Set(ids)]).map((chunk) => read(chunk)));
  const bad = parts.find((r) => r.error);
  return { data: bad ? [] : parts.flatMap((r) => r.data ?? []), error: bad?.error ?? null };
}

/** How many due follow-ups one pass handles. */
export const DUE_PAGE = 200;
/**
 * The most pages of due follow-ups one pass reads to find `DUE_PAGE` that are not waiting:
 * 5,000 rows. Past that the pass handles what it has, and the log says it stopped.
 */
export const DUE_MAX_PAGES = 25;

/**
 * The due follow-ups this pass handles, oldest first, and how many were left alone because
 * their opportunity waits on a step (job-steps.ts).
 *
 * Nov 26, 2026 (the audit's 23): the pass read the 200 oldest due follow-ups and then skipped
 * the waiting ones. A waiting opportunity's reminder is never claimed, so it stays due and
 * stays among the oldest: every one took a place of the 200 on every pass, and with 200
 * waiting at once the pass read only those, skipped them all and reported nothing wrong. Now
 * the pass reads on, a page at a time, until it has 200 that are NOT waiting or the list ends.
 * The first page is the read the pass always made; a later page that cannot be read keeps the
 * pages before it, counts one failure and says so in the log.
 */
async function dueFollowups(admin: Client, now: Date, out: DispatchResult): Promise<FollowupRow[]> {
  const { openStepsFor } = await import("@/lib/job-steps.server");
  const due: FollowupRow[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < DUE_MAX_PAGES; page++) {
    const q = admin
      .from("crm_followups")
      .select("*")
      .eq("status", "open")
      .lte("next_remind_at", now.toISOString())
      .order("next_remind_at")
      .order("id");
    const { data, error } = await (page === 0
      ? q.limit(DUE_PAGE)
      : q.range(page * DUE_PAGE, (page + 1) * DUE_PAGE - 1));
    if (error) {
      if (page === 0) throw new Error(error.message);
      out.failed++;
      console.error(
        `Reminder pass: the due follow-ups after the first ${page * DUE_PAGE} could not be read (${error.message}). The pass goes on with the ${due.length} it has; the rest are read on the next pass.`,
      );
      return due;
    }
    const rows = (data ?? []).filter((f) => !seen.has(f.id));
    for (const f of rows) seen.add(f.id);
    // One job, one row (owner, Nov 25; job-steps.ts): an opportunity that waits on a step made
    // from it (its inspection, a repair, a draft bid, each with somebody on it) is not
    // reminded. It stays due and unclaimed: the pass after its last step is finished, it is an
    // opportunity like any other again.
    const waiting = await openStepsFor(
      admin,
      rows.filter((f) => f.kind === "opportunity").map((f) => f.item_id),
    );
    // In progress (Dec 4, 2026, owner: "go on 1"): a ticket past its day that somebody worked on
    // in the last three working days is not reminded. Unclaimed like a waiting opportunity, so
    // its reminder goes out the first pass after three working days with no work.
    const worked = await recentlyWorkedTickets(
      admin,
      rows.filter((f) => f.kind === "ticket" && officeDay(f.due_at) < officeDay(now)),
      now,
    );
    for (const f of rows) {
      if (f.kind === "opportunity" && waiting.has(f.item_id)) out.waiting++;
      else if (f.kind === "ticket" && worked.has(f.item_id)) out.inProgress++;
      else if (due.length < DUE_PAGE) due.push(f);
    }
    if ((data ?? []).length < DUE_PAGE || due.length >= DUE_PAGE) return due;
  }
  console.error(
    `Reminder pass: stopped reading after ${DUE_MAX_PAGES * DUE_PAGE} due follow-ups, ${out.waiting} of them waiting on a step. The pass goes on with the ${due.length} it has.`,
  );
  return due;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The tickets among these follow-ups worked on in the last three working days (the database's
 * ticket_last_work; ticket-in-progress.ts workedRecently). Best effort: a read that fails, or a
 * database without the function yet, is "no work known", and the reminders go out as before.
 */
async function recentlyWorkedTickets(
  admin: Client,
  rows: readonly FollowupRow[],
  now: Date,
): Promise<Set<string>> {
  const ids = [...new Set(rows.map((f) => f.item_id))];
  if (ids.length === 0) return new Set();
  const today = officeDay(now);
  const found = new Set<string>();
  for (const chunk of chunkIds(ids, LAST_WORK_CHUNK)) {
    try {
      const { data, error } = await databaseRpc(admin)("ticket_last_work", { p_ids: chunk });
      if (error) {
        console.error(
          `Reminder pass: the tickets' last work could not be read (${error.message}).`,
        );
        continue;
      }
      for (const w of data ?? []) if (workedRecently(w.at, today)) found.add(w.service_job_id);
    } catch (e) {
      console.error(`Reminder pass: the tickets' last work could not be read (${errText(e)}).`);
    }
  }
  return found;
}

/** PostgREST's "function not in the schema cache" (a migration not applied yet). */
const isMissingRpc = (e: { code?: string; message?: string }) =>
  e.code === "PGRST202" || /Could not find the function/i.test(e.message ?? "");

/**
 * The sender's stamp on a device row: "sent just now" (ok) or "this device is gone" (not ok).
 * Through push_subscription_mark (20261113140000), which changes those two columns and nothing
 * else: the sender used to UPDATE the row itself under a rule that let any office user rewrite
 * any person's device, endpoint and keys included (owner, Nov 13). Before that migration is
 * applied the function is missing and the old direct write runs; after it, that write can only
 * reach the signed-in person's own rows (or any row with the server key).
 */
async function markPushDevice(admin: Client, id: number, ok: boolean): Promise<void> {
  const r = await rawRpc(admin, "push_subscription_mark", { p_id: id, p_ok: ok });
  if (!r.error || !isMissingRpc(r.error)) return;
  const at = new Date().toISOString();
  await admin
    .from("push_subscriptions")
    .update(ok ? { last_used_at: at } : { failed_at: at })
    .eq("id", id);
}

/**
 * An rpc the generated types do not list yet (the Oct 12 migration's functions; the types file's
 * Functions block is another agent's to regenerate). The call is the same PostgREST call.
 */
const rawRpc = (
  sb: Client,
  fn: string,
  args?: Record<string, unknown>,
): Promise<{ data: unknown; error: { code?: string; message: string } | null }> =>
  (
    sb as unknown as {
      rpc: (
        fn: string,
        args?: Record<string, unknown>,
      ) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
    }
  ).rpc(fn, args);

/**
 * Claim a due reminder (see dispatchDueReminders): `won` when this pass got it, with `next` the
 * next_remind_at the claim wrote when this code wrote it (the direct update), or null when the
 * database function did (it uses its own clock). Through followup_claim_reminder when the pass
 * runs as a signed-in user (it refuses the follow-up's own assignee: false, and another pass
 * sends it); a direct conditional update with the service key, or before
 * 20261002140000_followup_guard.sql is applied.
 *
 * A ticket's next reminder is the working-day rule's (owner, Nov 13; lib/ticket-reminders.ts):
 * this writes it, and the database's trigger (crm_followups_ticket_next, 20261113120000) sets
 * the same on every claim. `next` is what the row holds after the claim, as the database
 * answered it, so a failed send puts back exactly that row.
 */
async function claimReminder(
  admin: Client,
  f: FollowupRow,
  now: Date,
  viaRpc: boolean,
  ctx: AlertContext,
): Promise<{ won: boolean; next: string | null }> {
  if (viaRpc) {
    const r = await admin.rpc("followup_claim_reminder", {
      p_id: f.id,
      p_expected: f.next_remind_at,
    });
    if (!r.error) return { won: r.data === true, next: null };
    if (!isMissingRpc(r.error)) throw new Error(r.error.message);
  }
  // Every kind counts working days (owner, Nov 18): a ticket and an opportunity by the one rule
  // (the cadence, the notice, the date, then the past-due pace), the review timer every N
  // working days at 8:00. The numbers are the settings as they are now, not the ones the timer
  // started with, so a change on the page takes effect at the next reminder.
  const today = officeDay(now);
  const next =
    f.kind === "ticket"
      ? ticketNextRemindAt(f.due_at, today, ctx.ticket, ctx.every.ticket)
      : f.kind === "opportunity"
        ? ticketNextRemindAt(f.due_at, today, ctx.opportunity, ctx.every.opportunity)
        : dayMorning(addWorkingDays(today, ctx.numbers.ticket_review_every_days));
  const { data: won, error } = await admin
    .from("crm_followups")
    .update({
      next_remind_at: next,
      reminders_sent: f.reminders_sent + 1,
      last_reminded_at: now.toISOString(),
    })
    .eq("id", f.id)
    .eq("status", "open")
    .eq("next_remind_at", f.next_remind_at)
    .select("id, next_remind_at");
  if (error) throw new Error(error.message);
  return { won: !!won?.length, next: won?.[0]?.next_remind_at ?? next };
}

/**
 * Put a claimed reminder back after its send failed (owner, Oct 12, item 10a), so the next pass
 * retries it instead of waiting every_days: next_remind_at, reminders_sent and last_reminded_at
 * return to what the pass read — only where the row still holds what the claim wrote (the
 * claim's own optimistic lock, the other way round), so a reminder another pass or a hand-made
 * change has moved since is left alone. Through followup_unclaim_reminder when the pass runs as
 * a signed-in user (the database refuses their direct write of the reminder fields); the direct
 * conditional update with the service key. Never throws: a restore that could not be made is
 * logged, and the reminder waits for its next turn, as before.
 */
async function unclaimReminder(
  admin: Client,
  f: FollowupRow,
  claimedNext: string | null,
  viaRpc: boolean,
): Promise<boolean> {
  try {
    let expected = claimedNext;
    if (expected === null) {
      // The database function set next_remind_at by its own clock: read what it wrote. Only a
      // row still carrying this pass's claim (reminders_sent one up) is put back.
      const { data: cur, error } = await admin
        .from("crm_followups")
        .select("next_remind_at, reminders_sent, status")
        .eq("id", f.id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!cur || cur.status !== "open" || cur.reminders_sent !== f.reminders_sent + 1)
        return false;
      expected = cur.next_remind_at;
    }
    if (viaRpc) {
      const r = await rawRpc(admin, "followup_unclaim_reminder", {
        p_id: f.id,
        p_expected: expected,
        p_next: f.next_remind_at,
        p_sent: f.reminders_sent,
        p_last: f.last_reminded_at,
      });
      if (!r.error) return r.data === true;
      if (!isMissingRpc(r.error)) throw new Error(r.error.message);
      // Before the Oct 12 migration: the direct write below (refused for a signed-in user by
      // the follow-up guard, which is then logged).
    }
    const { data: back, error } = await admin
      .from("crm_followups")
      .update({
        next_remind_at: f.next_remind_at,
        reminders_sent: f.reminders_sent,
        last_reminded_at: f.last_reminded_at,
      })
      .eq("id", f.id)
      .eq("status", "open")
      .eq("next_remind_at", expected)
      .select("id");
    if (error) throw new Error(error.message);
    return !!back?.length;
  } catch (e) {
    console.error(
      `Reminder pass: follow-up ${f.id} (${f.title}) failed to send and could not be put back for a retry — ${errText(e)}`,
    );
    return false;
  }
}

/**
 * Record a failed step on the follow-up (dispatch_errors / last_dispatch_error, migration
 * 20261002090000) and in the server log. Never throws: before that migration is applied the
 * columns are missing and only the log line remains.
 */
async function recordFailure(admin: Client, f: FollowupRow, step: string, e: unknown) {
  const message = `${step}: ${errText(e)}`;
  console.error(`Reminder pass: follow-up ${f.id} (${f.title}) failed at ${message}`);
  try {
    const { error } = await admin
      .from("crm_followups")
      .update({
        dispatch_errors: (f.dispatch_errors ?? 0) + 1,
        last_dispatch_error: message.slice(0, 1000),
        last_dispatch_error_at: new Date().toISOString(),
      })
      .eq("id", f.id);
    if (error) throw new Error(error.message);
  } catch (e2) {
    console.error(`Reminder pass: could not record the failure on follow-up ${f.id}`, e2);
  }
}

/**
 * Fire every due follow-up reminder: one inbox row (+ email / push) per open follow-up whose
 * next_remind_at has passed, and push its next reminder out by every_days. Then escalate the
 * untouched work (escalateUntouched below), on its own clock. Runs from the cron route and,
 * throttled, from the app (followups.functions.ts dispatchRemindersIfDue). Returns what it did.
 *
 * Each follow-up is CLAIMED before anything is sent: one conditional update moves
 * next_remind_at on (and stamps last_reminded_at / reminders_sent) only where it still holds the
 * value this pass read. Two passes at once (the cron and an office user's page load) both read
 * the item, but only one update matches; the other affects no row and sends nothing. If a send
 * then fails the claim is put back (unclaimReminder; owner, Oct 12, item 10a) — only where the
 * row still holds what the claim wrote — the failure is recorded on the row and logged, and the
 * next pass retries it. A reminder is never sent twice for one claim, and an escalation failure
 * cannot make the assignee hear the same reminder twice (the escalation has its own claim).
 *
 * Each follow-up is handled on its own: an error on one is recorded and the pass goes on.
 *
 * Tickets (owner, Nov 13): reminded before the date as well — a cadence, a notice the working
 * day before and the date itself — and on working days only (lib/ticket-reminders.ts has the
 * rule and the words). A ticket reminder that comes due on a Saturday or Sunday waits for
 * Monday unless that day is the ticket's own date. Opportunities and the review timer: as before.
 */
export async function dispatchDueReminders(sb: Client): Promise<DispatchResult> {
  const admin = await serverClient(sb);
  const now = new Date();
  // A configuration problem is logged once per pass (emailConfigProblem).
  loggedThisPass = new Set();
  // Without the service key (the preview) the pass runs as the signed-in office user, whom the
  // database no longer lets move next_remind_at directly (20261002140000_followup_guard.sql):
  // the claim goes through followup_claim_reminder, which makes the same conditional update.
  const claimViaRpc = !hasServiceRole();
  // The day boxes and who each line tells (owner, Nov 18; alert-rules.ts), read once.
  const ctx = await loadAlertContext(admin);
  const today = officeDay(now);
  // No reminder goes out before 8:00 in the office (owner, Nov 18, of the audit). Every timer's
  // next reminder is set for 8:00, but one that waited over a weekend, or came due overnight,
  // was sent on the day's first run at 7. Before 8:00 the pass reads no reminders and claims
  // none; the 8:00 run sends them.
  const out: DispatchResult = {
    checked: 0,
    reminded: 0,
    escalated: 0,
    failed: 0,
    skipped: 0,
    waiting: 0,
    inProgress: 0,
  };
  // The due follow-ups that are not waiting on a step (dueFollowups; the waiting ones are
  // counted in out.waiting and never take a place among the 200).
  const due = morningReached(now) ? await dueFollowups(admin, now, out) : [];
  out.checked = due.length;
  const { tellLateSteps } = await import("@/lib/job-steps.server");
  for (const f of due) {
    // Nothing is sent on a Saturday or Sunday, except a ticket's or an opportunity's reminder on
    // its own date (reminderWaits): it stays due, unclaimed, and goes on Monday's first pass.
    const dueDay = officeDay(f.due_at);
    if (reminderWaits(f.kind, dueDay, today)) continue;
    // 1. Claim (see above). Lost to another pass: skip. Could not claim: record, skip.
    let claimedNext: string | null = null;
    try {
      const claim = await claimReminder(admin, f, now, claimViaRpc, ctx);
      if (!claim.won) {
        out.skipped++;
        continue;
      }
      claimedNext = claim.next;
    } catch (e) {
      out.failed++;
      await recordFailure(admin, f, "claim", e);
      continue;
    }

    // 2. The reminder, to everyone its line lists (alert-rules.ts reminderKey: Coming up on or
    // before the date, Past due after it, Done waiting for the review timer). The first one
    // after a hold ends reads "Back from hold" with the reason (owner, Oct 9: a hold ends
    // loudly); `f` is the row as read, before the claim stamped last_reminded_at.
    const back =
      f.snoozed_until && f.hold_reason && firstReminderAfterHold(f, now)
        ? backFromHoldNotice({
            title: f.title,
            snoozed_until: f.snoozed_until,
            hold_reason: f.hold_reason,
          })
        : null;
    // The words name the weekday and count working days (ticketReminderNotice): the cadence
    // before the date, the notice, the date itself, and after it. One rule for a ticket and an
    // opportunity; the review timer says how long the ticket has waited.
    const words = back
      ? back
      : f.kind === "ticket"
        ? ticketReminderNotice({ ...f, every_days: ctx.every.ticket }, now, ctx.ticket)
        : f.kind === "opportunity"
          ? ticketReminderNotice({ ...f, every_days: ctx.every.opportunity }, now, ctx.opportunity)
          : reviewReminderNotice({
              title: f.title,
              since: officeDay(f.created_at),
              today,
              remindersSent: f.reminders_sent,
              every: ctx.numbers.ticket_review_every_days,
            });
    try {
      const listed = recipientsFor(ctx, reminderKey(f.kind, dueDay, today), f.assignee_id);
      const to = await notToldToday(admin, listed, f.url, now);
      const mine = to.filter((id) => id === f.assignee_id);
      const others = to.filter((id) => id !== f.assignee_id);
      const sent = { kind: "followup", title: words.title, url: f.url, followup_id: f.id };
      if (mine.length) await notify(mine, { ...sent, body: words.body }, admin);
      // Someone else's work: the reminder says whose.
      if (others.length) {
        const whose = personName(ctx, f.assignee_id);
        const body = whose ? `${words.body} Assigned to ${whose}.` : words.body;
        await notify(others, { ...sent, body }, admin);
      }
      if (to.length) out.reminded++;
    } catch (e) {
      // The send failed after the claim: put the reminder back so the next pass retries it
      // (owner, Oct 12, item 10a), record the failure, count it.
      out.failed++;
      await unclaimReminder(admin, f, claimedNext, claimViaRpc);
      await recordFailure(admin, f, "reminder", e);
    }
  }

  // 3. Untouched work, on its own clock (never stops the reminders above or the stamp below).
  try {
    await escalateUntouched(admin, now, out, ctx);
  } catch (e) {
    out.failed++;
    console.error("Reminder pass: the escalation step failed —", errText(e));
  }

  // 4. Work with nobody on it (owner, Nov 18: "nobody on it should send alerts too").
  try {
    await alertUnassigned(admin, now, out, ctx);
  } catch (e) {
    out.failed++;
    console.error("Reminder pass: the nobody-on-it step failed —", errText(e));
  }

  // 5. A step that has run late tells the person whose opportunity waits on it: the first
  // working day after its date, and again every third working day while it is still late
  // (job-steps.ts lateTellDue). The late step is the one overdue row, and they still hear of
  // it. It has a claim of its own (step_late_marks), which only the server's key can write, so
  // a pass without the key sends none, as with the nobody-on-it alerts. It is not held back by
  // another notice about the same opportunity that day (it was, through notToldToday).
  try {
    if (hasServiceRole() && morningReached(now)) {
      const late = await tellLateSteps(
        admin,
        now,
        (id) => personName(ctx, id),
        recipientsFor(ctx, "opportunity.nobody", null),
      );
      out.escalated += late.told;
      out.failed += late.failed;
    }
  } catch (e) {
    out.failed++;
    console.error("Reminder pass: the late-step step failed —", errText(e));
  }

  // SECURITY DEFINER stamp (it arms the app's ten-minute throttle): the pass may run as an
  // office user who cannot edit settings, or as the service role (20261002090000). Since Oct 12
  // the stamp also keeps how many sends failed on this pass (crm_settings.last_dispatch_failed;
  // Admin › Reminders says "N reminders failed to send on the last pass — they retry on the next
  // pass"); before that migration is applied, the plain stamp.
  const stamped = await rawRpc(admin, "stamp_dispatch_result", { p_failed: out.failed });
  const stampErr =
    stamped.error && isMissingRpc(stamped.error)
      ? (await admin.rpc("stamp_dispatch")).error
      : stamped.error;
  if (stampErr)
    console.error("Reminder pass: could not stamp last_dispatch_at —", stampErr.message);
  return out;
}

type UntouchedItem = Database["public"]["Functions"]["crm_untouched"]["Returns"][number];
/** Working days an item has sat since it was assigned (0 when the stamp is missing). */
const workingDaysSince = (u: UntouchedItem, today: string) =>
  u.assigned_at ? workingDaysBetween(officeDay(u.assigned_at), today) : 0;

/**
 * The untouched-work escalation (owner, Sep 28; on its own clock since the Oct 2 audit). An item
 * crm_untouched() returns (assigned, no contact logged, not started) that has sat past its
 * limit (ticket_untouched_days / opportunity_untouched_days) is escalated to the admins (when
 * escalate_to_admins is on) and the "also escalate to" people, minus its assignee: on the first
 * pass past the limit, then again every ticket_every_days / opportunity_every_days until someone
 * logs a contact or starts it (it then leaves crm_untouched()). It used to ride on the item's
 * own follow-up reminder, so the first escalation waited for that reminder (day 4 with a 2-day
 * limit and reminders at day 1, then every 3).
 *
 * The item's escalated_at (migration 20261002110000) records the last escalation; the pass
 * CLAIMS it before sending, with one conditional update that only matches while escalated_at
 * still holds the value this pass read, so two passes at once (the cron and a page load)
 * escalate once. As with the reminders, a send that fails after the claim puts escalated_at back
 * to what this pass read (only where the row still carries this pass's stamp; owner, Oct 12,
 * item 10a), is recorded (on the item's open follow-up, if any, and in the log), and the next
 * pass escalates again. A re-assignment clears escalated_at (the stamp_assigned triggers).
 *
 * An item whose follow-up is on hold (snoozed_until ahead; owner, Oct 9) is skipped: someone
 * decided it waits, with a reason on the record, so it is not "untouched".
 *
 * A TICKET is untouched in a new sense since Nov 13 (owner: "give it the new meaning for
 * untouched tickets"): its date has passed, it is still assigned, and nobody has started it.
 * crm_untouched() returns a ticket only once it is ticket_untouched_days WORKING days past its
 * date (20261113120000), so every ticket it returns is past the limit; the repeat counts
 * ticket_every_days working days, and nothing about a ticket is sent on a Saturday or Sunday
 * (ticketEscalationDue). The words are ticketUntouchedNotice's. Opportunities: as before.
 *
 * Each item is handled on its own: an error on one is recorded and the pass goes on.
 */
async function escalateUntouched(
  admin: Client,
  now: Date,
  out: DispatchResult,
  ctx: AlertContext,
): Promise<void> {
  // What is untouched. The lookup failing means no escalations this pass, and nothing else (the
  // reminders have gone; the stamp follows). Who hears is each type's own "Not started" list
  // (owner, Nov 18; it was one list for both, escalation_recipients()).
  let untouched: UntouchedItem[];
  try {
    const u = await admin.rpc("crm_untouched");
    if (u.error) throw new Error(u.error.message);
    untouched = u.data ?? [];
  } catch (e) {
    console.error("Reminder pass: no escalations this pass —", errText(e));
    return;
  }
  // Not before 8:00 in the office, like every other reminder (Nov 18: the day's first pass is at
  // 7, and this step is counted by the day).
  if (!morningReached(now)) return;
  // A ticket crm_untouched() returns is already past its limit (the database counts the working
  // days); an opportunity is graded here, in working days from the day it was assigned.
  const today = officeDay(now);
  const overLimit = untouched.filter(
    (u) => u.kind === "ticket" || workingDaysSince(u, today) >= ctx.untouched.opportunity,
  );
  // An opportunity that waits on a step made from it is not "not started" (Nov 25;
  // job-steps.ts): somebody is on the step, and the step has its own clock.
  const { openStepsFor } = await import("@/lib/job-steps.server");
  const waiting = await openStepsFor(
    admin,
    overLimit.filter((u) => u.kind === "opportunity").map((u) => u.item_id),
  );
  const past = overLimit.filter((u) => !(u.kind === "opportunity" && waiting.has(u.item_id)));
  if (!past.length) return;

  // How often each kind repeats, when each item was last escalated, and its open follow-up (for
  // the link and to record a failure).
  const ids = (kind: string) => past.filter((u) => u.kind === kind).map((u) => u.item_id);
  // 100 ids to a request (byIds; Nov 26, the audit's 23).
  const [jobs, opps, fus] = await Promise.all([
    byIds(ids("ticket"), (chunk) =>
      admin
        .from("service_jobs")
        .select("id, escalated_at, scheduled_date, assigned_at")
        .in("id", chunk),
    ),
    byIds(ids("opportunity"), (chunk) =>
      admin.from("crm_opportunities").select("id, escalated_at").in("id", chunk),
    ),
    byIds(
      past.map((u) => u.item_id),
      (chunk) => admin.from("crm_followups").select("*").eq("status", "open").in("item_id", chunk),
    ),
  ]);
  const readErr = jobs.error ?? opps.error;
  if (readErr) {
    console.error("Reminder pass: no escalations this pass —", readErr.message);
    return;
  }
  // The repeat is each type's Past due pace.
  const every = ctx.every;
  const lastAt = new Map<string, string | null>();
  const jobOf = new Map<string, { scheduled_date: string | null; assigned_at: string | null }>();
  for (const j of jobs.data ?? []) {
    lastAt.set(`ticket:${j.id}`, j.escalated_at ?? null);
    jobOf.set(j.id, { scheduled_date: j.scheduled_date, assigned_at: j.assigned_at });
  }
  for (const o of opps.data ?? []) lastAt.set(`opportunity:${o.id}`, o.escalated_at ?? null);
  const followupOf = new Map<string, FollowupRow>();
  for (const f of (fus.data ?? []) as FollowupRow[]) followupOf.set(`${f.kind}:${f.item_id}`, f);

  for (const u of past) {
    const key = `${u.kind}:${u.item_id}`;
    // Gone, or not readable by this pass: the cron's service role reads everything.
    if (!lastAt.has(key)) continue;
    const prev = lastAt.get(key) ?? null;
    const everyDays = u.kind === "opportunity" ? every.opportunity : every.ticket;
    // Working days since the last escalation, never on a weekend (both kinds since Nov 18; an
    // opportunity counted calendar days). A ticket only with the date it is past (none: the
    // database is older than this code, and nothing is sent).
    const ticketDate = u.kind === "ticket" ? (jobOf.get(u.item_id)?.scheduled_date ?? null) : null;
    if (u.kind === "ticket" && !ticketDate) continue;
    if (!ticketEscalationDue(prev, today, everyDays)) continue;
    const f = followupOf.get(key);
    // The people on this type's Not started line; the person on the work only when the line
    // names them. Nobody listed: the line is off, and nothing is claimed.
    const listed = watchersFor(
      ctx,
      u.kind === "opportunity" ? "opportunity.not_started" : "ticket.not_started",
      u.assignee_id,
    );
    const recipients = await notToldToday(admin, listed, f?.url ?? u.url, now);
    if (!recipients.length) continue;
    // On hold: it waits on purpose (lib/followup-holds.ts isHeldAt); not escalated.
    if (isHeldAt(f, now)) continue;
    const record = async (step: string, e: unknown) => {
      if (f) await recordFailure(admin, f, step, e);
      else console.error(`Reminder pass: ${key} (${u.title}) failed at ${step}: ${errText(e)}`);
    };

    // 1. Claim: escalated_at moves to now only where it still holds what this pass read.
    try {
      const table = u.kind === "opportunity" ? "crm_opportunities" : "service_jobs";
      const claim = admin
        .from(table)
        .update({ escalated_at: now.toISOString() })
        .eq("id", u.item_id);
      const { data: won, error: claimErr } = await (
        prev ? claim.eq("escalated_at", prev) : claim.is("escalated_at", null)
      ).select("id");
      if (claimErr) throw new Error(claimErr.message);
      if (!won?.length) {
        out.skipped++;
        continue;
      }
    } catch (e) {
      out.failed++;
      await record("escalation claim", e);
      continue;
    }

    // 2. The escalation (the message is the Sep 28 one; a ticket's says its date and counts
    // working days, Nov 13).
    const words = ticketDate
      ? ticketUntouchedNotice(
          u,
          ticketDate,
          jobOf.get(u.item_id)?.assigned_at ?? u.assigned_at,
          today,
        )
      : opportunityUntouchedNotice({
          title: u.title,
          assigneeName: u.assignee_name,
          days: workingDaysSince(u, today),
          limit: ctx.untouched.opportunity,
        });
    try {
      await notify(
        recipients,
        {
          kind: "untouched",
          title: words.title,
          body: words.body,
          url: f?.url ?? u.url,
          followup_id: f?.id ?? null,
        },
        admin,
      );
      out.escalated++;
    } catch (e) {
      out.failed++;
      // The send failed after the claim: escalated_at goes back to what this pass read, only
      // where it still holds this pass's stamp, so the next pass escalates again (Oct 12, 10a).
      try {
        const table = u.kind === "opportunity" ? "crm_opportunities" : "service_jobs";
        const { error: backErr } = await admin
          .from(table)
          .update({ escalated_at: prev })
          .eq("id", u.item_id)
          .eq("escalated_at", now.toISOString());
        if (backErr) throw new Error(backErr.message);
      } catch (e2) {
        console.error(
          `Reminder pass: ${key} (${u.title}) failed to escalate and could not be put back for a retry — ${errText(e2)}`,
        );
      }
      await record("escalation", e);
    }
  }
}

/** The nobody-on-it marks are read this many at a time, to their end. */
const MARK_PAGE = 1000;
const MARK_MAX_PAGES = 50;

/**
 * Work with nobody on it (owner, Nov 18: "nobody on it should send alerts too"). Until then an
 * unassigned ticket or opportunity only turned red on Work Overview; nobody was told.
 *
 * unassigned_marks holds, for each ticket and opportunity with nobody on it, when it was left
 * that way and when the last alert went (the database keeps it: 20261118120000). An item still
 * open with nobody on it is alerted once its type's first limit has passed, then again at its
 * repeat pace, to the people on its "Nobody on it" line (alert-rules.ts nobodyAlertDue), never
 * on a Saturday or Sunday and never before 8:00 in the office.
 *
 * Claimed like every other alert: one conditional update moves alerted_at only where it still
 * holds what this pass read, so two passes at once alert once; a send that fails puts it back.
 * Only the scheduled job and the published app can write the marks (the server key), so a pass
 * without it sends none.
 */
async function alertUnassigned(
  admin: Client,
  now: Date,
  out: DispatchResult,
  ctx: AlertContext,
): Promise<void> {
  if (!hasServiceRole() || !morningReached(now)) return;
  const today = officeDay(now);
  // Every mark, a page at a time in the order of its key (Nov 26, the audit's 23: one read
  // with no order stopped at 1,000 rows, and a mark outlives a finished item, so the table
  // only grows). A page that fails after the first keeps the pages before it.
  type Mark = { kind: string; item_id: string; since: string; alerted_at: string | null };
  const marks: Mark[] = [];
  for (let page = 0; page < MARK_MAX_PAGES; page++) {
    const q = admin
      .from("unassigned_marks")
      .select("kind, item_id, since, alerted_at")
      .order("kind")
      .order("item_id");
    const { data, error } = await (page === 0
      ? q.limit(MARK_PAGE)
      : q.range(page * MARK_PAGE, (page + 1) * MARK_PAGE - 1));
    if (error) {
      // Before 20261118120000 is applied there is no such table: nothing to alert.
      console.error(
        marks.length
          ? `Reminder pass: the nobody-on-it marks after the first ${marks.length} could not be read (${error.message}). Those are checked on the next pass.`
          : `Reminder pass: no nobody-on-it alerts this pass — ${error.message}`,
      );
      if (!marks.length) return;
      out.failed++;
      break;
    }
    marks.push(...(data ?? []));
    if ((data ?? []).length < MARK_PAGE) break;
  }
  const due = marks.filter((m) =>
    nobodyAlertDue({
      since: officeDay(m.since),
      last: m.alerted_at ? officeDay(m.alerted_at) : null,
      today,
      after: m.kind === "opportunity" ? ctx.nobodyAfter.opportunity : ctx.nobodyAfter.ticket,
      every:
        m.kind === "opportunity"
          ? ctx.numbers.opportunity_unassigned_every_days
          : ctx.numbers.ticket_unassigned_every_days,
    }),
  );
  if (!due.length) return;
  const idsOf = (kind: string) => due.filter((m) => m.kind === kind).map((m) => m.item_id);
  // Only what is still open with nobody on it (a mark outlives a deleted or finished item).
  // 100 ids to a request (byIds; Nov 26, the audit's 23): the marks of finished items stay,
  // so this list only grows, and one request with all of them would be refused.
  const [jobs, opps] = await Promise.all([
    byIds(idsOf("ticket"), (chunk) =>
      admin
        .from("service_jobs")
        .select("id, number, customer_name, description, scheduled_date")
        .in("id", chunk)
        .is("technician_id", null)
        .is("deleted_at", null)
        .in("stage", ["open", "scheduled"]),
    ),
    byIds(idsOf("opportunity"), (chunk) =>
      admin
        .from("crm_opportunities")
        .select("id, title, expected_close, status")
        .in("id", chunk)
        .is("assignee_id", null)
        .is("deleted_at", null),
    ),
  ]);
  const readErr = jobs.error ?? opps.error;
  if (readErr) {
    console.error("Reminder pass: no nobody-on-it alerts this pass —", readErr.message);
    return;
  }
  // One answer everywhere (Nov 26, the audit's 24; job-steps.ts): an opportunity with nobody
  // on it that waits on a step somebody has is not alerted as "nobody is on it". The step is
  // the row, and its late notice goes to these same people (tellLateSteps). When the step is
  // finished it is "nobody is on it" again, as before.
  const { openStepsFor } = await import("@/lib/job-steps.server");
  const waitingOpps = await openStepsFor(
    admin,
    (opps.data ?? []).map((o) => o.id),
  );
  const items = new Map<string, { title: string; url: string; date: string | null }>();
  for (const j of jobs.data ?? [])
    items.set(`ticket:${j.id}`, {
      title: `Ticket #${j.number} ${j.customer_name}${j.description ? ` — ${j.description}` : ""}`,
      url: `/service?id=${j.id}`,
      date: j.scheduled_date,
    });
  for (const o of opps.data ?? []) {
    if (["won", "lost", "no_response"].includes(o.status)) continue;
    if (waitingOpps.has(o.id)) continue;
    items.set(`opportunity:${o.id}`, {
      title: o.title,
      url: `/opportunities?id=${o.id}`,
      date: o.expected_close,
    });
  }
  for (const m of due) {
    const item = items.get(`${m.kind}:${m.item_id}`);
    if (!item) continue;
    const type = m.kind === "opportunity" ? "opportunity" : "ticket";
    const listed = recipientsFor(ctx, `${type}.nobody`, null);
    const to = await notToldToday(admin, listed, item.url, now);
    if (!to.length) continue;
    const stamp = now.toISOString();
    // 1. Claim.
    try {
      const claim = admin
        .from("unassigned_marks")
        .update({ alerted_at: stamp })
        .eq("kind", m.kind)
        .eq("item_id", m.item_id);
      const { data: won, error: claimErr } = await (
        m.alerted_at ? claim.eq("alerted_at", m.alerted_at) : claim.is("alerted_at", null)
      ).select("item_id");
      if (claimErr) throw new Error(claimErr.message);
      if (!won?.length) {
        out.skipped++;
        continue;
      }
    } catch (e) {
      out.failed++;
      console.error(`Reminder pass: nobody-on-it claim failed for ${item.title}: ${errText(e)}`);
      continue;
    }
    // 2. The alert.
    const words = nobodyNotice({
      type,
      title: item.title,
      since: officeDay(m.since),
      today,
      dateText: item.date ? shortDay(item.date) : null,
    });
    try {
      await notify(
        to,
        { kind: `${type}_unassigned`, title: words.title, body: words.body, url: item.url },
        admin,
      );
      out.escalated++;
    } catch (e) {
      out.failed++;
      console.error(`Reminder pass: nobody-on-it alert failed for ${item.title}: ${errText(e)}`);
      try {
        await admin
          .from("unassigned_marks")
          .update({ alerted_at: m.alerted_at })
          .eq("kind", m.kind)
          .eq("item_id", m.item_id)
          .eq("alerted_at", stamp);
      } catch (e2) {
        console.error(
          `Reminder pass: ${item.title} could not be put back for a retry — ${errText(e2)}`,
        );
      }
    }
  }
}
