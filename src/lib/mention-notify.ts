/**
 * Tell the people a piece of text @mentions (owner, Oct 14: "Is the note the only place to tag
 * @'s?" — it was; now the contact log's note, an opportunity's Notes and a customer's Notes tell
 * people too). One helper so every box behaves the same way as the ticket note did since Oct 5:
 * the names are read back out of the saved text against the mention roster (mention_options),
 * the writer is never told, each person once, and delivery goes through notify() — inbox row
 * always, email and push by the person's own switches. A mention has no notice category, so the
 * Leads / Opportunities / Service / Bids / Storms switches never hide one.
 *
 * Never throws: a roster or delivery problem comes back as `mention_error` so the caller can
 * finish its own save and say loudly that the text is in but the people were not told.
 * Server only: handlers load it with a dynamic import (as addJobNote loads notify.server), so
 * the client bundle never carries notify.server's service-role client and web-push.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { mentionRoster } from "@/lib/auth.functions";
import {
  type MentionOutcome,
  mentionNoticeBody,
  mentionTitle,
  newMentionIds,
  NO_MENTIONS,
  type Person,
} from "@/lib/mentions";

type Client = SupabaseClient<Database>;
type Ctx = { supabase: Client; userId: string };

export interface SendMentionsArgs {
  /** The saved text. */
  text: string | null | undefined;
  /** The text as it was stored before this save (a Notes box); names already in it are not told again. */
  previous?: string | null | undefined;
  /** Who wrote it, for the notice's body ("Brian Folden: …"). */
  writer: string;
  /** The customer, first in the notice's title; null when there is none (an opportunity with no customer). */
  customer: string | null;
  /** The place after the customer: "Ticket #6016", "Opportunity: Courthouse roof", "Customer notes". */
  what: string;
  /** The link the notice opens. */
  url: string;
}

/** The two outside calls, replaceable in tests. */
export interface MentionDeps {
  roster: (sb: Client) => Promise<Person[]>;
  notify: (
    ids: string[],
    msg: { kind: string; title: string; body: string; url: string },
    sb: Client,
  ) => Promise<number>;
}

const realDeps: MentionDeps = {
  roster: mentionRoster,
  notify: async (ids, msg, sb) => {
    const { notify } = await import("@/lib/notify.server");
    return notify(ids, msg, sb);
  },
};

/**
 * The customer's name for a mention notice's title, or null when there is no customer or it
 * cannot be read: the notice then leads with the place, and is still sent.
 */
export async function accountName(
  sb: Client,
  accountId: string | null | undefined,
): Promise<string | null> {
  if (!accountId) return null;
  try {
    const { data } = await sb.from("crm_accounts").select("name").eq("id", accountId).maybeSingle();
    return data?.name ?? null;
  } catch {
    return null;
  }
}

export async function sendMentions(
  ctx: Ctx,
  args: SendMentionsArgs,
  deps: MentionDeps = realDeps,
): Promise<MentionOutcome> {
  const text = (args.text ?? "").trim();
  if (!text.includes("@")) return NO_MENTIONS;
  try {
    const people = await deps.roster(ctx.supabase);
    // Not yourself, unless "My own changes" is on (own-notices.ts; owner, Nov 13).
    const { exceptActor } = await import("@/lib/own-notices.server");
    const ids = await exceptActor(
      newMentionIds(text, args.previous, people),
      ctx.userId,
      ctx.supabase,
    );
    if (!ids.length) return NO_MENTIONS;
    await deps.notify(
      ids,
      {
        kind: "mention",
        title: mentionTitle(args.customer, args.what),
        body: mentionNoticeBody(args.writer, text),
        url: args.url,
      },
      ctx.supabase,
    );
    return { mentioned: ids.length, mention_error: null };
  } catch (e) {
    return {
      mentioned: 0,
      mention_error: `The mentions were not sent: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}
