/**
 * Two sentences that pointed nowhere (owner, Dec 2, 2026: "also check for other dead ends like
 * this and stop workflows in their tracks", then "20. go").
 *
 * a. Changing the customer on a ticket whose invoice is PAID said "Make the invoice void first,
 *    then change the customer", but a paid invoice has no Void button: the payment comes off
 *    first, and that was said only inside Edit payment. Now the refusal uses the delete rule's
 *    own words, and the paid invoice's note says how a payment is taken off.
 * b. An office person who is not a manager has no trash icon and no Done in the stage picker,
 *    and nothing said who has. One muted line by the picker says it. No rule changes.
 *
 * On the code before, the constants read here are not there and the paid refusal said "Make the
 * invoice void first".
 *
 * Every number below is made up.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  PAID_INVOICE_NOTE,
  PART_PAID_INVOICE_NOTE,
  PAYMENT_OFF_HOW,
  hasPayment,
} from "@/lib/invoice-payment";
import { PAYMENT_OFF_THEN_VOID, ticketDeleteProblem } from "@/lib/ticket-delete-rule";
import { customerChangeWarnings, invoiceStopsCustomerChange } from "@/lib/ticket-form";
import {
  DONE_VIA_CLOSEOUT_MESSAGE,
  MANAGER_ONLY_NOTE,
  showsManagerOnlyNote,
  stageChoices,
  stageProblem,
} from "@/lib/ticket-stage";

const read = (p: string) => readFileSync(p, "utf8");
const flat = (s: string) => s.replace(/\s+/g, " ");
const CHANGE = { customer: true, property: true, hadCustomer: true };

describe("a. a paid invoice stands in the way of a change of customer", () => {
  it("the way out is the delete rule's own sentence", () => {
    expect(PAYMENT_OFF_THEN_VOID).toBe(
      "Take the payment off (Edit payment, amount 0), void the invoice",
    );
    expect(
      ticketDeleteProblem(7100, [
        { status: "paid", label: "7100", paid_amount: 250, paid_on: "2026-12-01" },
      ]),
    ).toBe(
      "Ticket #7100 has invoice #7100, so it cannot be deleted. Take the payment off (Edit payment, amount 0), void the invoice, then delete the ticket.",
    );
    expect(invoiceStopsCustomerChange(CHANGE, [{ label: "7100", status: "paid" }])).toBe(
      "This ticket has an invoice that is already paid (invoice 7100). Take the payment off (Edit payment, amount 0), void the invoice, then change the customer.",
    );
  });
  it("no longer tells anyone to void a paid invoice first", () => {
    const said = invoiceStopsCustomerChange(CHANGE, [{ label: "7100", status: "paid" }])!;
    expect(said).not.toContain("Make the invoice void first");
    expect(said).toContain(PAYMENT_OFF_THEN_VOID);
  });
  it("a final invoice with a part payment on it has no Void button either", () => {
    expect(
      invoiceStopsCustomerChange(CHANGE, [{ label: "7100", status: "final", has_payment: true }]),
    ).toBe(
      "This ticket has an invoice that is already final, with a payment on it (invoice 7100). Take the payment off (Edit payment, amount 0), void the invoice, then change the customer.",
    );
  });
  it("a final invoice nobody has paid is voided as before", () => {
    expect(invoiceStopsCustomerChange(CHANGE, [{ label: "7100", status: "final" }])).toBe(
      "This ticket has an invoice that is already final (invoice 7100). Make the invoice void first, then change the customer.",
    );
    expect(
      invoiceStopsCustomerChange(CHANGE, [{ label: "7100", status: "final", has_payment: false }]),
    ).toBe(
      "This ticket has an invoice that is already final (invoice 7100). Make the invoice void first, then change the customer.",
    );
  });
  it("several invoices: the payment is named when one of them holds one", () => {
    expect(
      invoiceStopsCustomerChange(CHANGE, [
        { label: "7100", status: "final" },
        { label: "7100.2", status: "paid" },
      ]),
    ).toBe(
      "This ticket has invoices that are already final (invoice 7100 and 7100.2). Where one has a payment, take it off first (Edit payment, amount 0). Void them, then change the customer.",
    );
    expect(
      invoiceStopsCustomerChange(CHANGE, [
        { label: "7100", status: "final" },
        { label: "7100.2", status: "final" },
      ]),
    ).toBe(
      "This ticket has invoices that are already final (invoice 7100 and 7100.2). Make them void first, then change the customer.",
    );
  });
  it("the screen says the same sentence before the save is sent", () => {
    expect(customerChangeWarnings(CHANGE, [{ label: "7100", status: "paid" }])).toEqual([
      invoiceStopsCustomerChange(CHANGE, [{ label: "7100", status: "paid" }]),
    ]);
  });
  it("the server and the screen both know whether a payment is on the invoice", () => {
    const fn = flat(read("src/lib/invoices.functions.ts"));
    expect(fn).toContain(
      "live.map((inv) => ({ label: label(inv), status: inv.status, has_payment: hasPayment(inv) })),",
    );
    // The ticket's invoice list, which the form reads.
    expect(fn).toContain(
      '.select("id, number, display_number, status, total, created_at, paid_amount, paid_on")',
    );
    expect(fn).toContain("has_payment: hasPayment(r),");
    expect(hasPayment({ paid_amount: 100, paid_on: "2026-12-01" })).toBe(true);
    expect(hasPayment({ paid_amount: 0, paid_on: null })).toBe(false);
  });
  it("the paid invoice's own note says how a payment is taken off", () => {
    expect(PAYMENT_OFF_HOW).toBe(
      "To take the payment off, press Edit payment and set the amount to 0.",
    );
    expect(PAID_INVOICE_NOTE).toBe(
      "This invoice is paid, so it can't be edited. A correction goes through Sage. To take the payment off, press Edit payment and set the amount to 0. The invoice is then Final again.",
    );
    expect(PART_PAID_INVOICE_NOTE).toBe(
      "This invoice is final with a payment recorded, so it can't be edited or voided. A correction goes through Sage. To take the payment off, press Edit payment and set the amount to 0.",
    );
    const ed = flat(read("src/components/service/invoice-editor.tsx"));
    expect(ed).toContain('{status === "paid" && (');
    expect(ed).toContain("{PAID_INVOICE_NOTE}");
    expect(ed).toContain("{PART_PAID_INVOICE_NOTE}");
    expect(ed).toContain('data-note="paid"');
    // The button the note names is on the page for a paid invoice, and a paid one has no Void.
    expect(ed).toContain('{(status === "paid" || (status === "final" && hasPayment(inv))) && (');
    expect(ed).toContain(
      '{status === "final" && !hasPayment(inv) && ( <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setDialog("void")}',
    );
  });
});

describe("b. who deletes a ticket, and who marks it Done without a technician", () => {
  const office = { role: "user", access: ["service", "customers"], technician: false };
  const manager = { role: "manager", access: [], technician: false };
  const admin = { role: "admin", access: [], technician: false };
  it("the line", () => {
    expect(MANAGER_ONLY_NOTE).toBe(
      "A manager deletes a ticket, or marks it Done without a technician.",
    );
  });
  it("is shown to someone who is not a manager, and not to a manager or an admin", () => {
    expect(showsManagerOnlyNote(office)).toBe(true);
    expect(showsManagerOnlyNote(manager)).toBe(false);
    expect(showsManagerOnlyNote(admin)).toBe(false);
    expect(showsManagerOnlyNote(null)).toBe(false);
  });
  it("it is true: such a person is not offered Done, and a manager is (no rule changed)", () => {
    expect(stageChoices(office, "scheduled", "repair")).not.toContain("done");
    expect(stageProblem(office, "done", "scheduled")).toBe(DONE_VIA_CLOSEOUT_MESSAGE);
    expect(stageChoices(manager, "scheduled", "repair")).toContain("done");
    expect(stageProblem(manager, "done", "scheduled")).toBeNull();
  });
  it("the page shows it by the stage picker, on the office's page, and Delete is still a manager's", () => {
    const page = flat(read("src/components/service-page.tsx"));
    expect(page).toContain(
      '{!fieldPage && showsManagerOnlyNote(profile) && ( <p className="text-xs text-muted-foreground" data-line="manager-only"> {MANAGER_ONLY_NOTE} </p> )}',
    );
    // In the header's block, under the row that holds the picker and the trash icon.
    const line = page.indexOf('data-line="manager-only"');
    expect(line).toBeGreaterThan(
      page.indexOf('<SelectTrigger className="w-[150px]" aria-label="Stage">'),
    );
    expect(line).toBeLessThan(page.indexOf("<RoofCareButtons", line));
    expect(line).toBeLessThan(page.indexOf('data-line="tags"'));
    expect(page).toContain("onDelete={manager && !deleted ? () => setConfirmDelete(true) : null}");
  });
});
