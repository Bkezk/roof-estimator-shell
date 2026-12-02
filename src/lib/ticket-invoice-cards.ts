/**
 * Which cards the ticket's invoice block shows (components/service/invoice-block.tsx).
 *
 * Owner, Dec 2, 2026 ("7. go"): a ticket that was Authorized or Invoiced and was moved back, so
 * it is Done again WITH an invoice, showed the Invoice card and no "Needs authorization". Its
 * buttons (Finalise, Make the invoice, Another invoice) all answered "Authorize the ticket
 * first", and nothing on the page authorized it. Now a Done ticket always shows the Needs
 * authorization card, with the Invoice card under it when the ticket has an invoice.
 *
 * Everything else is as it was: an inspection that ends at its sign-off shows its own card once
 * it is authorized, and a ticket shows the Invoice card from Authorized on, or whenever it has
 * an invoice. Pure.
 */
import { endsAtAuthorized, INVOICE_STAGES } from "@/lib/ticket-stage";

export type InvoiceCardKind = "authorize" | "invoice" | "bill-inspection";

export function invoiceCardsFor(job: {
  stage: string;
  service_type: string | null | undefined;
  invoice_id?: string | null | undefined;
}): InvoiceCardKind[] {
  const hasInvoice = !!job.invoice_id;
  if (job.stage === "done") return hasInvoice ? ["authorize", "invoice"] : ["authorize"];
  if (endsAtAuthorized(job.service_type, hasInvoice))
    return job.stage === "authorized" ? ["bill-inspection"] : [];
  if (!INVOICE_STAGES.includes(job.stage) && !hasInvoice) return [];
  return ["invoice"];
}
