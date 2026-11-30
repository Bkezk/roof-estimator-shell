import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import type { Database } from "@/integrations/supabase/types";
import {
  PAGES,
  PAGE_LABELS,
  ROLES,
  canAccess,
  normalizeAccess,
  normalizeRole,
  type Page,
  type Role,
} from "@/lib/access";

export type { Role } from "@/lib/access";
/**
 * admin: everything + user management; manager: every page but Estimate Pricing, everyone's
 * work; user: the pages in `access` (src/lib/access.ts).
 */
export interface UserProfile {
  id: string;
  email: string;
  full_name: string | null;
  role: Role;
  access: Page[];
  technician: boolean;
  created_at?: string;
  /** Admin › Users only: a technician's default bill rate per labor hour (null = rate table). */
  default_bill_rate?: number | null;
  /** Admin › Users only: what an hour of this person costs (null = the rate table's cost). */
  hourly_cost?: number | null;
}
const PROFILE_COLS = "id, email, full_name, role, access, technician, created_at";
const toProfile = (row: {
  id: string;
  email: string;
  full_name: string | null;
  role: string;
  access: unknown;
  technician?: boolean | null;
  created_at?: string;
  default_bill_rate?: number | null;
}): UserProfile => ({
  ...row,
  ...(row.default_bill_rate !== undefined
    ? { default_bill_rate: row.default_bill_rate == null ? null : Number(row.default_bill_rate) }
    : {}),
  role: normalizeRole(row.role),
  access: normalizeAccess(row.access),
  technician: row.technician === true,
});

/** Admin or a user granted the page — the server-side twin of RLS `has_access(page)`. */
export async function assertPageAccess(
  supabase: SupabaseClient<Database>,
  userId: string,
  page: Page,
) {
  const { data, error } = await supabase
    .from("profiles")
    .select("role, access")
    .eq("id", userId)
    .single();
  if (error || !data || !canAccess(data, page))
    throw new Error(`Forbidden: ${PAGE_LABELS[page]} access required`);
}

export const PRICING_READ_FORBIDDEN = "Forbidden: Estimate Pricing or Estimate access required";

/**
 * Who reads prices (Oct 20, the fifth audit: every pricing / labor / settings read used to be any
 * signed-in token's): Estimate Pricing, or Estimate — an estimator prices bids and must keep
 * reading the catalog and the labor tables. Saves stay `assertPageAccess(…, "pricing")`. The
 * server-side twin of the SELECT policies of 20261020120000_pricing_reads_narrowed.sql
 * (`has_access('pricing') or has_access('estimate')`). A technician, or an office user without
 * either page, is refused before any row is read.
 */
export async function assertPricingRead(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase
    .from("profiles")
    .select("role, access")
    .eq("id", userId)
    .single();
  if (error || !data || !(canAccess(data, "pricing") || canAccess(data, "estimate")))
    throw new Error(PRICING_READ_FORBIDDEN);
}

// supabaseAdmin bypasses RLS and requires SUPABASE_SERVICE_ROLE_KEY; it is only
// needed for the auth.admin API (createUser/deleteUser). Everything else runs
// under RLS through the caller's own client so it works without the key.
// Must never be imported at module top-level in a file that ships to the
// client bundle — load it inside the handler.
async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

// RLS lets every user read their own profiles row, so the caller's client is
// enough to verify the admin role.
async function assertAdmin(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase.from("profiles").select("role").eq("id", userId).single();
  if (error || !data || data.role !== "admin") {
    throw new Error("Forbidden: admin access required");
  }
}

// The signed-in user's own profile (id/email/role). Keyed strictly by the
// verified token subject, so a user can only ever read themselves here.
export const getMyProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<UserProfile | null> => {
    const { data, error } = await context.supabase
      .from("profiles")
      .select(PROFILE_COLS)
      .eq("id", context.userId)
      .maybeSingle();
    // A missing row is a state, not a server error: returning null (instead of throwing a 500)
    // lets the client degrade to no-role and retry — right after login the first read can race
    // token propagation (seen on mobile) and momentarily see zero rows under RLS.
    if (error) throw new Error(error.message);
    return data ? toProfile(data) : null;
  });

export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<UserProfile[]> => {
    await assertAdmin(context.supabase, context.userId);
    const { data, error } = await context.supabase
      .from("profiles")
      .select(`${PROFILE_COLS}, default_bill_rate`)
      .order("created_at", { ascending: true });
    if (error) throw error;
    // What an hour of each person costs: its own table, read by admins alone (Nov 20).
    const { data: costs, error: cErr } = await context.supabase
      .from("profile_labor_costs")
      .select("profile_id, hourly_cost");
    if (cErr) throw new Error(`What an hour of each person costs: ${cErr.message}`);
    const cost = new Map((costs ?? []).map((c) => [c.profile_id, Number(c.hourly_cost)]));
    return (data ?? []).map((row) => ({
      ...toProfile(row),
      hourly_cost: cost.get(row.id) ?? null,
    }));
  });

// The estimator roster for the Estimate → Setup "Estimator's Name" dropdown: every account with
// Estimate access (admins included). Any signed-in user may read it; only display names leave.
// `estimator_names()` is SECURITY DEFINER in the database (profiles RLS hides other users' rows
// from non-admins), so no service-role key is needed here.
export const listEstimatorNames = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<string[]> => {
    const { data, error } = await context.supabase.rpc("estimator_names");
    if (error) throw new Error(error.message);
    const names = new Set<string>();
    for (const name of data ?? []) if (name && name.trim()) names.add(name.trim());
    return [...names].sort((a, b) => a.localeCompare(b));
  });

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, "Password must be at least 8 characters"),
  full_name: z.string().trim().max(200).optional(),
  role: z.enum(ROLES),
  access: z.array(z.enum(PAGES)).default([]),
  technician: z.boolean().default(false),
});

// Admin-only account creation. There is no public sign-up anywhere in the app;
// this is the only path that mints a user.
export const createUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data) => createUserSchema.parse(data))
  .handler(async ({ data, context }): Promise<UserProfile> => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await admin();

    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.full_name ?? null },
    });
    if (createErr || !created?.user) {
      throw new Error(createErr?.message ?? "Could not create user");
    }

    const { data: profile, error: profErr } = await supabaseAdmin
      .from("profiles")
      .insert({
        id: created.user.id,
        email: data.email,
        full_name: data.full_name ?? null,
        role: data.role,
        access: data.role === "user" ? data.access : [],
        technician: data.technician,
      })
      .select(PROFILE_COLS)
      .single();

    if (profErr || !profile) {
      // Roll back the auth user so we never leave an account with no profile.
      await supabaseAdmin.auth.admin.deleteUser(created.user.id);
      throw new Error(profErr?.message ?? "Could not create profile");
    }
    return toProfile(profile);
  });

const updateAccessSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(ROLES),
  access: z.array(z.enum(PAGES)).default([]),
  technician: z.boolean().optional(),
});

/** Set a user's role (admin / manager / user) and, for a user, the pages they may open. */
export const updateUserAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data) => updateAccessSchema.parse(data))
  .handler(async ({ data, context }): Promise<UserProfile> => {
    await assertAdmin(context.supabase, context.userId);
    const sb = context.supabase;

    // Never allow demoting the last remaining admin.
    if (data.role !== "admin") {
      const { count } = await sb
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "admin");
      const { data: target } = await sb.from("profiles").select("role").eq("id", data.id).single();
      if ((count ?? 0) <= 1 && target?.role === "admin") {
        throw new Error("Cannot remove the last admin");
      }
    }

    const { data: profile, error } = await sb
      .from("profiles")
      .update({
        role: data.role,
        access: data.role === "user" ? data.access : [],
        ...(data.technician === undefined ? {} : { technician: data.technician }),
      })
      .eq("id", data.id)
      .select(PROFILE_COLS)
      .single();
    if (error || !profile) throw new Error(error?.message ?? "Update failed");
    return toProfile(profile);
  });

/**
 * A technician's default bill rate (owner, Sep 30): what their name on a ticket's crew bills per
 * labor hour when the ticket's $ box is blank. null = the rate table (Admin › Service rates).
 */
export const setDefaultBillRate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        default_bill_rate: z.number().finite().min(0).max(100000).nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }): Promise<{ id: string; default_bill_rate: number | null }> => {
    await assertAdmin(context.supabase, context.userId);
    const rate =
      data.default_bill_rate == null ? null : Math.round(data.default_bill_rate * 100) / 100;
    const { data: row, error } = await context.supabase
      .from("profiles")
      .update({ default_bill_rate: rate })
      .eq("id", data.id)
      .select("id, default_bill_rate")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("User not found");
    return {
      id: row.id,
      default_bill_rate: row.default_bill_rate == null ? null : Number(row.default_bill_rate),
    };
  });

/**
 * What an hour of a person costs (owner, Nov 20: the cost "depends on the tech"): the cost side
 * of their labor and travel on a service invoice. null takes it away, and the rate table's cost
 * is used for them again. An admin's alone, to read and to set.
 */
export const setHourlyCost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        hourly_cost: z.number().finite().min(0).max(100000).nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }): Promise<{ id: string; hourly_cost: number | null }> => {
    await assertAdmin(context.supabase, context.userId);
    if (data.hourly_cost == null) {
      const { error } = await context.supabase
        .from("profile_labor_costs")
        .delete()
        .eq("profile_id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id, hourly_cost: null };
    }
    const cost = Math.round(data.hourly_cost * 100) / 100;
    const { data: row, error } = await context.supabase
      .from("profile_labor_costs")
      .upsert(
        {
          profile_id: data.id,
          hourly_cost: cost,
          updated_at: new Date().toISOString(),
          updated_by: context.userId,
        },
        { onConflict: "profile_id" },
      )
      .select("profile_id, hourly_cost")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("User not found");
    return { id: row.profile_id, hourly_cost: Number(row.hourly_cost) };
  });

const setPasswordSchema = z.object({
  id: z.string().uuid(),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

/**
 * An admin sets a user's password (owner, Oct 13: there is no "Forgot password" on the sign-in
 * page and the only password change is the user's own Account page, so a restored account — or
 * anyone locked out — needs an admin to set one). Admin only, through the service-role admin
 * client (auth.admin.updateUserById); the password is used for that one call and is never
 * logged, audited or stored anywhere else. The user may change it on their Account page after.
 */
export const setUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data) => setPasswordSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    await assertAdmin(context.supabase, context.userId);
    const { data: target, error: readErr } = await context.supabase
      .from("profiles")
      .select("id")
      .eq("id", data.id)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!target) throw new Error("User not found");
    const supabaseAdmin = await admin();
    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.id, {
      password: data.password,
    });
    if (error) throw new Error(error.message);
    return { id: data.id };
  });

const deleteUserSchema = z.object({ id: z.string().uuid() });

export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data) => deleteUserSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ id: string; tickets_unassigned: number }> => {
    await assertAdmin(context.supabase, context.userId);
    if (data.id === context.userId) {
      throw new Error("You cannot delete your own account");
    }
    const { data: target } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", data.id)
      .single();
    if (target?.role === "admin") {
      const { count } = await context.supabase
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "admin");
      if ((count ?? 0) <= 1) throw new Error("Cannot delete the last admin");
    }
    // Their Open and Scheduled tickets go back to Unassigned first (Nov 30, 2026, the audit's
    // fault 11): with the board's own take-off, so each gets back the date it had before it was
    // put on the board and is Open again. Left to the database, the technician was only emptied:
    // the ticket stayed Scheduled with nobody, on the board's day. As the admin, under the row
    // rules, so each ticket's History says who did it. A ticket that cannot be taken off stops
    // the removal, and the reason is said.
    const { data: by } = await context.supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", context.userId)
      .maybeSingle();
    const { takeTechnicianOff } = await import("@/lib/service.functions");
    const tickets_unassigned = await takeTechnicianOff(context.supabase, data.id, {
      id: context.userId,
      name: (by?.full_name ?? "").trim() || by?.email || null,
    });
    // FK cascade removes the profile row.
    const supabaseAdmin = await admin();
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.id);
    if (error) throw new Error(error.message);
    return { id: data.id, tickets_unassigned };
  });

const signOutEverywhereSchema = z.object({ id: z.string().uuid() });

/**
 * An admin signs a person out of every device (security audit, Nov 14: a device stays signed in
 * until someone signs out on it, so a lost phone kept its way in). Admin only. The database ends
 * the person's sign-ins (sign_out_everywhere, which only the server's key may run); a device
 * that is open keeps its pass for up to an hour and cannot renew it. Returns how many sign-ins
 * were ended. Signing yourself out is allowed.
 */
export const signOutUserEverywhere = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data) => signOutEverywhereSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ id: string; devices: number }> => {
    await assertAdmin(context.supabase, context.userId);
    const { data: target, error: readErr } = await context.supabase
      .from("profiles")
      .select("id")
      .eq("id", data.id)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!target) throw new Error("User not found");
    const supabaseAdmin = await admin();
    const { data: ended, error } = await supabaseAdmin.rpc("sign_out_everywhere", {
      p_user: data.id,
    });
    if (error) throw new Error(error.message);
    return { id: data.id, devices: typeof ended === "number" ? ended : 0 };
  });

/** A technician (or anyone with Service access) a ticket can be assigned to. */
export interface TechnicianOption {
  id: string;
  name: string;
  technician: boolean;
}

/**
 * The people a ticket can be assigned to: profiles marked technician, plus admins and office
 * users with Service access (they sometimes take a call themselves). Any Service user may read
 * it; `technician_options()` is SECURITY DEFINER because profiles RLS hides other rows.
 */
export const listTechnicians = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<TechnicianOption[]> => {
    const { data, error } = await context.supabase.rpc("technician_options");
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: r.id,
      name: (r.full_name ?? "").trim() || r.email,
      technician: r.technician,
    }));
  });

/** Someone a ticket note can @mention (mentions.ts Person). */
export interface MentionPerson {
  id: string;
  name: string;
}

/**
 * Everyone a ticket note can @mention (owner, Oct 6): anyone with Service or Customers access,
 * from `mention_options()` (SECURITY DEFINER; 20261006193000_mention_options.sql). It was the
 * dispatch roster (technician_options), which lists only who can be assigned a ticket. The rpc is
 * not in the generated types yet (src/integrations/supabase/types.ts is regenerated from the
 * database after the migration is applied), hence the one typed cast here.
 */
export async function mentionRoster(sb: SupabaseClient<Database>): Promise<MentionPerson[]> {
  type Row = { id: string; full_name: string | null; email: string };
  const client = sb as unknown as {
    rpc: (fn: "mention_options") => PromiseLike<{
      data: Row[] | null;
      error: { message: string } | null;
    }>;
  };
  const { data, error } = await client.rpc("mention_options");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ id: r.id, name: (r.full_name ?? "").trim() || r.email }));
}

export const listMentionPeople = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }): Promise<MentionPerson[]> => mentionRoster(context.supabase));
