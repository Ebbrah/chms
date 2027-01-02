import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizePhoneE164 } from "@/lib/auth/phone";
import {
  asMemberDetails,
  readCampaignPledgeSubmission,
  readDisplayedHistoryPledges,
} from "@/lib/members/annual-pledges";
import { classifyEnvelopePledge } from "@/lib/offering/envelope-pledges";
import { sendAndLogSms, dispatchQueuedSms } from "@/lib/sms/send-and-log";
import { buildCampaignInviteSms, buildCampaignPledgeReceivedSms, buildHistoryBalanceSms } from "@/lib/sms/templates";

const PAGE_SIZE = 1000;
const SEND_NOW_BATCH = 20;

function amountNumber(value: unknown): number {
  const n = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

type AudienceRow = {
  id: string;
  userId: string | null;
  phone: string | null;
  offeringNumber: string;
  name: string;
  details: Record<string, unknown>;
};

async function loadPaged<T>(
  fetchPage: (from: number, to: number) => Promise<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

async function loadAudience(supabase: SupabaseClient, orgId: string): Promise<AudienceRow[]> {
  const members = await loadPaged(async (from, to) => {
    const res = await supabase
      .from("members")
      .select("id, user_id, phone, offering_number, member_details")
      .eq("org_id", orgId)
      .range(from, to);
    return { data: res.data, error: res.error };
  });

  const userIds = Array.from(new Set(members.map((m) => String(m.user_id ?? "")).filter(Boolean)));
  const profileById = new Map<string, { full_name: string | null; phone: string | null }>();
  for (let i = 0; i < userIds.length; i += 100) {
    const chunk = userIds.slice(i, i + 100);
    const { data } = await supabase.from("profiles").select("id, full_name, phone").in("id", chunk);
    for (const row of data ?? []) {
      profileById.set(String(row.id), { full_name: row.full_name, phone: row.phone });
    }
  }

  const rows: AudienceRow[] = [];
  const seenPhone = new Set<string>();
  for (const member of members) {
    const details = asMemberDetails(member.member_details);
    const profile = member.user_id ? profileById.get(String(member.user_id)) : undefined;
    const phone =
      normalizePhoneE164(String(member.phone ?? "")) ??
      normalizePhoneE164(String(profile?.phone ?? ""));
    if (!phone || seenPhone.has(phone)) continue;
    seenPhone.add(phone);
    const name =
      String(details.full_name ?? "").trim() ||
      String(profile?.full_name ?? "").trim() ||
      "ndugu";
    rows.push({
      id: String(member.id),
      userId: member.user_id ? String(member.user_id) : null,
      phone,
      offeringNumber: String(member.offering_number ?? "").trim(),
      name,
      details,
    });
  }
  return rows;
}

async function loadPaidByMember(supabase: SupabaseClient, orgId: string, year: number) {
  const start = `${year}-01-01T00:00:00+03:00`;
  const end = `${year + 1}-01-01T00:00:00+03:00`;
  const paid = new Map<string, { ahadi: number; jengo: number; dayosisi: number }>();
  const rows = await loadPaged(async (from, to) => {
    const res = await supabase
      .from("offerings")
      .select("member_id, amount, offering_types(name)")
      .eq("org_id", orgId)
      .gte("received_at", start)
      .lt("received_at", end)
      .range(from, to);
    return { data: res.data, error: res.error };
  });
  for (const row of rows) {
    const memberId = String(row.member_id ?? "");
    if (!memberId) continue;
    const otRaw = row.offering_types as { name?: string } | { name?: string }[] | null;
    const typeName = Array.isArray(otRaw) ? otRaw[0]?.name : otRaw?.name;
    const bucket = classifyEnvelopePledge(typeName);
    if (!bucket) continue;
    const current = paid.get(memberId) ?? { ahadi: 0, jengo: 0, dayosisi: 0 };
    const amt = Number(row.amount ?? 0);
    if (!Number.isFinite(amt)) continue;
    if (bucket === "ahadi") current.ahadi += amt;
    else if (bucket === "building") current.jengo += amt;
    else current.dayosisi += amt;
    paid.set(memberId, current);
  }
  return paid;
}

export type BroadcastKind = "campaign-2027" | "history-2026";

export async function queueParishPledgeBroadcast(params: {
  supabase: SupabaseClient;
  orgId: string;
  createdBy: string | null;
  kind: BroadcastKind;
}): Promise<{ queued: number; sent: number; failed: number; skippedNoPhone: number }> {
  const audience = await loadAudience(params.supabase, params.orgId);
  const paid =
    params.kind === "history-2026"
      ? await loadPaidByMember(params.supabase, params.orgId, 2026)
      : null;

  let queued = 0;
  for (const row of audience) {
    const body =
      params.kind === "campaign-2027"
        ? (() => {
            const submission = readCampaignPledgeSubmission(row.details);
            if (!submission) return buildCampaignInviteSms(row.name);
            return buildCampaignPledgeReceivedSms({
              name: row.name,
              offeringNumber: row.offeringNumber,
              amounts: submission.amounts,
            });
          })()
        : (() => {
            const pledged = readDisplayedHistoryPledges(row.details);
            const given = paid?.get(row.id) ?? { ahadi: 0, jengo: 0, dayosisi: 0 };
            return buildHistoryBalanceSms({
              name: row.name,
              pledged: {
                ahadi: amountNumber(pledged.ahadi),
                jengo: amountNumber(pledged.jengo),
                dayosisi: amountNumber(pledged.dayosisi),
              },
              paid: given,
            });
          })();

    const res = await sendAndLogSms({
      supabase: params.supabase,
      orgId: params.orgId,
      to: row.phone as string,
      body,
      createdBy: params.createdBy,
      sendNow: false,
    });
    if (res.ok) queued += 1;
  }

  const flushed = await dispatchQueuedSms(params.supabase, params.orgId, SEND_NOW_BATCH);
  return {
    queued,
    sent: flushed.sent,
    failed: flushed.failed,
    skippedNoPhone: 0,
  };
}
