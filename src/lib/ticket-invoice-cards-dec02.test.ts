/**
 * A Done ticket that still has an invoice can be authorized again (owner, Dec 2, 2026: "also
 * check for other dead ends like this and stop workflows in their tracks", then "7. go").
 *
 * A ticket that was Authorized or Invoiced and was moved back, so it is Done again WITH an
 * invoice, showed the Invoice card and no "Needs authorization", while Finalise, Make the
 * invoice and Another invoice all answered "Authorize the ticket first". Now a Done ticket
 * always shows the Needs authorization card, with its Invoice card under it when it has one.
 *
 * On the code before, the rule file is not there and the card's own line read
 * `if (job.stage === "done" && !job.invoice_id)`.
 *
 * Every number below is made up.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { invoiceCardsFor } from "@/lib/ticket-invoice-cards";
import { INVOICE_NEEDS_AUTH, INVOICE_STAGES } from "@/lib/ticket-stage";

const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");
const INVOICE = "99999999-9999-4999-8999-999999999999";

describe("the dead end: Done again, with an invoice", () => {
  it("the server refuses to finalise or make an invoice on a Done ticket", () => {
    expect(INVOICE_STAGES).not.toContain("done");
    expect(INVOICE_NEEDS_AUTH).toContain("Authorize the ticket first");
    const fn = flat(read("src/lib/invoices.functions.ts"));
    // Finalise, and Make the invoice / Another invoice (both make it through createInvoiceFor).
    expect(fn).toContain("return INVOICE_STAGES.includes(stage) ? null : INVOICE_NEEDS_AUTH;");
    expect(fn).toContain(
      "if (!INVOICE_STAGES.includes(job.stage)) throw new Error(INVOICE_NEEDS_AUTH);",
    );
  });
  it("so the page shows Needs authorization, and the Invoice card under it", () => {
    expect(invoiceCardsFor({ stage: "done", service_type: "repair", invoice_id: INVOICE })).toEqual(
      ["authorize", "invoice"],
    );
  });
  it("the same for a billed inspection moved back to Done", () => {
    expect(
      invoiceCardsFor({ stage: "done", service_type: "inspection", invoice_id: INVOICE }),
    ).toEqual(["authorize", "invoice"]);
  });
});

describe("everything else is as it was", () => {
  it("Done with no invoice: Needs authorization alone", () => {
    for (const service_type of ["repair", "warranty", "other", "inspection"])
      expect(invoiceCardsFor({ stage: "done", service_type, invoice_id: null })).toEqual([
        "authorize",
      ]);
  });
  it("Authorized, Invoiced, Closed: the Invoice card", () => {
    for (const stage of ["authorized", "invoiced", "closed"])
      expect(invoiceCardsFor({ stage, service_type: "repair" })).toEqual(["invoice"]);
  });
  it("Open or Scheduled: nothing, unless the ticket already has an invoice", () => {
    for (const stage of ["open", "scheduled"]) {
      expect(invoiceCardsFor({ stage, service_type: "repair" })).toEqual([]);
      expect(invoiceCardsFor({ stage, service_type: "repair", invoice_id: INVOICE })).toEqual([
        "invoice",
      ]);
    }
  });
  it("an inspection nobody billed: its own card once authorized, nothing before", () => {
    expect(invoiceCardsFor({ stage: "authorized", service_type: "inspection" })).toEqual([
      "bill-inspection",
    ]);
    expect(invoiceCardsFor({ stage: "scheduled", service_type: "inspection" })).toEqual([]);
  });
  it("a billed inspection past Done is billed like any ticket", () => {
    expect(
      invoiceCardsFor({ stage: "authorized", service_type: "inspection", invoice_id: INVOICE }),
    ).toEqual(["invoice"]);
  });
});

describe("the card (components/service/invoice-block.tsx)", () => {
  const block = flat(read("src/components/service/invoice-block.tsx"));
  it("asks the rule and draws each card it names, in order", () => {
    expect(block).toContain("const cards = invoiceCardsFor(job);");
    expect(block).toContain("if (cards.length === 0) return null;");
    expect(block).toContain("<AuthorizeCard key={card} job={job} signOff={signOff} />");
    expect(block).toContain("<InvoiceCard key={card} job={job} />");
    expect(block).not.toContain('job.stage === "done" && !job.invoice_id');
  });
  it("someone who cannot authorize sees the words they saw before on a Done ticket", () => {
    const auth = block.slice(
      block.indexOf("function AuthorizeCard("),
      block.indexOf("function InvoiceCard("),
    );
    expect(auth).toContain("{managesTickets(profile) ? (");
    expect(auth).toContain("Mark authorized");
    expect(auth).toContain("Waiting for a manager to authorize it.");
  });
  it("the two cards can be told apart on the page", () => {
    expect(block).toContain('data-invoice-card="authorize"');
    expect(block).toContain('data-invoice-card="invoice"');
  });
  it("the ticket page still leads with the block while the ticket is Done", () => {
    const page = read("src/components/service-page.tsx");
    expect(page).toContain('{jobStage === "done" && <InvoiceBlock job={job} />}');
  });
});
