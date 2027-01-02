"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  applyCampaignPledgeIfDue,
  asMemberDetails,
  hasSubmittedPledgeYear,
  normalizePledgeAmount,
  PLEDGE_CAMPAIGN_YEAR,
  withSubmittedCampaignPledge,
  type PledgeAmounts,
} from "@/lib/members/annual-pledges";
import { notifyCampaignPledgeReceived } from "@/lib/sms/pledge-received";

/**
 * Promote a stored 2027 pledge onto the member profile once that year has started.
 * No database write until promotion is actually due.
 */
export async function resolveMemberPledgeDetails(memberId: string, raw: unknown) {
  const base = asMemberDetails(raw);
  const next = applyCampaignPledgeIfDue(base);
  if (next === base) return base;

  const supabase = await createClient();
  const { error } = await supabase
    .from("members")
    .update({ member_details: next })
    .eq("id", memberId);

  if (error) return base;
  return next;
}

/** Member saves Ahadi, Jengo, and Maendeleo ya Dayosisi for 2027. */
export async function submitPledge2027(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Ingia tena ili kuhifadhi ahadi." } as const;

  const memberId = String(formData.get("member_id") ?? "").trim();
  if (!memberId) return { error: "Wasifu wa mwanachama haupo." } as const;

  const ahadi = normalizePledgeAmount(formData.get("ahadi"));
  if (!ahadi.ok) return { error: ahadi.error } as const;
  const jengo = normalizePledgeAmount(formData.get("jengo"));
  if (!jengo.ok) return { error: jengo.error } as const;
  const dayosisi = normalizePledgeAmount(formData.get("dayosisi"));
  if (!dayosisi.ok) return { error: dayosisi.error } as const;

  const total = Number(ahadi.value) + Number(jengo.value) + Number(dayosisi.value);
  if (total <= 0) return { error: "Weka angalau kiasi kimoja." } as const;

  const amounts: PledgeAmounts = {
    ahadi: ahadi.value,
    jengo: jengo.value,
    dayosisi: dayosisi.value,
  };

  const { data: member, error: readError } = await supabase
    .from("members")
    .select("id, user_id, org_id, phone, offering_number, member_details")
    .eq("id", memberId)
    .maybeSingle();

  if (readError) return { error: readError.message } as const;
  if (!member?.id || String(member.user_id ?? "") !== user.id) {
    return { error: "Huwezi kuhifadhi ahadi ya mwanachama mwingine." } as const;
  }

  const details = asMemberDetails(member.member_details);
  const firstSubmit = !hasSubmittedPledgeYear(details, PLEDGE_CAMPAIGN_YEAR);
  const next = withSubmittedCampaignPledge(details, amounts);
  const { error } = await supabase
    .from("members")
    .update({ member_details: next })
    .eq("id", member.id)
    .eq("user_id", user.id);

  if (error) return { error: error.message } as const;

  if (firstSubmit && member.org_id) {
    await notifyCampaignPledgeReceived({
      supabase,
      orgId: String(member.org_id),
      phone: member.phone,
      userId: member.user_id,
      offeringNumber: member.offering_number,
      amounts,
      createdBy: user.id,
    });
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/my-profile");
  return { ok: true } as const;
}
