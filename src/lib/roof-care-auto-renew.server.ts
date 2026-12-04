/**
 * Automatic renewal on the server (Dec 4, 2026; roof-care-auto-renew.ts says what it is and why).
 * The database's three functions are the service key's alone (20261204500000): the callers here
 * check who asks first. SERVER ONLY.
 */
import type { Client } from "@/lib/notify.server";
import {
  autoRenewDiscount,
  autoRenewOffer,
  autoRenewWords,
  AUTO_RENEW_CARD_ONLY,
} from "@/lib/roof-care-auto-renew";

interface Loose {
  from: (t: string) => {
    select: (c: string) => {
      eq: (
        c: string,
        v: string | number,
      ) => {
        maybeSingle: () => PromiseLike<{
          data: Record<string, unknown> | null;
          error: { message: string } | null;
        }>;
      };
    };
  };
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}
const loose = (c: Client) => c as unknown as Loose;

/** The Setup box "Automatic renewal discount, %"; null when it cannot be read or is blank. */
export async function autoRenewPct(admin: Client): Promise<number | null> {
  const { data, error } = await loose(admin)
    .from("roof_care_settings")
    .select("data")
    .eq("id", 1)
    .maybeSingle();
  if (error || !data) return null;
  const v = Number((data["data"] as Record<string, unknown> | null)?.["auto_renew_discount_pct"]);
  return Number.isFinite(v) && v >= 0 ? v : null;
}

/** The offer's words for a saved plan, as its box shows them (null: the plan is not one). */
export async function planAutoRenewOffer(
  admin: Client,
  planId: string,
): Promise<{ offer: string[]; plan: Record<string, unknown> } | null> {
  const { data: plan, error } = await loose(admin)
    .from("roof_care_plans")
    .select("id, plan, list_price, price, pay_method, quoted_price, status, auto_renew")
    .eq("id", planId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!plan) return null;
  const pct = await autoRenewPct(admin);
  const offer = autoRenewOffer({
    plan: plan["plan"],
    price: Number(plan["price"]) || 0,
    discount: autoRenewDiscount(Number(plan["list_price"]) || 0, pct),
    pct,
  });
  return { offer, plan };
}

/**
 * Keep the customer's agreement on the plan: who, how, and the words the box showed, worked out
 * again here from the saved plan so nothing the browser sent is kept as the terms.
 */
export async function keepAutoRenew(
  admin: Client,
  planId: string,
  how: "in_person" | "online",
  by: string,
): Promise<void> {
  const read = await planAutoRenewOffer(admin, planId);
  if (!read) throw new Error("That plan is not on file.");
  if (read.plan["pay_method"] !== "card") throw new Error(AUTO_RENEW_CARD_ONLY);
  const { error } = await loose(admin).rpc("roof_care_auto_renew_agree", {
    p_plan: planId,
    p_by: by,
    p_how: how,
    p_words: autoRenewWords(read.offer),
  });
  if (error) throw new Error(error.message);
}

/** Turn it off. True when it was on; false when it was already off. */
export async function stopAutoRenew(admin: Client, planId: string, by: string): Promise<boolean> {
  const { data, error } = await loose(admin).rpc("roof_care_auto_renew_off", {
    p_plan: planId,
    p_by: by,
  });
  if (error) throw new Error(error.message);
  return data === true;
}

/** Whether the plan's card page saves the card for automatic renewal. A failed read is "no". */
export async function planSavesCard(admin: Client, planId: string): Promise<boolean> {
  try {
    const { data } = await loose(admin)
      .from("roof_care_plans")
      .select("auto_renew")
      .eq("id", planId)
      .maybeSingle();
    return data?.["auto_renew"] === true;
  } catch {
    return false;
  }
}
