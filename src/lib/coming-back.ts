/**
 * "Coming back" on Leave site (owner, Dec 4, 2026: "We need a way to keep things from being
 * untouched and overdue and notifying people when work is being done on the ticket", then of the
 * mockup "go on 2"). A technician leaving a job that is not finished says which day he is coming
 * back: the ticket's date moves to that day, its activity says so, and its reminders follow the
 * new date, so it is not overdue in the meantime. "Just leaving for now" is Leave site as before.
 *
 * The quick picks are the next two working days; any later day is picked by hand. The day must be
 * after today (office day) and at most COMING_BACK_MAX_DAYS away. Pure: days in, days and words
 * out. The server is setFieldStatus (to: "leave", back_on) in src/lib/service-field.functions.ts,
 * which moves the date through moveTicketForReturn in src/lib/service.functions.ts.
 */
import { addWorkingDays, plusDays, weekdayOf } from "@/lib/working-days";

/** How far ahead a return can be booked from Leave site. */
export const COMING_BACK_MAX_DAYS = 90;

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Fri, Dec 5". */
export function shortDay(ymd: string): string {
  const [, m = 1, d = 1] = ymd.split("-").map(Number);
  return `${WEEKDAYS[weekdayOf(ymd)]}, ${MONTHS[m - 1]} ${d}`;
}

/** The two quick picks: the next two working days, the first called "Tomorrow" when it is. */
export function comingBackPicks(today: string): { day: string; label: string }[] {
  const first = addWorkingDays(today, 1);
  const second = addWorkingDays(first, 1);
  return [
    {
      day: first,
      label:
        first === plusDays(today, 1) ? `Tomorrow, ${WEEKDAYS[weekdayOf(first)]}` : shortDay(first),
    },
    { day: second, label: shortDay(second) },
  ];
}

/** Why a return day cannot be booked, or null when it can. */
export function comingBackProblem(day: string | null | undefined, today: string): string | null {
  if (!day || !YMD.test(day) || Number.isNaN(Date.parse(`${day}T12:00:00Z`)))
    return "Pick the day you are coming back.";
  if (day <= today) return "The day you are coming back must be after today.";
  if (day > plusDays(today, COMING_BACK_MAX_DAYS))
    return `The day you are coming back must be within ${COMING_BACK_MAX_DAYS} days.`;
  return null;
}

/** The ticket's activity line: "Not finished on Thu, Dec 4. Coming back Fri, Dec 5." */
export const comingBackNote = (day: string, today: string): string =>
  `Not finished on ${shortDay(today)}. Coming back ${shortDay(day)}.`;

/** The words of the sheet Leave site opens. */
export const LEAVE_TITLE = (n: number) => `Leaving #${n}`;
export const LEAVE_COMING_BACK = "Not finished, I'm coming back";
export const LEAVE_JUST_LEAVING = "Just leaving for now";
export const comingBackHint = (day: string) =>
  `The ticket moves to ${shortDay(day)}. No overdue reminders until then.`;
/** The toast after a booked return. */
export const comingBackToast = (n: number, day: string) =>
  `#${n} moved to ${shortDay(day)}. See you then.`;
