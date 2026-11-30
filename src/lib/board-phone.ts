/**
 * The Tech Board on a phone (owner, Nov 17: "the tech board and service tickets need to be
 * optimized for mobile, it needs to be easy to drag and move tickets onto the tech board and
 * click tickets to see their details").
 *
 * On a desk the board is a week grid of technicians × days. On a phone that grid showed a day and
 * a half, and its drag and drop is the mouse's, so a finger could not move a ticket at all. The
 * owner chose, from two drawings: ONE DAY AT A TIME (seven day buttons across the top, every
 * technician a full-width row for the chosen day, the unassigned tickets in a tray at the
 * bottom), and a DETAILS POP-UP on a tap (the ticket's main details, with Open ticket, Move, Call
 * and Directions) instead of leaving the board for the whole ticket page.
 *
 * This file is the rules, with no screen in it: which screens get the phone board, what a drop on
 * each target does, the day strip's counts and the words. The finger's hold-and-drag is
 * hold-drag.ts; the screen is components/service/board-phone.tsx.
 *
 * Nov 30, 2026 (owner: "can we have the setup we have now but you drag the unassigned ticket to
 * the day and when you drop it on the day the techs pop up and you select the tech then. then you
 * can drag it back off if you want or tap it to change like it is now"): a ticket nobody has,
 * dropped on a day, asks who gets it (`dropOutcome`, `askTitle`). The block of technicians that
 * came up under a held ticket (Nov 19, Nov 20) is gone with it: it covered the days the ticket
 * is now carried to.
 */
import { boardDay, shiftDays } from "@/lib/service-schedule";
import { dateGivenBack, noDateGivenBack, takeOffLeavesNoDate } from "@/lib/ticket-board-date";

/**
 * Which screens get the phone board: anything narrower than a tablet, and a touch screen up to a
 * tablet held upright (a phone on its side, a small tablet). A desk window keeps the week grid.
 */
export const PHONE_BOARD_QUERY = "(max-width: 767px), (pointer: coarse) and (max-width: 1023px)";

// ---- Drop targets ------------------------------------------------------------------------------
// The key a target carries on the page (data-drop). A technician's day is "<tech id>|<day>", the
// same key the desk grid highlights by.
export const RAIL_KEY = "rail";
export const PREV_WEEK_KEY = "prev-week";
export const NEXT_WEEK_KEY = "next-week";
export const cellKey = (techId: string, ymd: string): string => `${techId}|${ymd}`;
export const dayKey = (ymd: string): string => `day:${ymd}`;

export type DropTarget =
  | { kind: "cell"; techId: string; ymd: string }
  | { kind: "rail" }
  | { kind: "day"; ymd: string }
  | { kind: "week"; weeks: -1 | 1 };

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** The target a key names, or null for anything else (a finger let go over nothing). */
export function parseDropKey(key: string | null | undefined): DropTarget | null {
  if (!key) return null;
  if (key === RAIL_KEY) return { kind: "rail" };
  if (key === PREV_WEEK_KEY) return { kind: "week", weeks: -1 };
  if (key === NEXT_WEEK_KEY) return { kind: "week", weeks: 1 };
  if (key.startsWith("day:")) {
    const ymd = key.slice(4);
    return YMD.test(ymd) ? { kind: "day", ymd } : null;
  }
  const bar = key.lastIndexOf("|");
  if (bar <= 0) return null;
  const techId = key.slice(0, bar);
  const ymd = key.slice(bar + 1);
  return YMD.test(ymd) ? { kind: "cell", techId, ymd } : null;
}

/** Is this key a day button? A ticket held over one for a moment switches the board to that day. */
export const isDayKey = (key: string | null | undefined): boolean =>
  parseDropKey(key)?.kind === "day";

export interface MoveJob {
  stage: string;
  technician_id: string | null;
  scheduled_date: string | null;
  /** The date it had before it was put on the board (Nov 30, 2026; ticket-board-date.ts). */
  date_before_board?: string | null | undefined;
  /** It had no date then, so taken off it goes back to none (the audit of Nov 30, fault 10). */
  no_date_before_board?: boolean | null | undefined;
}
export interface MovePlan {
  technician_id: string | null;
  scheduled_date: string | null;
}

/** Only Open and Scheduled tickets move on the board (the server's rule too). */
export const movableOnBoard = (j: Pick<MoveJob, "stage">): boolean =>
  j.stage === "open" || j.stage === "scheduled";

/**
 * What a drop does; null when it does nothing (a ticket that cannot move, or a drop that changes
 * nothing). One write each, the same ones the desk grid makes:
 *   - a technician's day: that technician, that day;
 *   - the Unassigned tray: no technician, the day kept (every ticket has a date);
 *   - a day button: that day, the technician kept (an unassigned ticket only gets the day);
 *   - Prev / Next: the same technician and weekday, a week earlier or later. Only a ticket that
 *     has a technician and a day can move a week.
 */
export function planDrop(job: MoveJob, target: DropTarget | null): MovePlan | null {
  if (!target || !movableOnBoard(job)) return null;
  const tech = job.technician_id ?? null;
  const day = job.scheduled_date ?? null;
  let plan: MovePlan;
  if (target.kind === "cell") plan = { technician_id: target.techId, scheduled_date: target.ymd };
  else if (target.kind === "rail") plan = { technician_id: null, scheduled_date: day };
  else if (target.kind === "day") plan = { technician_id: tech, scheduled_date: target.ymd };
  else {
    if (!tech || !day) return null;
    plan = { technician_id: tech, scheduled_date: shiftDays(day, target.weeks * 7) };
  }
  if (plan.technician_id === tech && plan.scheduled_date === day) return null;
  return plan;
}

// ---- A drop on a day asks who gets it ----------------------------------------------------------
// Owner, Nov 30, 2026: "you drag the unassigned ticket to the day and when you drop it on the day
// the techs pop up and you select the tech then". Until then a ticket nobody had, dropped on a
// day, only took the day and stayed in the tray; the technicians were a block that came up under
// the held ticket and covered most of the days.

export type DropOutcome =
  /** One write, now: the move `planDrop` gives. */
  | { kind: "move"; plan: MovePlan }
  /** Nothing is written yet: the technicians pop up for this day, and a tap on one saves. */
  | { kind: "ask"; ymd: string };

/**
 * What letting go on a target does. A ticket nobody has, dropped on a day, asks who gets it
 * (also on the day it is already due: it still has nobody). Every other drop is `planDrop`'s:
 * a ticket somebody has moves to the day and keeps its technician, as the desk grid's drag
 * within a technician's row does; on the tray it is taken off. Null: nothing happens.
 */
export function dropOutcome(job: MoveJob, target: DropTarget | null): DropOutcome | null {
  if (!target || !movableOnBoard(job)) return null;
  if (target.kind === "day" && !job.technician_id) return { kind: "ask", ymd: target.ymd };
  const plan = planDrop(job, target);
  return plan ? { kind: "move", plan } : null;
}

/**
 * What the board saw of a ticket, sent with its move (Nov 30, 2026, the audit's fault 9). Until
 * then the Tech Board said nothing, so a move from a board that was behind was written over
 * whatever had happened since: a take-off sent that screen's old day, which the server read as
 * "another day named" and wrote, and the date kept from before the board was lost. Now a ticket
 * somebody has says who and on which day the screen showed, and a ticket nobody has says so:
 * the server refuses a move whose ticket has changed (assignServiceJob: TICKET_CHANGED,
 * CLAIM_TAKEN), and the board reads itself again.
 */
export type MoveGuard =
  | { expect_unassigned: true }
  | { expect_technician_id: string; expect_scheduled_date: string | null };
export const moveGuard = (job: Pick<MoveJob, "technician_id" | "scheduled_date">): MoveGuard =>
  job.technician_id
    ? {
        expect_technician_id: job.technician_id,
        expect_scheduled_date: job.scheduled_date ?? null,
      }
    : { expect_unassigned: true };

/**
 * Does this move still want a day picked before it can be saved? Every move does, but one:
 * taking the technician off a ticket that has no date leaves it with none (Nov 30, 2026, the
 * audit's fault 10; until then such a ticket could not be taken off on the board at all).
 */
export const moveNeedsDay = (job: MoveJob, plan: MovePlan): boolean =>
  !plan.scheduled_date && !takeOffLeavesNoDate(job, plan);

/** The move a tap on a technician in the pop-up makes: that technician, the day dropped on. */
export const askPlan = (job: MoveJob, ymd: string, techId: string): MovePlan | null =>
  planDrop(job, { kind: "cell", techId, ymd });

/** The pop-up's title: "Who gets #6090 on Thursday, Dec 4?" */
export const askTitle = (number: number, ymd: string): string =>
  `Who gets #${number} on ${dayTitle(ymd)}?`;

/** For a screen reader, under the title. */
export const ASK_HELP = "Tap a technician to give them the ticket. Cancel leaves it unassigned.";

// ---- The day strip -----------------------------------------------------------------------------
interface CountJob {
  technician_id: string | null;
  stage: string;
  scheduled_date: string | null;
  completed_at: string | null;
}

/** How many tickets sit on each day of the week (the day a ticket is filed under: boardDay). */
export function dayCounts(jobs: readonly CountJob[], days: readonly string[]): number[] {
  const at = new Map(days.map((d, i) => [d, i]));
  const out = days.map(() => 0);
  for (const j of jobs) {
    if (!j.technician_id) continue;
    const d = boardDay(j);
    const i = d ? at.get(d) : undefined;
    if (i !== undefined) out[i] = (out[i] ?? 0) + 1;
  }
  return out;
}

/**
 * The day the board opens on: the day last looked at when it is in this week (so Back from a
 * ticket returns to it), else today when this is today's week, else Monday.
 */
export function startDayIndex(
  days: readonly string[],
  today: string,
  remembered?: string | null,
): number {
  const r = remembered ? days.indexOf(remembered) : -1;
  if (r >= 0) return r;
  const t = days.indexOf(today);
  return t >= 0 ? t : 0;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (ymd: string): [number, number, number] => {
  const [y, m, d] = ymd.split("-").map(Number);
  return [y ?? 1970, m ?? 1, d ?? 1];
};
/** The day of the month, for a day button: 17. */
export const dayNumber = (ymd: string): number => parts(ymd)[2];
/** "Tuesday, Nov 17", no time zone involved. */
export function dayTitle(ymd: string): string {
  const [y, m, d] = parts(ymd);
  return `${WEEKDAYS[new Date(y, m - 1, d).getDay()]}, ${MONTHS[m - 1]} ${d}`;
}
/** "Tue, Nov 17" */
export function dayShort(ymd: string): string {
  const [y, m, d] = parts(ymd);
  return `${WEEKDAYS[new Date(y, m - 1, d).getDay()]!.slice(0, 3)}, ${MONTHS[m - 1]} ${d}`;
}

// ---- The technician block (Nov 19 and Nov 20), gone since Nov 30, 2026 -------------------------
// While a ticket was held, every technician was a small target in a block right above the tray
// (owner, Nov 19: "think of ways to improve it to drag and drop assigning better"; Nov 20: "once
// we drag a job up the technician list appears anyway"). It covered the lower two thirds of the
// screen, the days with it. On Nov 30 the owner asked for the technicians to pop up after the
// drop on a day instead (`dropOutcome` above), so the block and its sizes are gone. What stays
// from it: a held ticket's own day is chosen, and the note under a technician's name.

/**
 * The day a lifted ticket is held for: its own day when that is in the week on the screen.
 * -1 when it has none here (the chosen day stays).
 */
export function liftDayIndex(
  job: Pick<MoveJob, "scheduled_date"> | null | undefined,
  days: readonly string[],
): number {
  return job?.scheduled_date ? days.indexOf(job.scheduled_date) : -1;
}

/** A day card's count: "No tickets", "1 ticket", "3 tickets". */
export const dayCountWords = (n: number): string =>
  n === 0 ? "No tickets" : `${n} ${n === 1 ? "ticket" : "tickets"}`;

/**
 * What a technician's button says under the name: who has the ticket now, else how many tickets
 * that technician has that day.
 */
export function dockNote(count: number, hasIt: boolean): string {
  if (hasIt) return "has it now";
  return count === 0 ? "free" : `${count} ${count === 1 ? "ticket" : "tickets"}`;
}

// ---- Move or reassign by taps -------------------------------------------------------------------
// Owner, Nov 20: "im still not thrilled with the tech board on mobile it seems difficult to
// reassign or move tickets when theyre already on the board, i really need that to be a user
// friendly as possible". Moving one that is on a day card took a hold and a carry to a block that
// covers most of the screen, or a tap, Move, a drop-down list, and Save. Now a tap on a ticket
// opens it with the week's days and every technician as buttons, already open: tap where it
// goes, then the one button at the bottom, which says in words what it will do. The same words
// ride above the finger while a ticket is dragged, so a finger that covers a target still shows
// what letting go will do.

/** The seven days, Monday first, of the week `ymd` is in. */
export function weekDays(ymd: string): string[] {
  const [y, m, d] = parts(ymd);
  const fromMonday = (new Date(y, m - 1, d).getDay() + 6) % 7;
  const monday = shiftDays(ymd, -fromMonday);
  return Array.from({ length: 7 }, (_, i) => shiftDays(monday, i));
}

/** A week in words: "Nov 16 to 22", or "Nov 30 to Dec 6" across two months. */
export function weekWords(days: readonly string[]): string {
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return "";
  const [, m1, d1] = parts(first);
  const [, m2, d2] = parts(last);
  return m1 === m2
    ? `${MONTHS[m1 - 1]} ${d1} to ${d2}`
    : `${MONTHS[m1 - 1]} ${d1} to ${MONTHS[m2 - 1]} ${d2}`;
}

export interface MoveWords {
  /** What happens: "Give to Garry Peters", "Move to Tue, Nov 24", "Take it off Claude". */
  main: string;
  /** What stays or goes with it: "Same day: Fri, Nov 20", "Stays with Claude". */
  sub: string;
}

/**
 * What a move will do, in words, before it is saved: the button under the choices says it, and
 * so does the ticket while it is dragged. Null when the move changes nothing. `toName` is the
 * technician it goes to, `fromName` the one who has it now.
 */
export function moveWords(
  job: MoveJob,
  plan: MovePlan,
  toName: string | null,
  fromName: string | null,
): MoveWords | null {
  // Taken off and its day left alone: it goes back to the date it had before it was put on the
  // board (Nov 30, 2026; ticket-board-date.ts), and the words say so.
  const back = dateGivenBack(job, plan);
  // A ticket that had no date when it was put on goes back to none (the audit's fault 10).
  const backToNone = noDateGivenBack(job, plan);
  const tech = job.technician_id ?? null;
  const day = job.scheduled_date ?? null;
  const techChanged = (plan.technician_id ?? null) !== tech;
  const dayChanged = (plan.scheduled_date ?? null) !== day;
  if (!techChanged && !dayChanged) return null;
  const to = plan.scheduled_date ? dayShort(plan.scheduled_date) : null;
  if (!techChanged)
    return {
      main: to ? `Move to ${to}` : "Take its day off",
      sub: tech ? `Stays with ${fromName ?? "its technician"}` : "Nobody assigned yet",
    };
  if (!plan.technician_id)
    return {
      main: `Take it off ${fromName ?? "its technician"}`,
      sub: back
        ? `Unassigned, ${backWords(back)}`
        : backToNone
          ? `Unassigned, ${backWords(null)}`
          : !to
            ? "Unassigned, no day"
            : dayChanged
              ? `Unassigned, moves to ${to}`
              : `Unassigned, still ${to}`,
    };
  return {
    main: `Give to ${toName ?? "this technician"}`,
    sub: !to ? "No day yet" : !dayChanged ? `Same day: ${to}` : day ? `Moves to ${to}` : `On ${to}`,
  };
}

/**
 * Where a ticket's date goes when its technician is taken off: "back to Mon, Dec 1", or, for a
 * ticket that had no date when it was put on the board, "back to no date". Said the same on the
 * board before the move, after it, and on the ticket's own form.
 */
export const backWords = (backTo: string | null): string =>
  backTo ? `back to ${dayShort(backTo)}` : "back to no date";

/** The same in one line, for a screen reader and the dragged ticket: "Give to Garry Peters. Same day: Fri, Nov 20." */
export const moveWordsLine = (w: MoveWords): string => `${w.main}. ${w.sub}.`;

/** Under a dragged ticket when letting go would change nothing. */
export const DRAG_NO_CHANGE = "Let go to put it back";

/**
 * Over a day with a ticket nobody has (Nov 30, 2026): letting go asks who gets it, so the held
 * ticket says so: "Put on Thu, Dec 4 / Then pick the technician".
 */
export const askWords = (ymd: string): MoveWords => ({
  main: `Put on ${dayShort(ymd)}`,
  sub: "Then pick the technician",
});

// ---- Words -------------------------------------------------------------------------------------
// Nov 30, 2026: until then "Tap a ticket, tap the technician or the day it goes to, then the
// button at the bottom. Or hold a ticket and drag it there." A held ticket no longer goes to a
// technician: it goes to a day, and the technicians pop up there.
export const PHONE_BOARD_HINT =
  "Hold an unassigned ticket, drag it onto a day and pick the technician. Tap a ticket to change it, or drag it back to Unassigned.";
export const PHONE_BOARD_HINT_READ = "Who is where this week. Tap a ticket for its details.";

/**
 * What a move did, said once it is saved: "Ticket #6071: Garry Peters, Tue, Nov 17."
 * `backTo` (Nov 30, 2026): the date an unassigned ticket went back to (ticket-board-date.ts
 * dateGivenBack), when it did: "Ticket #6071 is unassigned, back to Mon, Nov 16."
 * `backToNone` (the audit of Nov 30, fault 10): it had no date when it was put on and has none
 * again (noDateGivenBack): "Ticket #6071 is unassigned, back to no date."
 */
export function moveSummary(
  number: number,
  techName: string | null,
  plan: MovePlan,
  backTo?: string | null,
  backToNone?: boolean,
): string {
  const day = plan.scheduled_date ? dayShort(plan.scheduled_date) : null;
  if (!plan.technician_id && backTo)
    return `Ticket #${number} is unassigned, ${backWords(backTo)}.`;
  if (!plan.technician_id && backToNone)
    return `Ticket #${number} is unassigned, ${backWords(null)}.`;
  if (!plan.technician_id)
    return `Ticket #${number} is unassigned${day ? `, still set for ${day}` : ""}.`;
  const who = techName ?? "a technician";
  return day ? `Ticket #${number}: ${who}, ${day}.` : `Ticket #${number}: ${who}, no day yet.`;
}

/**
 * The ticket's own form, once a save is back (Nov 30, 2026, the audit's fault 8). `sent` is the
 * technician and date the form sent, `saved` what the ticket has now. They differ when the save
 * took the technician off and the ticket got its earlier date back: the form then says so,
 * where it used to say only "Ticket #6090 saved" and go on showing the date it had sent.
 *   "Ticket #6090 saved. Unassigned, so its date is back to Tue, Dec 1."
 *   "Ticket #6090 saved. Unassigned, so it is back to no date."
 */
export function savedWords(number: number, sent: MovePlan, saved: MovePlan): string {
  const plain = `Ticket #${number} saved`;
  const date = saved.scheduled_date ?? null;
  if (date === (sent.scheduled_date ?? null)) return plain;
  if (saved.technician_id)
    return date ? `${plain}. Its date is ${dayShort(date)}.` : `${plain}. It has no date.`;
  return date
    ? `${plain}. Unassigned, so its date is ${backWords(date)}.`
    : `${plain}. Unassigned, so it is ${backWords(null)}.`;
}

// ---- The details pop-up ------------------------------------------------------------------------
export interface PeekPlace {
  customer_name: string;
  site_name: string | null;
  site_address: string | null;
  site_city?: string | null;
  site_state?: string | null;
}
const clean = (v: string | null | undefined): string => (v ?? "").trim();

/** The address as lines: the street, then "City, ST" unless the street line already names the city. */
export function peekAddressLines(j: PeekPlace): string[] {
  const street = clean(j.site_address);
  const city = clean(j.site_city);
  const town = [city, clean(j.site_state)].filter(Boolean).join(", ");
  const out: string[] = [];
  if (street) out.push(street);
  if (town && !(city && street.toLowerCase().includes(city.toLowerCase()))) out.push(town);
  return out;
}

/** What Directions searches for: the address, else the property and customer by name; null when neither. */
export function peekMapQuery(j: PeekPlace): string | null {
  const address = peekAddressLines(j).join(", ");
  if (address) return address;
  const names = [clean(j.site_name), clean(j.customer_name)].filter(Boolean).join(", ");
  return names || null;
}
export const mapsUrl = (q: string): string => `https://maps.google.com/?q=${encodeURIComponent(q)}`;

/** The number Call dials: the property contact's, else the customer's. */
export function peekPhone(p: {
  contact_phone: string | null;
  account_phone: string | null;
}): string | null {
  return clean(p.contact_phone) || clean(p.account_phone) || null;
}
