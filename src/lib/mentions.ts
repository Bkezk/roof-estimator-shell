/**
 * @mentions in a ticket note (service study M3, owner Oct 5). CenterPoint's notes say "Still
 * Leaking … @Brandon Keck @Garry Peters" and the named people get it in their bell; the portal's
 * notes notified no one. Typing "@" in the Timeline's note box suggests people; picking one
 * writes "@Full Name " into the text. When the note is saved the server reads the names back
 * out of the text (so a pasted or hand-typed "@Brandon Keck" counts too) and notifies each
 * person once — inbox, plus email / push by their own settings — never the writer.
 * Pure, so it is tested without the screen or the server.
 */

export interface Person {
  id: string;
  name: string;
}

/**
 * The "@…" being typed at the caret, for the suggestion list: the text after the "@" (may be
 * ""), or null when the caret is not in a mention. An "@" counts only at the start or after a
 * space / newline (so an email address does not open the list); at most 30 characters and
 * two spaces in, which covers "First Middle Last".
 */
export function mentionQuery(text: string, caret: number): { at: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1]!)) return null;
  const query = before.slice(at + 1);
  if (query.length > 30 || /\n/.test(query) || (query.match(/ /g) ?? []).length > 2) return null;
  return { at, query };
}

/** The most names the list shows at once; it scrolls past that (the roster is small). */
export const MENTION_LIST_MAX = 30;

/**
 * People whose name starts with (or has a word starting with) the query, A–Z. Every match is
 * listed (owner, Oct 13: "tagging someone by clicking the @ symbol doesn't seem to work for all
 * users" — the list stopped at six, so with seven people on the roster the last name A–Z,
 * Test office, never appeared after a bare "@"); the box scrolls past MENTION_LIST_MAX.
 */
export function suggestPeople(people: Person[], query: string): Person[] {
  const q = query.trim().toLowerCase();
  return people
    .filter((p) => {
      const n = p.name.toLowerCase();
      return !q || n.startsWith(q) || n.split(/\s+/).some((w) => w.startsWith(q));
    })
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, MENTION_LIST_MAX);
}

/** Replace the "@query" at `at` with "@Name " and say where the caret goes. */
export function insertMention(
  text: string,
  at: number,
  caret: number,
  name: string,
): { text: string; caret: number } {
  const insert = `@${name} `;
  return { text: text.slice(0, at) + insert + text.slice(caret), caret: at + insert.length };
}

/**
 * Who a note mentions: everyone whose full name follows an "@" (any case), each once, in the
 * order first mentioned. Longer names are tried first so "@Mark Barger" is not read as a
 * shorter "@Mark". A name must end at a word boundary.
 */
export function mentionedIds(text: string, people: Person[]): string[] {
  const lower = text.toLowerCase();
  const byLength = [...people]
    .filter((p) => p.name.trim())
    .sort((a, b) => b.name.length - a.name.length);
  const hits: { id: string; index: number }[] = [];
  const taken: [number, number][] = [];
  for (const p of byLength) {
    const needle = `@${p.name.trim().toLowerCase()}`;
    let from = 0;
    for (;;) {
      const i = lower.indexOf(needle, from);
      if (i < 0) break;
      from = i + 1;
      const end = i + needle.length;
      const boundaryBefore = i === 0 || /[\s([]/.test(lower[i - 1]!);
      const boundaryAfter = end === lower.length || /[^a-z0-9]/.test(lower[end]!);
      if (!boundaryBefore || !boundaryAfter) continue;
      if (taken.some(([s, e]) => i < e && end > s)) continue;
      taken.push([i, end]);
      if (!hits.some((h) => h.id === p.id)) hits.push({ id: p.id, index: i });
    }
  }
  return hits.sort((a, b) => a.index - b.index).map((h) => h.id);
}

/**
 * Who a re-saved field newly mentions (owner, Oct 14: @ on opportunity and customer Notes, not
 * only ticket notes). A Notes box is saved whole, so the names already in the stored text were
 * told when they were written; only names not in `previous` are told now. A new record has no
 * previous text, so everyone named is told.
 */
export function newMentionIds(text: string, previous: string | null | undefined, people: Person[]) {
  const before = previous ? new Set(mentionedIds(previous, people)) : null;
  return mentionedIds(text, people).filter((id) => !before?.has(id));
}

/** What the toast adds after a save that told people: " — told 2 people", "" for none. */
export function toldSuffix(n: number): string {
  return n > 0 ? ` — told ${n} ${n === 1 ? "person" : "people"}` : "";
}

/**
 * A mention notice's title: the customer first, then the place, "Legacy Auto Network · Ticket
 * #6058" (owner, Dec 3, 2026: "its hard to see what customer its for, is there any way to have
 * tags show the most important info like the customer name and the message?", then "go on all
 * 3"). A phone shows only the start of a title, so the customer comes first; the writer moves to
 * the body with the message (`mentionNoticeBody`). Extra spaces in a name are closed up.
 */
export function mentionTitle(
  customer: string | null | undefined,
  what: string | null | undefined,
): string {
  const tidy = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const c = tidy(customer);
  const w = tidy(what);
  return c && w ? `${c} · ${w}` : c || w || "A mention";
}

/** A mention notice's body: who wrote it, then the message. "Brian Folden: check the drain". */
export function mentionNoticeBody(writer: string | null | undefined, text: string): string {
  const who = (writer ?? "").trim() || "Someone";
  return `${who}: ${mentionBody(text)}`;
}

/** What an opportunity is called in a mention notice's title, after its customer. */
export const opportunityWhat = (title: string | null | undefined): string =>
  `Opportunity: ${(title ?? "").trim() || "untitled"}`;

/** What a customer's own Notes are called in a mention notice's title. */
export const CUSTOMER_NOTES_WHAT = "Customer notes";

/** A notice body is the text itself, cut short when a Notes box runs long. */
export const MENTION_BODY_MAX = 1000;
export function mentionBody(text: string): string {
  const t = text.trim();
  return t.length > MENTION_BODY_MAX ? `${t.slice(0, MENTION_BODY_MAX - 1).trimEnd()}…` : t;
}

/** What a save reports about the @mentions in its text (lib/mention-notify.ts fills it in). */
export interface MentionOutcome {
  /** How many people were told. */
  mentioned: number;
  /** Why they were not, when the text named someone and sending failed; null otherwise. */
  mention_error: string | null;
}
export const NO_MENTIONS: MentionOutcome = { mentioned: 0, mention_error: null };
