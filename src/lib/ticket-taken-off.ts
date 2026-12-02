/**
 * A ticket taken from a technician while his clock runs (owner, Dec 2, 2026: "also check for
 * other dead ends like this and stop workflows in their tracks", then "12. go").
 *
 * The office drags a ticket to someone else, or changes its technician or crew on the form,
 * while the technician is travelling to it or on site. His clock row stayed on a ticket he can
 * no longer read or write (the row rule works_on_ticket): My tickets dropped the ticket, and his
 * next Start travel or On site moved the clock and then failed with "The time entry (…) was not
 * written …". The time he had worked was lost.
 *
 * Now every write that takes a person off a ticket first stops that person's clock there, with
 * the office's own routine (clock-close.server.ts), so the time is kept as an entry under his
 * name and the ticket's Timeline says the office stopped it. And the ticket's field status
 * ("en route", "on site") is cleared when the lead it described is no longer the lead.
 *
 * This file is the rule: who leaves in a write, and who may stop another person's clock. The
 * reads and the stop are ticket-taken-off.server.ts. Pure.
 */
import { managesTickets, type AccessLike } from "@/lib/access";

/** Who is on a ticket: its technician (the lead) and the other technicians of its crew. */
export interface TicketPeople {
  technician_id: string | null | undefined;
  crew?: readonly (string | null | undefined)[];
}

const everyone = (p: TicketPeople): Set<string> =>
  new Set([p.technician_id, ...(p.crew ?? [])].filter((x): x is string => !!x));

/**
 * The people a write takes off a ticket: on it before (the lead or the crew), on it in no way
 * after. A lead who stays as a crew member, or a crew member made the lead, is not taken off.
 */
export function peopleTakenOff(before: TicketPeople, after: TicketPeople): string[] {
  const stay = everyone(after);
  return [...everyone(before)].filter((id) => !stay.has(id));
}

/**
 * Does the write change who leads the ticket away from somebody? The ticket's field status says
 * where its lead is, so it is cleared with such a write: it described the person who was the
 * lead, not the one who is now.
 */
export const leadTakenOff = (
  before: string | null | undefined,
  after: string | null | undefined,
): boolean => !!before && before !== (after ?? null);

/**
 * May `p` stop another person's clock? The database lets an admin, a manager and anyone not
 * ticked Technician write another person's clock row (the policy service_tech_clock_write,
 * 20261015130000). Everyone stops their own.
 */
export const stopsOthersClocks = (
  p: (AccessLike & { technician?: boolean | null }) | null | undefined,
): boolean => !!p && (managesTickets(p) || !p.technician);

/**
 * Said when somebody who may not stop another person's clock takes that person off a ticket
 * (the lead answering "Who is on this job with you?" without a crew member who is clocked in).
 * Nothing is written: the time would be lost.
 */
export function clockedInRefusal(names: readonly string[]): string {
  const who =
    names.length < 2
      ? (names[0] ?? "Someone")
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return names.length < 2
    ? `${who} is clocked in on this ticket. They press Leave site first, then they can be taken off.`
    : `${who} are clocked in on this ticket. They press Leave site first, then they can be taken off.`;
}

/** The Timeline's row when the office's write stopped a clock this way. */
export const CLOCK_STOPPED_TAKEN_OFF = "Clock stopped by the office: taken off the ticket";
/** And when the ticket was deleted under a running clock. */
export const CLOCK_STOPPED_DELETED = "Clock stopped by the office: the ticket was deleted";
/** And when the person is being removed from the portal (Admin › Users). */
export const CLOCK_STOPPED_PERSON_REMOVED = "Clock stopped by the office: the person was removed";
