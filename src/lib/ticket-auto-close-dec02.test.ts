/**
 * A ticket closes by itself when its last invoice is paid (owner, Dec 2, 2026: "i think option 3
 * makes the most sense, if we have the payment and the ticket is done it should take care of
 * itself no?"), and the repair date on a finished inspection says why its button is grey
 * ("3. go"). Nothing here exists in the code before.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { REPAIR_DATE_LABEL, REPAIR_DATE_NEEDED, repairDateHint } from "@/lib/inspection-next-step";
import {
  BACK_TO_INVOICED_TOAST,
  backToInvoicedNote,
  CLOSED_BY_ITSELF,
  CLOSED_ITSELF_TOAST,
  closedByItself,
  closedByItselfNote,
  everyInvoicePaid,
  PAID_WINDOW_NOTE,
  paidToast,
  settledToast,
  someInvoiceOpen,
  stageAfterInvoices,
} from "@/lib/ticket-auto-close";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const inv = (...s: string[]) => s.map((status) => ({ status }));

describe("which invoices count", () => {
  it("every invoice that is not void is paid in full, and there is at least one", () => {
    expect(everyInvoicePaid(inv("paid"))).toBe(true);
    expect(everyInvoicePaid(inv("paid", "void"))).toBe(true);
    expect(everyInvoicePaid(inv("paid", "final"))).toBe(false);
    // A part payment leaves the invoice Final: not paid.
    expect(everyInvoicePaid(inv("final"))).toBe(false);
    // A draft on the ticket is not paid: the ticket waits for it.
    expect(everyInvoicePaid(inv("paid", "draft"))).toBe(false);
    expect(everyInvoicePaid(inv("void"))).toBe(false);
    expect(everyInvoicePaid([])).toBe(false);
  });
  it("an invoice is open while one that is not void is not paid", () => {
    expect(someInvoiceOpen(inv("paid", "final"))).toBe(true);
    expect(someInvoiceOpen(inv("paid", "void"))).toBe(false);
  });
});

describe("the ticket's stage", () => {
  it("an Invoiced ticket closes when every invoice is paid, and not before", () => {
    expect(stageAfterInvoices({ stage: "invoiced" }, inv("paid"))).toBe("closed");
    expect(stageAfterInvoices({ stage: "invoiced" }, inv("paid", "final"))).toBe(null);
  });
  it("any other stage is left alone", () => {
    for (const stage of ["open", "scheduled", "done", "authorized"])
      expect(stageAfterInvoices({ stage }, inv("paid"))).toBe(null);
  });
  it("a deleted ticket is never moved", () => {
    expect(stageAfterInvoices({ stage: "invoiced", deleted_at: "2026-12-02" }, inv("paid"))).toBe(
      null,
    );
  });
  it("only a ticket that closed by itself goes back to Invoiced", () => {
    expect(
      stageAfterInvoices({ stage: "closed", closed_by_itself: true }, inv("paid", "final")),
    ).toBe("invoiced");
    // A manager closed it by hand: it stays Closed (owner, Oct 12).
    expect(
      stageAfterInvoices({ stage: "closed", closed_by_itself: false }, inv("paid", "final")),
    ).toBe(null);
    expect(stageAfterInvoices({ stage: "closed", closed_by_itself: true }, inv("paid"))).toBe(null);
  });
  it("closed by itself: the close's row is not older than the last change of stage", () => {
    const at = "2026-12-02T15:00:00Z";
    expect(closedByItself({ stage: "closed", stage_changed_at: at }, [at])).toBe(true);
    // Reopened and closed again by hand later: the old row no longer counts.
    expect(
      closedByItself({ stage: "closed", stage_changed_at: "2026-12-02T16:00:00Z" }, [at]),
    ).toBe(false);
    expect(closedByItself({ stage: "closed", stage_changed_at: at }, [])).toBe(false);
    expect(closedByItself({ stage: "invoiced", stage_changed_at: at }, [at])).toBe(false);
  });
});

describe("the words", () => {
  it("the paid toast says the ticket closed, or that it waits for the others", () => {
    expect(paidToast("6001", { moved: "closed", waits: false })).toBe(
      "Invoice #6001 marked paid. The ticket is closed.",
    );
    expect(paidToast("6001", { moved: null, waits: true })).toBe(
      "Invoice #6001 marked paid. The ticket closes by itself when every invoice is paid.",
    );
    expect(paidToast("6001", null)).toBe("Invoice #6001 marked paid.");
  });
  it("a move that was due and failed is a warning; the rest is one plain line", () => {
    expect(settledToast({ moved: null, waits: false, problem: "x" })).toEqual({
      tone: "warning",
      text: "x",
    });
    expect(settledToast({ moved: "closed", waits: false })).toEqual({
      tone: "info",
      text: CLOSED_ITSELF_TOAST,
    });
    expect(settledToast({ moved: "closed", waits: false }, { closedSaid: true })).toBe(null);
    expect(settledToast({ moved: "invoiced", waits: true })).toEqual({
      tone: "info",
      text: BACK_TO_INVOICED_TOAST,
    });
    expect(settledToast(null)).toBe(null);
  });
  it("the database writes the same Timeline rows as this file says", () => {
    const sql = read("supabase/migrations/20261202800000_ticket_closes_itself.sql");
    expect(closedByItselfNote("payment", "Mo")).toBe(
      `${CLOSED_BY_ITSELF} every invoice is paid in full (payment recorded by Mo).`,
    );
    expect(sql).toContain(
      "'Closed by itself: every invoice is paid in full (payment recorded by '",
    );
    expect(sql).toContain(
      "'Closed by itself: every invoice is paid in full (the unpaid invoice was removed by '",
    );
    expect(sql).toContain(`'${backToInvoicedNote("invoice_made")}'`);
    expect(sql).toContain(`'${backToInvoicedNote("payment_off")}'`);
    // The same rule: Invoiced with every live invoice paid closes; only a closed-by-itself row
    // reopens; a deleted ticket is left alone.
    expect(sql).toContain("if v_stage = 'invoiced' and v_live > 0 and v_open = 0 then");
    expect(sql).toContain("(e.meta ->> 'closed_by_itself') = 'true'");
    expect(sql).toContain("if not found or v_deleted is not null then");
  });
});

describe("every path that changes what a ticket's invoices owe asks the rule", () => {
  const fns = read("src/lib/invoices.functions.ts");
  const body = (name: string) => {
    const at = fns.indexOf(name);
    return fns.slice(at, fns.indexOf("\nexport ", at + 10));
  };
  it("Mark paid (a payment, a part payment, a payment taken off)", () => {
    expect(body("export const markInvoicePaid")).toContain(
      'inv.status === "paid" ? "payment" : "payment_off"',
    );
  });
  it("a draft deleted or an invoice voided", () => {
    expect(body("export const voidInvoice")).toContain('"invoice_gone"');
  });
  it("another invoice made on a Closed ticket", () => {
    expect(fns).toContain('ticketFollowsInvoices(sb, job.id, actor.who, "invoice_made")');
  });
  it("the move is the same body as a person's, through the database's own door", () => {
    const svc = read("src/lib/service.functions.ts");
    expect(svc).toContain("export const moveTicketStageBySite");
    expect(svc).toContain("if (own) await own.write();");
    const server = read("src/lib/ticket-auto-close.server.ts");
    expect(server).toContain('databaseRpc(sb)("ticket_stage_from_payment"');
  });
  it("the Mark paid window no longer tells a manager to close the ticket by hand", () => {
    const editor = read("src/components/service/invoice-editor.tsx");
    expect(editor).toContain("{PAID_WINDOW_NOTE}");
    expect(PAID_WINDOW_NOTE).toBe(
      "The ticket closes by itself when every invoice on it is paid in full.",
    );
    expect(editor).not.toContain("close the ticket from its stage when it is finished");
  });
});

describe("the repair date on a finished inspection (3. go)", () => {
  it("the box has a name, and one line says why the button is grey", () => {
    expect(REPAIR_DATE_LABEL).toBe("Repair date");
    expect(repairDateHint("")).toBe(REPAIR_DATE_NEEDED);
    expect(repairDateHint(null)).toBe("Pick the repair date first.");
    expect(repairDateHint("2026-12-08")).toBe(null);
    const section = read("src/components/service/inspection-section.tsx");
    expect(section).toContain("<span>{REPAIR_DATE_LABEL}</span>");
    expect(section).toContain('data-line="repair-date-needed"');
  });
});
