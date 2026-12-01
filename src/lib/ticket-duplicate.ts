/**
 * The same ticket made twice (owner, Dec 1, 2026: "if someone makes the same ticket for the same
 * property within 24 hours we need a popup that says are you sure so we dont duplicate tickets
 * unintentionally.").
 *
 * The rule, in one place, with the words the popup and the ticket's activity say. No I/O here:
 * the lookup is beside the server code (ticket-duplicate.server.ts) and the popup is one
 * component (components/service/ticket-duplicate-dialog.tsx), both used by every path where a
 * person makes a ticket.
 *
 *   - "The same ticket" is the same type (repair, warranty, inspection, other) at the same
 *     property, not deleted, made in the last 24 hours. Any stage counts. A ticket the site made
 *     itself for a Roof Care plan's inspection counts as one that is already there.
 *   - A ticket with no property: the same customer, the same type, and also no property.
 *   - No customer and no property: never asked.
 *   - Only a NEW ticket a person makes is asked. Saving a ticket that exists never asks, and the
 *     tickets the database makes for a Roof Care plan are not asked.
 *
 * Asked, never refused: the server makes nothing and answers with what it found, the screen
 * shows the popup, and "Make it anyway" sends the same request again with `confirm_duplicate`.
 * The choice is then one line in the new ticket's activity.
 */
import { localYmd, TASK_TZ } from "@/lib/tasks";

/** "Within 24 hours": a ticket made exactly 24 hours ago still counts, a moment older does not. */
export const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** The popup and the activity line name this many tickets, then "and N more". */
export const DUPLICATE_SHOWN = 3;

/** The ticket about to be made: what the rule reads of it. */
export type NewTicketLike = {
  service_type: string;
  account_id?: string | null;
  site_id?: string | null;
};

/** A ticket on file: what the rule reads of it. */
export type TicketOnFile = {
  id: string;
  number: number;
  service_type: string;
  account_id: string | null;
  site_id: string | null;
  created_at: string;
  deleted_at: string | null;
  /** Set on an inspection the site made itself for a Roof Care plan. */
  roof_care_visit_id?: string | null;
};

/** Where the two tickets meet: at a property, or at a customer with no property on either. */
export type DuplicateScope =
  { by: "property"; site_id: string } | { by: "customer"; account_id: string };

/**
 * What a new ticket is compared by: its property; with no property, its customer; with neither,
 * nothing (never asked).
 */
export function duplicateScope(next: NewTicketLike): DuplicateScope | null {
  if (next.site_id) return { by: "property", site_id: next.site_id };
  if (next.account_id) return { by: "customer", account_id: next.account_id };
  return null;
}

/** Is `row` "the same ticket" as the one about to be made, at the moment `now`? */
export function isSameTicket(next: NewTicketLike, row: TicketOnFile, now: Date): boolean {
  const scope = duplicateScope(next);
  if (!scope) return false;
  if (row.deleted_at) return false;
  if (row.service_type !== next.service_type) return false;
  if (scope.by === "property") {
    if (row.site_id !== scope.site_id) return false;
  } else if (row.site_id || row.account_id !== scope.account_id) return false;
  const made = Date.parse(row.created_at);
  if (!Number.isFinite(made)) return false;
  // A clock a little ahead of ours (a time just after `now`) is still "just made".
  return now.getTime() - made <= DUPLICATE_WINDOW_MS;
}

/** Every ticket on file that is the same ticket, the newest first. */
export function sameTicketsOf<T extends TicketOnFile>(
  next: NewTicketLike,
  rows: readonly T[],
  now: Date,
): T[] {
  return rows
    .filter((r) => isSameTicket(next, r, now))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.number - a.number);
}

/**
 * One found ticket as the popup may show it: its number, its time and who made it, and nothing
 * else of it (no customer, no description), whoever is asking.
 */
export type DuplicateTicket = {
  id: string;
  number: number;
  created_at: string;
  /** Who made it, when the ticket's own activity says so; else left out. */
  by_name: string | null;
  /** The site made it for a Roof Care plan: said instead of a name. */
  care: boolean;
};

/** The question: what was found, the newest first, at most DUPLICATE_SHOWN and how many more. */
export type TicketDuplicateAsk = {
  where: DuplicateScope["by"];
  service_type: string;
  tickets: DuplicateTicket[];
  more: number;
};

/** What the server answers with, instead of a ticket, until the person says yes. */
export type TicketDuplicateAnswer = { duplicate_ask: TicketDuplicateAsk };

/** Is this answer the question, and not a ticket that was made? */
export function isDuplicateAnswer(x: unknown): x is TicketDuplicateAnswer {
  if (!x || typeof x !== "object") return false;
  const ask = (x as { duplicate_ask?: unknown }).duplicate_ask;
  return !!ask && typeof ask === "object" && Array.isArray((ask as TicketDuplicateAsk).tickets);
}

/** The question from the tickets that were found (already the newest first), with their makers. */
export function duplicateAskOf(
  next: NewTicketLike,
  found: readonly (TicketOnFile & { by_name?: string | null })[],
): TicketDuplicateAsk | null {
  const scope = duplicateScope(next);
  if (!scope || !found.length) return null;
  return {
    where: scope.by,
    service_type: next.service_type,
    tickets: found.slice(0, DUPLICATE_SHOWN).map((r) => ({
      id: r.id,
      number: r.number,
      created_at: r.created_at,
      by_name: r.roof_care_visit_id ? null : makerName(r.by_name),
      care: !!r.roof_care_visit_id,
    })),
    more: Math.max(0, found.length - DUPLICATE_SHOWN),
  };
}

/**
 * Who made a ticket, from the first line of its activity: a person's name, or nothing. The
 * database writes "system" when nobody was signed in and "Unknown user" when it could not tell;
 * neither is a name, so it is left out rather than guessed.
 */
export function makerName(name: string | null | undefined): string | null {
  const n = (name ?? "").trim();
  if (!n) return null;
  const low = n.toLowerCase();
  return low === "system" || low === "unknown user" ? null : n;
}

// ── The words ────────────────────────────────────────────────────────────────────────────────

export const DUPLICATE_TITLE = "Are you sure?";
export const DUPLICATE_MAKE = "Make it anyway";
export const DUPLICATE_CANCEL = "Cancel";
/** The button that goes to the ticket already there (the newest one). */
export const duplicateOpenLabel = (number: number): string => `Open #${number}`;

/** "A repair ticket" / "3 repair tickets", by the ticket's type. */
function ticketsWord(type: string, count: number): string {
  const one = count === 1;
  switch (type) {
    case "repair":
      return one ? "A repair ticket" : `${count} repair tickets`;
    case "warranty":
      return one ? "A warranty ticket" : `${count} warranty tickets`;
    case "inspection":
      return one ? "An inspection ticket" : `${count} inspection tickets`;
    case "other":
      return one ? "A ticket of the type Other" : `${count} tickets of the type Other`;
    default:
      return one ? "A ticket of the same type" : `${count} tickets of the same type`;
  }
}

const whereWords = (where: DuplicateScope["by"]): string =>
  where === "property" ? "for this property" : "for this customer, with no property,";

/** "2:14 PM" on the office's clock. */
function officeTime(at: string, tz: string): string {
  return (
    new Date(at)
      .toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" })
      // Some browsers put a narrow no-break space before AM / PM.
      .replace(/\s+/g, " ")
  );
}

/** "today" or "yesterday", by the office's day. Inside 24 hours it is one of the two. */
function officeDay(at: string, now: Date, tz: string): "today" | "yesterday" {
  const made = new Date(at);
  return localYmd(made, tz) < localYmd(now, tz) ? "yesterday" : "today";
}

/**
 * The popup's one sentence: "A repair ticket for this property was already made today: #6080,
 * made at 2:14 PM by Garry Peters." Several are listed the newest first, at most three, then
 * "and N more". Times and "today" / "yesterday" are the office's.
 */
export function duplicateSentence(
  ask: TicketDuplicateAsk,
  now: Date,
  tz: string = TASK_TZ,
): string {
  const count = ask.tickets.length + ask.more;
  const days = ask.tickets.map((t) => officeDay(t.created_at, now, tz));
  // One day for all of them (and nothing left unlisted): it is said once, in front.
  const oneDay = ask.more === 0 && days.every((d) => d === days[0]) ? days[0] : null;
  const items = ask.tickets.map((t, i) => {
    const when = oneDay
      ? `at ${officeTime(t.created_at, tz)}`
      : `${days[i]} at ${officeTime(t.created_at, tz)}`;
    const who = t.care ? " for a Roof Care plan" : t.by_name ? ` by ${t.by_name}` : "";
    return `#${t.number}, made ${when}${who}`;
  });
  if (ask.more > 0) items.push(`and ${ask.more} more`);
  const verb = count === 1 ? "was" : "were";
  return `${ticketsWord(ask.service_type, count)} ${whereWords(ask.where)} ${verb} already made ${oneDay ?? "in the last 24 hours"}: ${items.join("; ")}.`;
}

/**
 * The line in the new ticket's activity once the person said "Make it anyway": "Made although
 * #6080 was made for this property in the last 24 hours."
 */
export function madeAnywayNote(ask: TicketDuplicateAsk): string {
  const numbers = ask.tickets.map((t) => `#${t.number}`);
  if (ask.more > 0) numbers.push(`${ask.more} more`);
  const list =
    numbers.length > 1
      ? `${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]}`
      : (numbers[0] ?? "");
  const verb = ask.tickets.length + ask.more === 1 ? "was" : "were";
  const where =
    ask.where === "property" ? "for this property" : "for this customer, with no property,";
  return `Made although ${list} ${verb} made ${where} in the last 24 hours.`;
}

/**
 * Where "Open #6080" goes: the ticket's page. Someone who is a technician and nothing more has
 * no ticket page of their own to work in: they open a ticket at its close-out, as My tickets
 * does.
 */
export function duplicateOpenSearch(fieldOnly: boolean, id: string): { id: string; closeout?: 1 } {
  return fieldOnly ? { id, closeout: 1 } : { id };
}
