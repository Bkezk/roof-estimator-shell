/**
 * The header search (owner, Oct 6; the pure parts are in global-search.ts). Every kind is read
 * with the caller's own client, so row security decides what comes back for each role; a kind
 * that fails (a table the role may not read, a network blip) is reported by name rather than
 * hiding the whole result or failing it (owner: bugs surface loudly).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import { bidKindLabel } from "@/lib/bid-kind";
import {
  DOCUMENT_SOURCE_COLUMN,
  isUploadedDocument,
  sourceColumnMissing,
  UPLOADED_SEARCH_TAG,
} from "@/lib/document-upload";
import {
  hitRoute,
  parseGlobalQuery,
  rankHits,
  searchFilter,
  searchStatusLabel,
  SEARCH_LIMIT,
  SEARCH_MAX_LEN,
  type SearchHit,
  type SearchKind,
} from "@/lib/global-search";
import { STAGE_LABELS, type ServiceStage } from "@/lib/service.functions";

export interface GlobalSearchResult {
  hits: SearchHit[];
  /** Kinds that could not be searched, with the database's reason. */
  errors: Array<{ kind: SearchKind; message: string }>;
}

type Row = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
/** The name inside a jsonb party (invoices.bill_to / property). */
const jsonName = (v: unknown) =>
  v && typeof v === "object" ? s((v as { name?: unknown }).name) : "";
const joinParts = (...parts: Array<string | null | undefined>) =>
  parts
    .map((p) => s(p))
    .filter(Boolean)
    .join(" · ");

/** What a document's result reads; `source` rides beside it through a loose cast. */
const DOCUMENT_SEARCH_COLUMNS =
  "id, title, kind, account_id, updated_at, bid_id, service_job_id" as const;

export const globalSearch = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ q: z.string().max(SEARCH_MAX_LEN) }).parse(d))
  .handler(async ({ data, context }): Promise<GlobalSearchResult> => {
    const q = parseGlobalQuery(data.q);
    if (q.tooShort) return { hits: [], errors: [] };
    const sb = context.supabase;
    const errors: GlobalSearchResult["errors"] = [];
    const hits: SearchHit[] = [];

    // Each kind on its own, so one failure does not take the others with it.
    const read = async (
      kind: SearchKind,
      run: () => PromiseLike<{ data: unknown; error: { message: string } | null }>,
    ) => {
      try {
        const r = await run();
        if (r.error) {
          errors.push({ kind, message: r.error.message });
          return [] as Row[];
        }
        return (r.data ?? []) as Row[];
      } catch (e) {
        errors.push({ kind, message: e instanceof Error ? e.message : String(e) });
        return [] as Row[];
      }
    };

    const [tickets, accounts, sites, contacts, opps, bids, invoices, vendors, documents] =
      await Promise.all([
        read("ticket", () =>
          sb
            .from("service_jobs")
            .select(
              "id, number, customer_name, site_name, description, stage, job_number, po_number, scheduled_date",
            )
            .is("deleted_at", null)
            .or(searchFilter("ticket", q))
            .order("number", { ascending: false })
            .limit(SEARCH_LIMIT),
        ),
        read("customer", () =>
          sb
            .from("crm_accounts")
            .select("id, name, contact_name, city, state")
            .is("deleted_at", null)
            .or(searchFilter("customer", q))
            .order("name")
            .limit(SEARCH_LIMIT),
        ),
        read("property", () =>
          sb
            .from("crm_sites")
            .select("id, name, address1, city, state, account_id")
            .is("deleted_at", null)
            .or(searchFilter("property", q))
            .order("name")
            .limit(SEARCH_LIMIT),
        ),
        read("contact", () =>
          sb
            .from("crm_contacts")
            .select("id, name, email, mobile, office_phone, position, account_id")
            .is("deleted_at", null)
            .or(searchFilter("contact", q))
            .order("name")
            .limit(SEARCH_LIMIT),
        ),
        read("opportunity", () =>
          sb
            .from("crm_opportunities")
            .select("id, title, status, account_id")
            .is("deleted_at", null)
            .or(searchFilter("opportunity", q))
            .order("updated_at", { ascending: false })
            .limit(SEARCH_LIMIT),
        ),
        read("bid", () =>
          sb
            .from("bids")
            .select("id, name, kind, status, updated_at, account_id")
            .is("deleted_at", null)
            .or(searchFilter("bid", q))
            .order("updated_at", { ascending: false })
            .limit(SEARCH_LIMIT),
        ),
        read("invoice", () =>
          sb
            .from("invoices")
            .select("id, number, display_number, status, bill_to, property, total")
            .or(searchFilter("invoice", q))
            .order("number", { ascending: false })
            .limit(SEARCH_LIMIT),
        ),
        read("vendor", () =>
          sb
            .from("vendors")
            .select("id, name, city, state")
            .is("archived_at", null)
            .or(searchFilter("vendor", q))
            .order("name")
            .limit(SEARCH_LIMIT),
        ),
        // Documents (owner, Oct 26) by title; row security (documents_access) decides who finds them.
        // An uploaded PDF (Dec 2, 2026) is found by its name too: `source` says which it is, and
        // a database that does not have the column yet reads every document as a made one.
        read("document", async () => {
          const ask = (withSource: boolean) =>
            sb
              .from("documents")
              .select(
                (withSource
                  ? `${DOCUMENT_SEARCH_COLUMNS}, ${DOCUMENT_SOURCE_COLUMN}`
                  : DOCUMENT_SEARCH_COLUMNS) as typeof DOCUMENT_SEARCH_COLUMNS,
              )
              .is("deleted_at", null)
              .or(searchFilter("document", q))
              .order("updated_at", { ascending: false })
              .limit(SEARCH_LIMIT);
          const first = await ask(true);
          return first.error && sourceColumnMissing(first.error) ? ask(false) : first;
        }),
      ]);

    // An uploaded PDF on a bid opens that bid: a trade bid on Trade Bids, never the estimator.
    const uploadBidIds = [
      ...new Set(
        documents
          .filter((r) => isUploadedDocument(r))
          .map((r) => s(r["bid_id"]))
          .filter(Boolean),
      ),
    ];
    const uploadBidKind = new Map<string, string>();
    if (uploadBidIds.length) {
      const { data: kinds } = await sb.from("bids").select("id, kind").in("id", uploadBidIds);
      for (const b of (kinds ?? []) as Row[]) uploadBidKind.set(s(b["id"]), s(b["kind"]));
    }

    // Customer names for the rows that only carry an account id.
    const accountIds = [
      ...new Set(
        [...sites, ...contacts, ...opps, ...bids, ...documents]
          .map((r) => s(r["account_id"]))
          .filter(Boolean),
      ),
    ];
    const accountName = new Map<string, string>();
    if (accountIds.length) {
      const { data: names } = await sb.from("crm_accounts").select("id, name").in("id", accountIds);
      for (const a of (names ?? []) as Row[]) accountName.set(s(a["id"]), s(a["name"]));
    }
    const nameOf = (r: Row) => accountName.get(s(r["account_id"])) ?? "";

    for (const r of tickets) {
      const stage = STAGE_LABELS[s(r["stage"]) as ServiceStage] ?? s(r["stage"]);
      hits.push({
        kind: "ticket",
        id: s(r["id"]),
        title: `#${String(r["number"] ?? "")} ${s(r["customer_name"])}`.trim(),
        subtitle: joinParts(
          s(r["description"]),
          s(r["site_name"]),
          stage,
          s(r["job_number"]) ? `Job # ${s(r["job_number"])}` : null,
          s(r["po_number"]) ? `PO # ${s(r["po_number"])}` : null,
        ),
        ...hitRoute("ticket", { id: s(r["id"]) }),
      });
    }
    for (const r of accounts)
      hits.push({
        kind: "customer",
        id: s(r["id"]),
        title: s(r["name"]),
        subtitle: joinParts(
          s(r["contact_name"]),
          [s(r["city"]), s(r["state"])].filter(Boolean).join(", "),
        ),
        ...hitRoute("customer", { id: s(r["id"]) }),
      });
    for (const r of sites)
      hits.push({
        kind: "property",
        id: s(r["id"]),
        title: s(r["name"]),
        subtitle: joinParts(
          nameOf(r),
          [s(r["address1"]), s(r["city"]), s(r["state"])].filter(Boolean).join(", "),
        ),
        ...hitRoute("property", { id: s(r["id"]), account_id: s(r["account_id"]) || null }),
      });
    for (const r of contacts)
      hits.push({
        kind: "contact",
        id: s(r["id"]),
        title: s(r["name"]),
        subtitle: joinParts(
          nameOf(r),
          s(r["position"]),
          s(r["mobile"]) || s(r["office_phone"]),
          s(r["email"]),
        ),
        ...hitRoute("contact", { id: s(r["id"]), account_id: s(r["account_id"]) || null }),
      });
    for (const r of opps)
      hits.push({
        kind: "opportunity",
        id: s(r["id"]),
        title: s(r["title"]),
        subtitle: joinParts(nameOf(r), searchStatusLabel("opportunity", s(r["status"]))),
        ...hitRoute("opportunity", { id: s(r["id"]) }),
      });
    for (const r of bids)
      hits.push({
        kind: "bid",
        id: s(r["id"]),
        title: s(r["name"]),
        subtitle: joinParts(nameOf(r), searchStatusLabel("bid", s(r["status"]))),
        // A trade bid's tag says so (the kind's own reads "Project Bid").
        ...(s(r["kind"]) === "trade" ? { tag: bidKindLabel("trade") } : {}),
        ...hitRoute("bid", { id: s(r["id"]), bid_kind: s(r["kind"]) }),
      });
    for (const r of invoices)
      hits.push({
        kind: "invoice",
        id: s(r["id"]),
        title: `Invoice ${s(r["display_number"]) || String(r["number"] ?? "")}`,
        subtitle: joinParts(
          jsonName(r["bill_to"]),
          jsonName(r["property"]),
          searchStatusLabel("invoice", s(r["status"])),
        ),
        ...hitRoute("invoice", { id: s(r["id"]) }),
      });
    for (const r of vendors)
      hits.push({
        kind: "vendor",
        id: s(r["id"]),
        title: s(r["name"]),
        subtitle: [s(r["city"]), s(r["state"])].filter(Boolean).join(", "),
        ...hitRoute("vendor", { id: s(r["id"]) }),
      });
    for (const r of documents) {
      const uploaded = isUploadedDocument(r);
      const onBid = s(r["kind"]) === "bid";
      hits.push({
        kind: "document",
        id: s(r["id"]),
        title: s(r["title"]),
        subtitle: joinParts(
          nameOf(r),
          uploaded
            ? onBid
              ? "Uploaded to a bid"
              : "Uploaded to a ticket"
            : onBid
              ? "Bid document"
              : "Ticket document",
        ),
        // An uploaded PDF says so, and opens its ticket or bid, never the editor.
        ...(uploaded ? { tag: UPLOADED_SEARCH_TAG } : {}),
        ...hitRoute("document", {
          id: s(r["id"]),
          uploaded,
          bid_id: s(r["bid_id"]) || null,
          service_job_id: s(r["service_job_id"]) || null,
          bid_kind: uploadBidKind.get(s(r["bid_id"])) ?? null,
        }),
      });
    }

    return { hits: rankHits(hits, q), errors };
  });
