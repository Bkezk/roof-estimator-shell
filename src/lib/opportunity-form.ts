/**
 * The opportunity form's rules that are not layout (owner, Oct 1).
 *
 * - Assignee: required, no default (the office creates opportunities for others). A new
 *   opportunity needs one; an update may leave it out (unchanged) but may not clear it. The
 *   form shows ASSIGNEE_REQUIRED under the box and keeps Create / Save off; saveOpportunity
 *   refuses with the same text.
 * - Customer, site and contact (owner, Oct 2: "require the customer name, address and one
 *   contact and site for an opportunity"): every opportunity names its customer
 *   (OPP_CUSTOMER_REQUIRED) and its site, the way a ticket does (lib/ticket-form.ts siteProblem /
 *   autoSiteId): one site is picked automatically, several must be picked, none must be added
 *   first (OPP_SITE_NEEDED). The customer must be reachable by the customer rule itself
 *   (lib/crm-account.ts hasContactMethod; OPP_CUSTOMER_NO_CONTACT for older data saved before
 *   it). The form keeps Create / Save off and the server (saveOpportunity) refuses the same.
 * - "Start a bid": the /estimate prefill (lib/estimate-search.ts) from the opportunity.
 * - "Start a ticket": /service?new=1&opportunity=<id>; the new-ticket form fills the customer,
 *   the site and the description (ticketSeedFromOpportunity) and the ticket keeps the
 *   opportunity as service_jobs.from_opportunity_id.
 */
import { BID_NOTES_MAX } from "@/lib/inspection";
import type { EstimateSearch } from "@/lib/estimate-search";
import type { ServiceSearch } from "@/lib/service-search";

type BidPrefill = Pick<
  EstimateSearch,
  "pfName" | "pfOwner" | "pfAccount" | "pfSite" | "pfNotes" | "opportunity"
>;

export { autoSiteId, siteProblem, siteRequiredMessage } from "@/lib/ticket-form";
import { siteProblem, TICKET_DESCRIPTION_MAX } from "@/lib/ticket-form";

/**
 * The problem with an opportunity's assignee, or null. Since Oct 7 there is none: the front
 * desk logs a call without a person on it (owner: "they can put them in w/o assignment and then
 * the managers/owners can see that as a need assignment"), and the opportunity sits under
 * Unassigned on Work Overview until someone is picked. Before (Oct 1) an assignee was required;
 * the shape stays so the form and the server keep one place to ask.
 */
export function assigneeProblem(_input: {
  id?: string | null | undefined;
  assignee_id?: string | null | undefined;
}): string | null {
  return null;
}

/**
 * Who the Assignee box offers (audit, Nov 4). The write rule is the database's
 * (crm_opportunities_write: Customers access, or the assignee), so a user without Customers
 * access — an Estimate-only user, who reads every opportunity — can only make or keep an
 * opportunity their own: the box offers themselves alone (and the current assignee, so a saved
 * one still reads), instead of a refusal after the form is filled. Admins and managers have
 * Customers access by the rule itself.
 */
export function assigneeChoices<T extends { id: string }>(
  options: readonly T[],
  who: {
    me: string | null | undefined;
    mayAssignOthers: boolean;
    current?: string | null | undefined;
  },
): T[] {
  if (who.mayAssignOthers) return [...options];
  return options.filter((o) => o.id === who.me || (!!who.current && o.id === who.current));
}
/** Under the Assignee box for a user who may only assign to themselves. */
export const ASSIGNEE_ONLY_SELF = "Without Customers access you can only assign it to yourself.";
/** The read-only line for an opportunity the viewer may not change. */
export const OPP_READ_ONLY = "Only Customers access or the assignee can change this opportunity.";
/** May this viewer change the opportunity? New ones: yes (the server decides the assignee). */
export function mayWriteOpportunity(
  viewer: { id?: string | null | undefined; hasCustomers: boolean },
  opp: { assignee_id: string | null } | null,
): boolean {
  if (!opp || viewer.hasCustomers) return true;
  return !!viewer.id && opp.assignee_id === viewer.id;
}

export const OPP_CUSTOMER_REQUIRED = "Pick or add the customer";
export const OPP_SITE_NEEDED = "Add a property to this customer first";
/** The customer rule (hasContactMethod) for a customer saved before it (older data). */
export const OPP_CUSTOMER_NO_CONTACT = "This customer needs a phone or an email first";

/**
 * The problem with an opportunity's site, or null: every opportunity has one. Without a
 * customer there is none to pick (OPP_CUSTOMER_REQUIRED); a customer with no live site needs one
 * added; with several, one picked; the only one is the one.
 */
export function opportunitySiteProblem(input: {
  account_id: string | null | undefined;
  site_id: string | null | undefined;
  siteCount: number;
}): string | null {
  if (!input.account_id) return OPP_CUSTOMER_REQUIRED;
  if (input.site_id) return null;
  if (input.siteCount === 0) return OPP_SITE_NEEDED;
  return siteProblem({ siteCount: input.siteCount, site_id: input.site_id });
}

/**
 * The opportunity's customer side, or null: the customer, a way to reach them
 * (`hasContact`: hasContactMethod on the account; null / left out = not known yet), the site.
 */
export function opportunityProblem(input: {
  account_id: string | null | undefined;
  site_id: string | null | undefined;
  siteCount: number;
  hasContact?: boolean | null | undefined;
}): string | null {
  if (!input.account_id) return OPP_CUSTOMER_REQUIRED;
  if (input.hasContact === false) return OPP_CUSTOMER_NO_CONTACT;
  return opportunitySiteProblem(input);
}

/**
 * "Start a bid" (every status): a NEW bid named after the opportunity, its customer (name,
 * linked profile and site, as the inspection hand-off links them) and the description as the
 * bid's notes. Only non-empty values are passed.
 */
export function bidPrefillFromOpportunity(o: {
  /** The opportunity's id: the bid links back to it once saved (`opportunity=`). */
  id?: string;
  title: string;
  account_id: string | null;
  account_name: string | null;
  site_id: string | null;
  description: string | null;
}): BidPrefill {
  const out: BidPrefill = {
    pfName: o.title.trim() || "Untitled bid",
  };
  const owner = (o.account_name ?? "").trim();
  if (owner) out.pfOwner = owner;
  if (o.account_id) {
    out.pfAccount = o.account_id;
    if (o.site_id) out.pfSite = o.site_id;
  }
  const notes = (o.description ?? "").trim();
  if (notes) out.pfNotes = notes.length > BID_NOTES_MAX ? notes.slice(0, BID_NOTES_MAX) : notes;
  // The new bid links back: /estimate writes its id on this opportunity once it is saved
  // (opportunities.functions.ts linkBid; audit, Oct 2: bid_id was never written).
  if (o.id) out.opportunity = o.id;
  return out;
}

/**
 * "Start a ticket" (every status; those who create tickets — managesTickets): a new ticket that
 * carries the opportunity. /service loads it and fills the form (ticketSeedFromOpportunity).
 */
export function ticketPrefillFromOpportunity(o: { id: string }): ServiceSearch {
  return { new: 1, opportunity: o.id };
}

/**
 * The new ticket's description (the opportunity's, else its title; a ticket's description holds
 * TICKET_DESCRIPTION_MAX) and the link back (service_jobs.from_opportunity_id). The customer and
 * the site come from the opportunity the way the Customers page's "New ticket" passes them.
 */
export function ticketSeedFromOpportunity(o: {
  id: string;
  title: string;
  description: string | null;
}): { description: string; from_opportunity_id: string } {
  const text = (o.description ?? "").trim() || o.title.trim();
  return {
    description: text.slice(0, TICKET_DESCRIPTION_MAX),
    from_opportunity_id: o.id,
  };
}

/** The ticket's line under "Opened …". */
export const fromOpportunityLabel = (title: string) => `From opportunity: ${title}`;
/** The opportunity's link to a ticket started from it. */
export const ticketLinkLabel = (n: number) => `Ticket #${n}`;

/**
 * Won / Lost / No response end the follow-up reminders. From Oct 2 to Oct 12 they were an
 * admin's or a manager's (a rep could end their own reminders); owner decision, Oct 12: anyone
 * who may edit the opportunity sets any status — people close opportunities to clear their
 * board, and the status log (crm_opportunity_events) records who and when. The manager-only
 * rule is gone from the form, the server (saveOpportunity / setOpportunityStatus) and the
 * database (20261012100000 drops crm_opportunities_closing_rule).
 */
export const OPP_CLOSING_STATUSES: readonly string[] = ["won", "lost", "no_response"];

/**
 * The line beside "Create opportunity": creating an assigned opportunity starts the assignee's
 * reminders, except at Won / Lost / No response, which start none (audit, Oct 2: the hint
 * promised reminders for a new opportunity created as Won).
 */
export function createReminderHint(input: {
  status: string;
  assignee_id: string | null | undefined;
}): string | null {
  if (!input.assignee_id) return null;
  if (OPP_CLOSING_STATUSES.includes(input.status))
    return "Created at this status, it starts no follow-up reminders.";
  return "Creating it starts the assignee's follow-up reminders.";
}

/**
 * The amount in the form's box when the saved amount changed under it (Nov 30, 2026; the audit
 * of that day, 14d). The plan a public Roof Care request started is signed at another price
 * than the page showed, and the database puts the plan's price on the opportunity while its
 * form is open. An amount nobody typed over follows what is saved, so the box shows it and a
 * later Save does not put the old amount back. One somebody typed stays theirs.
 */
export function amountFollowsSaved(inBox: number, savedWas: number, savedNow: number): number {
  return inBox === savedWas ? savedNow : inBox;
}

/**
 * "Referred by" as it is saved (owner, Nov 18: "add a form on an opp shows who referred the
 * customer"): left out = kept as it is (undefined), so a caller that knows nothing of the box
 * never wipes the credit; blank clears it (null); otherwise the name, trimmed.
 */
export const REFERRED_BY_MAX = 120;
export function cleanReferredBy(v: string | null | undefined): string | null | undefined {
  if (v === undefined) return undefined;
  const name = (v ?? "").trim();
  return name === "" ? null : name;
}
