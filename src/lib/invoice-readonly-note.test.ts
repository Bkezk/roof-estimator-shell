/**
 * Owner, Oct 8: "i dont see how you can edit an invoice" (on 6006, which is void). Only a draft
 * is edited; a final, sent or paid invoice is frozen and a void one stays on record. The page now
 * says so where the editor would be, and what to do instead.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PAID_INVOICE_NOTE, PART_PAID_INVOICE_NOTE } from "@/lib/invoice-payment";

const ed = readFileSync("src/components/service/invoice-editor.tsx", "utf8");
// Whitespace folded: the page wraps its sentences across lines.
const final = ed
  .slice(ed.indexOf("function FinalInvoice("), ed.indexOf("// ---- Dialogs"))
  .replace(/\s+/g, " ");

describe("a finished invoice says why it cannot be edited", () => {
  it("final / sent: only a draft is edited; void it and make a new one", () => {
    // Nov 9: Sent is a stamp, so the note is the final invoice's alone.
    // Nov 9 (paid means paid in full): the Void wording only while no payment is on record.
    expect(final).toContain('{status === "final" && !hasPayment(inv) && (');
    // Rewritten Dec 2, 2026 (owner: "20. go"): the note is a constant now, and it also says
    // how the payment is taken off (lib/invoice-payment.ts).
    expect(final).toContain("{PART_PAID_INVOICE_NOTE}");
    expect(PART_PAID_INVOICE_NOTE).toContain(
      "This invoice is final with a payment recorded, so it can't be edited or voided.",
    );
    expect(final).toContain("<li>Not sent yet</li>");
    expect(final).toContain(
      "This invoice is {STATUS_LABELS[status].toLowerCase()}, so it can't be edited. To change it, Void it below and make a new invoice from the ticket.",
    );
  });
  it("paid: it can't be edited (a paid invoice is not voided)", () => {
    // Rewritten Dec 2, 2026 (owner: "20. go"): the note is a constant now, and it also says
    // how the payment is taken off (lib/invoice-payment.ts).
    expect(final).toContain("{PAID_INVOICE_NOTE}");
    expect(PAID_INVOICE_NOTE).toContain(
      "This invoice is paid, so it can't be edited. A correction goes through Sage.",
    );
  });
  it("void: bill the ticket from its invoice card", () => {
    expect(final).toContain(
      "This invoice is void. It stays on record under its number and is left out of the Sage export. To bill this ticket, open it (the title above) and choose Make the invoice.",
    );
  });
});
