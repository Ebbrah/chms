import type { SupabaseClient } from "@supabase/supabase-js";
import { offeringNumberLookupVariants } from "@/lib/offering/offering-number-variants";

export type OfferingLinkTarget =
  | { kind: "user"; userId: string; offeringNumber: string }
  | { kind: "seed"; offeringNumber: string; fullName: string };

/**
 * Resolve bahasha for WhatsApp link / first-time registration:
 * registered member (user_id) first, else member_seeds row with no linked account.
 */
export async function resolveOfferingLinkTarget(
  admin: SupabaseClient,
  orgId: string,
  offeringNumberRaw: string,
): Promise<OfferingLinkTarget | null> {
  const variants = offeringNumberLookupVariants(offeringNumberRaw);
  if (!variants.length) return null;

  for (const variant of variants) {
    const { data: member } = await admin
      .from("members")
      .select("user_id, offering_number")
      .eq("org_id", orgId)
      .ilike("offering_number", variant)
      .not("user_id", "is", null)
      .maybeSingle();

    if (member?.user_id) {
      return {
        kind: "user",
        userId: member.user_id as string,
        offeringNumber: String(member.offering_number ?? variant).trim(),
      };
    }
  }

  for (const variant of variants) {
    const { data: seed } = await admin
      .from("member_seeds")
      .select("offering_number, full_name")
      .eq("org_id", orgId)
      .ilike("offering_number", variant)
      .maybeSingle();

    if (seed?.offering_number) {
      const fullName = String(seed.full_name ?? "").trim();
      if (!fullName) return null;
      return {
        kind: "seed",
        offeringNumber: String(seed.offering_number).trim(),
        fullName,
      };
    }
  }

  return null;
}
