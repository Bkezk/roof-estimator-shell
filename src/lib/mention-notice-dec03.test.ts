/**
 * A tag's phone notice leads with the customer (owner, Dec 3, 2026: "its hard to see what customer
 * its for, is there any way to have tags show the most important info like the customer name and
 * the message?", then "go on all 3"). Before, the title was "Brian Folden mentioned you on Ticket
 * #6058 Legacy Auto Network": a phone shows only the start of a title, so the customer was the part
 * cut off, and an opportunity's tag named no customer at all.
 */
import { describe, expect, it } from "vitest";

import { accountName, type MentionDeps, sendMentions } from "./mention-notify";
import {
  CUSTOMER_NOTES_WHAT,
  MENTION_BODY_MAX,
  mentionNoticeBody,
  mentionTitle,
  opportunityWhat,
} from "./mentions";

describe("the title leads with the customer", () => {
  it("1. a ticket: the customer, then the ticket number; extra spaces closed up", () => {
    expect(mentionTitle("Legacy  Auto Network", "Ticket #6058")).toBe(
      "Legacy Auto Network · Ticket #6058",
    );
  });
  it("2. an opportunity: its customer, then the opportunity; with no customer, the opportunity alone", () => {
    expect(mentionTitle("Bell County", opportunityWhat("Courthouse roof"))).toBe(
      "Bell County · Opportunity: Courthouse roof",
    );
    expect(mentionTitle(null, opportunityWhat("Courthouse roof"))).toBe(
      "Opportunity: Courthouse roof",
    );
    expect(opportunityWhat("  ")).toBe("Opportunity: untitled");
  });
  it("3. a customer's own Notes: the customer, then Customer notes", () => {
    expect(mentionTitle("Bell County", CUSTOMER_NOTES_WHAT)).toBe("Bell County · Customer notes");
  });
  it("never an empty title", () => {
    expect(mentionTitle(" ", "")).toBe("A mention");
  });
});

describe("the body is who wrote it and the message", () => {
  it("the writer, a colon, the message", () => {
    expect(mentionNoticeBody("Brian Folden", "  check the drain @Garry Peters ")).toBe(
      "Brian Folden: check the drain @Garry Peters",
    );
    expect(mentionNoticeBody(null, "hi")).toBe("Someone: hi");
  });
  it("a long Notes box is still cut short", () => {
    const b = mentionNoticeBody("A", "x".repeat(MENTION_BODY_MAX + 50));
    expect(b.endsWith("…")).toBe(true);
    expect(b.length).toBe("A: ".length + MENTION_BODY_MAX);
  });
});

describe("sendMentions sends that title and body", () => {
  it("customer first, the writer with the message", async () => {
    const calls: { title: string; body: string }[] = [];
    const deps: MentionDeps = {
      roster: async () => [{ id: "gp", name: "Garry Peters" }],
      notify: async (ids, msg) => {
        calls.push({ title: msg.title, body: msg.body });
        return ids.length;
      },
    };
    await sendMentions(
      { supabase: {} as never, userId: "bk" },
      {
        text: "Leak by the north drain @Garry Peters",
        writer: "Brian Folden",
        customer: "Legacy Auto Network",
        what: "Ticket #6058",
        url: "/service?id=j",
      },
      deps,
    );
    expect(calls).toEqual([
      {
        title: "Legacy Auto Network · Ticket #6058",
        body: "Brian Folden: Leak by the north drain @Garry Peters",
      },
    ]);
  });
});

describe("accountName", () => {
  const sb = (name: string | null, fail = false) =>
    ({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              if (fail) throw new Error("down");
              return { data: name === null ? null : { name } };
            },
          }),
        }),
      }),
    }) as never;
  it("reads the customer's name; no customer or a failed read gives null, and the notice still goes", async () => {
    expect(await accountName(sb("Bell County"), "a1")).toBe("Bell County");
    expect(await accountName(sb("Bell County"), null)).toBeNull();
    expect(await accountName(sb(null), "a1")).toBeNull();
    expect(await accountName(sb("x", true), "a1")).toBeNull();
  });
});
