import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizePhoneE164 } from "@/lib/auth/phone";
import { type PledgeAmounts } from "@/lib/members/annual-pledges";
import { sendAndLogSms } from "@/lib/sms/send-and-log";
import { buildCampaignPledgeReceivedSms, smsPersonName } from "@/lib/sms/templates";

export async function resolveMemberSmsPhone(
  supabase: SupabaseClient,
  params: { phone?: string | null; userId?: string | null },
): Promise<string | null> {
  const fromMember = normalizePhoneE164(String(params.phone ?? ""));
  if (fromMember) return fromMember;
  const userId = String(params.userId ?? "").trim();
  if (!userId) return null;
  const { data } = await supabase.from("profiles").select("phone").eq("id", userId).maybeSingle();
  return normalizePhoneE164(String(data?.phone ?? ""));
}

async function resolveMemberSmsName(
  supabase: SupabaseClient,
  params: { name?: string | null; userId?: string | null; details?: Record<string, unknown> },
): Promise<string> {
  const fromArg = smsPersonName(params.name);
  if (fromArg !== "ndugu") return fromArg;
  const fromDetails = smsPersonName(String(params.details?.full_name ?? ""));
  if (fromDetails !== "ndugu") return fromDetails;
  const userId = String(params.userId ?? "").trim();
  if (!userId) return "ndugu";
  const { data } = await supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle();
  return smsPersonName(data?.full_name);
}

/** Receipt SMS after a 2027 pledge is stored. Never throws; pledge save must still succeed. */
export async function notifyCampaignPledgeReceived(params: {
  supabase: SupabaseClient;
  orgId: string;
  phone?: string | null;
  userId?: string | null;
  name?: string | null;
  details?: Record<string, unknown>;
  offeringNumber?: string | null;
  amounts: PledgeAmounts;
  createdBy?: string | null;
  sendNow?: boolean;
}): Promise<void> {
  try {
    const to = await resolveMemberSmsPhone(params.supabase, {
      phone: params.phone,
      userId: params.userId,
    });
    if (!to) return;
    const name = await resolveMemberSmsName(params.supabase, {
      name: params.name,
      userId: params.userId,
      details: params.details,
    });
    const body = buildCampaignPledgeReceivedSms({
      name,
      offeringNumber: String(params.offeringNumber ?? ""),
      amounts: params.amounts,
    });
    await sendAndLogSms({
      supabase: params.supabase,
      orgId: params.orgId,
      to,
      body,
      createdBy: params.createdBy ?? null,
      sendNow: params.sendNow ?? true,
    });
  } catch (e) {
    console.warn("notifyCampaignPledgeReceived", e);
  }
}
