import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type { PlanWaitingForPayment } from "@/lib/roof-care-pay-notice";
import type { CareTicketToAnnounce } from "@/lib/roof-care-ticket-announce";

// Generated RPC metadata omits SQL nullability and selects the oldest overload.
// Keep the application contracts aligned with the checked-in SQL migrations.
type Functions = Database["public"]["Functions"];
type NullableArgs<T, K extends keyof T> = Omit<T, K> & {
  [P in K]: T[P] | null;
};
type NotifyFlags = {
  notify_email: boolean;
  notify_push: boolean;
  notify_leads: boolean;
  notify_opportunities: boolean;
  notify_service: boolean;
  notify_bids: boolean;
  notify_storms: boolean;
};
type RpcContracts = {
  save_contact_with_sites: {
    Args: { p_contact: Json; p_site_ids?: string[] | null };
    Returns: Json;
  };
  hold_followup: {
    Args: NullableArgs<Functions["hold_followup"]["Args"], "p_until" | "p_reason">;
    Returns: Json;
  };
  followup_sync_upsert: {
    Args: NullableArgs<Functions["followup_sync_upsert"]["Args"], "p_account_id" | "p_due_date">;
    Returns: Json;
  };
  set_ticket_stage_from_invoice: {
    Args: NullableArgs<Functions["set_ticket_stage_from_invoice"]["Args"], "p_invoice">;
    Returns: undefined;
  };
  set_my_notify_prefs: {
    Args: {
      p_email: boolean | null;
      p_push: boolean | null;
      p_leads: boolean | null;
      p_opportunities: boolean | null;
      p_service: boolean | null;
      p_bids: boolean | null;
      p_storms: boolean | null;
    };
    Returns: NotifyFlags[];
  };
  // 20261120700000_roof_care_ticket_notices.sql: a ticket with nobody on it, no date, or whose
  // plan inspection could not be read comes back with those columns null.
  roof_care_ticket_announce_claim: {
    Args: { p_ids?: string[] | null };
    Returns: CareTicketToAnnounce[];
  };
  // 20261124700000_notice_fine_choices.sql (owner, Nov 24: which notices, one by one;
  // notice-types.ts). The recipients read hands back each person's off list next to their
  // switches: absent until that migration is applied, and then nothing is off.
  notify_recipients: {
    Args: Functions["notify_recipients"]["Args"];
    Returns: (Functions["notify_recipients"]["Returns"][number] & {
      notify_off?: string[] | null;
    })[];
  };
  // The save of a person's own off list: the list goes in whole and comes back as kept.
  set_my_notify_off: {
    Args: { p_off: string[] };
    Returns: string[];
  };
  // 20261124960000_roof_care_pay_notice.sql (owner, Nov 24: a plan that is signed and not paid).
  // The plans to tell now, each stamped as told in the same statement. The server's alone.
  roof_care_pay_notice_claim: {
    Args: {
      p_plan?: string | null;
      p_days?: number | null;
      // 20261124970000: the reminders go only with the morning run; a card plan waits first.
      p_reminders?: boolean | null;
      p_card_wait?: number | null;
    };
    Returns: PlanWaitingForPayment[];
  };
  roof_care_pay_notice_release: {
    Args: { p_plan: string; p_was: string | null };
    Returns: undefined;
  };
  // 20261125100000_card_and_bank_payments.sql (the audit of Nov 25, number 3): a payment that
  // came from a bank account is recorded as one (p_bank). The server's alone.
  roof_care_card_paid: {
    Args: {
      p_plan: string;
      p_amount: number;
      p_ref: string;
      p_on?: string | null;
      p_bank?: boolean | null;
    };
    Returns: string;
  };
  // The same file: a bank payment that started ('started') or did not go through ('failed').
  // Answers 'started', 'already', 'not_waiting', 'cleared' or 'none'. The server's alone.
  roof_care_bank_pending: {
    Args: { p_plan: string; p_ref: string; p_amount: number | null; p_step: string };
    Returns: string;
  };
  // 20261124980000: a manager corrects a plan's roof size. The answer is the record of the
  // change, read strictly by readSizeChange.
  roof_care_correct_size: {
    Args: {
      p_plan: string;
      p_sqft: number;
      p_shown_price?: number | null;
      p_note?: string | null;
    };
    Returns: unknown;
  };
  // 20261124990000: the refund for a roof found smaller after the plan was paid was sent. The
  // database works the amount; the answer is the record it kept.
  // 20261125200000: it is told the amount the screen showed, and refuses when what is owed has
  // changed since.
  roof_care_size_refund_sent: {
    Args: {
      p_plan: string;
      p_on: string;
      p_ref?: string | null;
      p_shown_amount?: number | null;
    };
    Returns: unknown;
  };
  // 20261125200000: what a corrected size would do, before Save: the same arithmetic and the
  // same refusals as roof_care_correct_size. Read strictly by readSizeOffer.
  roof_care_size_offer: {
    Args: { p_plan: string; p_sqft: number };
    Returns: unknown;
  };
  // 20261202910000_roof_care_unskip.sql (owner, Dec 2, 2026: "15. go"): a manager or an admin
  // undoes a skip. The answer says which ticket came back or was made; read by readUnskip.
  roof_care_unskip: {
    Args: { p_visit: string };
    Returns: unknown;
  };
  // 20261125400000_job_link_undo.sql (Nov 26, the audit's 21). Unlink takes the opportunity's
  // status back when that ticket's link was what moved it and nothing has moved it since.
  undo_opportunity_from_ticket: {
    Args: { p_job: string; p_opp: string };
    Returns: unknown;
  };
  // The same migration: did this opportunity come from a public Roof Care request? Such a one
  // turns Won when its plan is paid, never by a linked ticket.
  opportunity_from_care_request: {
    Args: { p_opp: string };
    Returns: boolean;
  };
  // 20261201300000_profiles_nav_dots.sql (owner, Dec 1, 2026: a small coloured dot beside a
  // menu option; nav-dots.ts). The save of a person's own dots: the whole map goes in and comes
  // back as kept.
  set_my_nav_dots: {
    Args: { p_dots: Json };
    Returns: Json;
  };
  // 20261202800000_ticket_closes_itself.sql (owner, Dec 2, 2026: a ticket closes by itself when
  // its last invoice is paid; ticket-auto-close.ts). The database looks at the ticket and its
  // invoices and answers what it did: 'closed', 'invoiced', or null for nothing.
  ticket_stage_from_payment: {
    Args: { p_job: string; p_cause?: string | null };
    Returns: string | null;
  };
  // 20261204400000_ticket_last_work.sql (owner, Dec 4, 2026: "go on 1"; ticket-in-progress.ts).
  // Each asked ticket's latest field work, one row per ticket that has any.
  ticket_last_work: {
    Args: { p_ids: string[] };
    Returns: { service_job_id: string; at: string; kind: string; hours: number | null }[];
  };
};
type RpcDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Omit<Functions, keyof RpcContracts> & RpcContracts;
  };
};

/** Same client and credentials; only SQL RPC metadata is corrected. */
export function databaseRpc(client: SupabaseClient<Database>) {
  return (client as unknown as SupabaseClient<RpcDatabase>).rpc.bind(client);
}

/**
 * `buildings_search` (20261110211000_building_search_and_fk_indexes.sql): the read-only twin of
 * `buildings` that the Roofs & Storms text search reads, so the trigram index can be used (under
 * row security an `ilike` cannot be an index condition on the table itself). Same columns and
 * the same access rule, so it is typed as the table; the generated types do not list it.
 */
export function buildingsSearchTable(client: SupabaseClient<Database>) {
  return client.from("buildings_search" as "buildings");
}

type Tables = Database["public"]["Tables"];
type Profiles = Tables["profiles"];
type NoticeChoicesDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Omit<Tables, "profiles"> & {
      profiles: Omit<Profiles, "Row"> & { Row: Profiles["Row"] & { notify_off: string[] } };
    };
  };
};

/**
 * `profiles.notify_off` (20261124700000_notice_fine_choices.sql): the notice types a person
 * turned off, which the generated types do not list yet. The same table, client and row rules;
 * only the one column is added to what a select may name. Until the migration is applied a
 * select that names it comes back as an error, which every caller reads as "nothing is off".
 */
export function profilesWithNotifyOff(client: SupabaseClient<Database>) {
  return (client as unknown as SupabaseClient<NoticeChoicesDatabase>).from("profiles");
}

type NavDotsDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Omit<Tables, "profiles"> & {
      profiles: Omit<Profiles, "Row"> & { Row: Profiles["Row"] & { nav_dots: Json } };
    };
  };
};

/**
 * `profiles.nav_dots` (20261201300000_profiles_nav_dots.sql; owner, Dec 1, 2026): a person's own
 * menu dots, which the generated types do not list. The same table, client and row rules; only
 * the one column is added to what a select may name (a loose cast). Until the migration is
 * applied a select that names it comes back as an error, which the caller reads as "no dots".
 */
export function profilesWithNavDots(client: SupabaseClient<Database>) {
  return (client as unknown as SupabaseClient<NavDotsDatabase>).from("profiles");
}

type StepLateMark = { opportunity_id: string; told_at: string };
type StepLateDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Tables & {
      step_late_marks: {
        Row: StepLateMark;
        Insert: StepLateMark;
        Update: Partial<StepLateMark>;
        Relationships: [];
      };
    };
  };
};

/**
 * `step_late_marks` (20261125400000_job_link_undo.sql): when the last "a step it waits on is
 * late" notice went for an opportunity, one row each, which the generated types do not list
 * yet. The server's alone to read and write (the reminder run). Until the migration is applied
 * a read of it is an error, and the late-step part of the reminder run says so and sends
 * nothing (job-steps.server.ts tellLateSteps).
 */
export function stepLateMarks(client: SupabaseClient<Database>) {
  return (client as unknown as SupabaseClient<StepLateDatabase>).from("step_late_marks");
}
