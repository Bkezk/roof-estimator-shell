/**
 * Deleted customers can be found again (owner, Dec 2, 2026, of the audit's dead ends: "18. go").
 *
 * Before: the delete question said "An admin or a manager can restore it", and Restore was on
 * the deleted customer's own page, but no screen listed deleted customers, so only an old link
 * reached one.
 *
 * Three parts: the rule (lib/customers-deleted.ts), the real server function against the
 * in-memory stand-in (src/test/fake-supabase.ts), and a reading of the screens.
 *
 * Every name below is made up.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async () => ({
  createServerFn: (await import("@/test/fake-supabase")).fakeCreateServerFn,
}));
vi.mock("@/integrations/supabase/auth-middleware.hardened", () => ({ requireSupabaseAuth: {} }));

import { listDeletedAccounts, restoreAccount } from "@/lib/crm.functions";
import {
  DELETED_CUSTOMERS_NEEDS,
  deletedCustomersToList,
  seesDeletedCustomers,
} from "@/lib/customers-deleted";
import { deletedOnLine, recentlyDeletedLabel } from "@/lib/recently-deleted";
import { fakeSupabase } from "@/test/fake-supabase";

type Row = Record<string, unknown>;
const flat = (p: string) => readFileSync(p, "utf8").replace(/\s+/g, " ");

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MANAGER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OFFICE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const LIVE = "11111111-1111-4111-8111-111111111111";
const GONE = "22222222-2222-4222-8222-222222222222";
const GONE_OLDER = "33333333-3333-4333-8333-333333333333";
const MERGED = "44444444-4444-4444-8444-444444444444";

const person = (id: string, role: string, access: string[]): Row => ({
  id,
  role,
  access,
  technician: false,
  full_name: `Person ${role}`,
  email: `${role}@example.com`,
});
const account = (over: Row): Row => ({ deleted_at: null, merged_into: null, ...over });

let env: ReturnType<typeof fakeSupabase>;
beforeEach(() => {
  env = fakeSupabase({
    profiles: [
      person(ADMIN, "admin", []),
      person(MANAGER, "manager", []),
      person(OFFICE, "user", ["customers", "service"]),
    ],
    crm_accounts: [
      account({ id: LIVE, name: "Made Up Schools" }),
      account({ id: GONE, name: "Sample Church", deleted_at: "2026-12-02T15:00:00Z" }),
      account({ id: GONE_OLDER, name: "Example Bank", deleted_at: "2026-11-20T15:00:00Z" }),
      account({
        id: MERGED,
        name: "Sample Church (twice)",
        deleted_at: "2026-12-02T16:00:00Z",
        merged_into: GONE,
      }),
    ],
    crm_sites: [{ id: "s-1", account_id: GONE, name: "Hall", deleted_at: "2026-12-02T15:00:00Z" }],
    crm_contacts: [],
  });
});
const call = <T = unknown>(fn: unknown, data: Row | undefined, userId: string) =>
  (fn as (a: { data: Row | undefined; context: unknown }) => Promise<T>)({
    data,
    context: { supabase: env.db, userId },
  });

describe("the rule (customers-deleted.ts)", () => {
  it("admins and managers see the fold, as they are the ones who may restore", () => {
    expect(seesDeletedCustomers({ role: "admin", access: [] })).toBe(true);
    expect(seesDeletedCustomers({ role: "manager", access: [] })).toBe(true);
    expect(seesDeletedCustomers({ role: "user", access: ["customers", "service"] })).toBe(false);
    expect(seesDeletedCustomers(null)).toBe(false);
  });
  it("lists deleted customers newest first, never a merged one and never a live one", () => {
    expect(
      deletedCustomersToList([
        { id: "a", name: "Older", deleted_at: "2026-11-20T15:00:00Z" },
        { id: "b", name: "Live", deleted_at: null },
        { id: "c", name: "Merged", deleted_at: "2026-12-02T16:00:00Z", merged_into: "a" },
        { id: "d", name: "Newer", deleted_at: "2026-12-02T15:00:00Z", merged_into: null },
      ]),
    ).toEqual([
      { id: "d", name: "Newer", deleted_at: "2026-12-02T15:00:00Z" },
      { id: "a", name: "Older", deleted_at: "2026-11-20T15:00:00Z" },
    ]);
  });
  it("the fold's words", () => {
    expect(recentlyDeletedLabel(1)).toBe("Recently deleted (1)");
    expect(deletedOnLine("2026-11-20T15:00:00Z")).toBe("Deleted Nov 20");
  });
});

describe("the server", () => {
  const LISTED = [
    { id: GONE, name: "Sample Church", deleted_at: "2026-12-02T15:00:00Z" },
    { id: GONE_OLDER, name: "Example Bank", deleted_at: "2026-11-20T15:00:00Z" },
  ];
  it("listDeletedAccounts answers an admin and a manager: deleted, not merged, newest first", async () => {
    await expect(call(listDeletedAccounts, undefined, ADMIN)).resolves.toEqual(LISTED);
    await expect(call(listDeletedAccounts, undefined, MANAGER)).resolves.toEqual(LISTED);
    expect(env.writes).toEqual([]);
  });
  it("and refuses everyone else, in words", async () => {
    await expect(call(listDeletedAccounts, undefined, OFFICE)).rejects.toThrow(
      DELETED_CUSTOMERS_NEEDS,
    );
  });
  it("the Restore it offers is the customer page's own, and the restored one leaves the fold", async () => {
    await call(restoreAccount, { id: GONE }, MANAGER);
    await expect(call(listDeletedAccounts, undefined, MANAGER)).resolves.toEqual([LISTED[1]]);
    expect(env.tables["crm_sites"]![0]!["deleted_at"]).toBeNull();
  });
});

describe("the screens", () => {
  it("the Customers list ends with the fold", () => {
    const page = flat("src/components/customers-page.tsx");
    const list = page.slice(
      page.indexOf("function AccountList()"),
      page.indexOf("function AccountDetailPane("),
    );
    expect(list).toContain("<RecentlyDeletedCustomers />");
  });
  it("the fold: admins and managers only, drawn only with at least one, folded, with Restore", () => {
    const fold = flat("src/components/crm/recently-deleted-customers.tsx");
    expect(fold).toContain("const may = seesDeletedCustomers(profile);");
    expect(fold).toContain("enabled: !!session && may,");
    expect(fold).toContain("if (!may || rows.length === 0) return null;");
    expect(fold).toContain("const [open, setOpen] = useState(false);");
    expect(fold).toContain('data-section="customers-deleted"');
    expect(fold).toContain("{deletedOnLine(c.deleted_at)}");
    expect(fold).toContain('data-action="restore-customer"');
    expect(fold).toContain("const restoreFn = useServerFn(restoreAccount);");
    // Under the list's key, so the delete on a customer's page refreshes it.
    expect(fold).toContain('queryKey: ["accounts", "deleted"],');
  });
  it("the delete question says where the restore is", () => {
    expect(flat("src/components/customers-page.tsx")).toContain(
      "An admin or a manager can restore it from Recently deleted, at the foot of the Customers list.",
    );
  });
});
