import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizePhoneE164 } from "@/lib/auth/phone";
import { PLEDGE_CAMPAIGN_YEAR, type PledgeAmounts } from "@/lib/members/annual-pledges";
import { envelopePledgeLabels } from "@/lib/offering/envelope-pledges";
import { resolveSmsSenderName } from "@/lib/sms/sender-name";
import { sendAndLogSms } from "@/lib/sms/send-and-log";

function smsMoney(value: string | number): string {
  const n = Number(String(value ?? "").replace(/,/g, "").trim());
  if (!Number.isFinite(n)) return "0";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.round(n));
}

export function buildCampaignPledgeReceivedSms(params: {
  senderName: string;
  offeringNumber: string;
  amounts: PledgeAmounts;
}): string {
  const labels = envelopePledgeLabels();
  const offering = params.offeringNumber.trim() || "haijapewa";
  return (
    `${params.senderName}: Tumepokea ahadi yako ya mwaka ${PLEDGE_CAMPAIGN_YEAR}. ` +
    `Namba yako ya sadaka ni ${offering}. ` +
    `${labels.ahadi} ${smsMoney(params.amounts.ahadi)}, ` +
    `${labels.building} ${smsMoney(params.amounts.jengo)}, ` +
    `${labels.fundFull} ${smsMoney(params.amounts.dayosisi)}. Asante.`
  );
}

async function loadOrgSenderName(supabase: SupabaseClient, orgId: string): Promise<string> {
  const { data } = await supabase
    .from("organizations")
    .select("display_name, name")
    .eq("id", orgId)
    .maybeSingle();
  return resolveSmsSenderName(String(data?.display_name ?? data?.name ?? ""));
}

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

/** Receipt SMS after a 2027 pledge is stored. Never throws; pledge save must still succeed. */
export async function notifyCampaignPledgeReceived(params: {
  supabase: SupabaseClient;
  orgId: string;
  phone?: string | null;
  userId?: string | null;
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
    const senderName = await loadOrgSenderName(params.supabase, params.orgId);
    const body = buildCampaignPledgeReceivedSms({
      senderName,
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
