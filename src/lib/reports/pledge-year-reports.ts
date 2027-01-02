import type { SupabaseClient } from "@supabase/supabase-js";
import {
  PLEDGE_CAMPAIGN_YEAR,
  PLEDGE_HISTORY_YEAR,
  asMemberDetails,
  readCampaignPledgeSubmission,
  readDisplayedHistoryPledges,
} from "@/lib/members/annual-pledges";
import { classifyEnvelopePledge } from "@/lib/offering/envelope-pledges";

export type PledgePaidRow = {
  id: string;
  name: string;
  offeringNumber: string;
  pledgedAhadi: number;
  pledgedJengo: number;
  pledgedDayosisi: number;
  paidAhadi: number;
  paidJengo: number;
  paidDayosisi: number;
};

export type CampaignPledgeRow = {
  id: string;
  name: string;
  offeringNumber: string;
  ahadi: number;
  jengo: number;
  dayosisi: number;
};

const PAGE_SIZE = 1000;

function amountNumber(value: string): number {
  const n = Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

function yearBoundsIso(year: number) {
  return {
    start: `${year}-01-01T00:00:00+03:00`,
    end: `${year + 1}-01-01T00:00:00+03:00`,
  };
}

async function loadMembers(
  supabase: SupabaseClient,
  orgId: string,
): Promise<
  {
    id: string;
    user_id: string | null;
    phone: string | null;
    offering_number: string | null;
    member_details: unknown;
  }[]
> {
  const members: {
    id: string;
    user_id: string | null;
    phone: string | null;
    offering_number: string | null;
    member_details: unknown;
  }[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("members")
      .select("id, user_id, phone, offering_number, member_details")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    members.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return members;
}

async function loadNamesByUserId(supabase: SupabaseClient, userIds: string[]) {
  const nameByUserId = new Map<string, string>();
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const { data } = await supabase.from("profiles").select("id, full_name").in("id", chunk);
    for (const profile of data ?? []) {
      nameByUserId.set(String(profile.id), String(profile.full_name ?? "").trim());
    }
  }
  return nameByUserId;
}

async function loadPaidByMember(
  supabase: SupabaseClient,
  orgId: string,
  year: number,
) {
  const { start, end } = yearBoundsIso(year);
  const paid = new Map<string, { ahadi: number; jengo: number; dayosisi: number }>();
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("offerings")
      .select("member_id, amount, offering_types(name)")
      .eq("org_id", orgId)
      .gte("received_at", start)
      .lt("received_at", end)
      .order("received_at", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      const memberId = String(row.member_id ?? "");
      if (!memberId) continue;
      const otRaw = row.offering_types as { name?: string } | { name?: string }[] | null;
      const name = Array.isArray(otRaw) ? otRaw[0]?.name : otRaw?.name;
      const bucket = classifyEnvelopePledge(name);
      if (!bucket) continue;
      const current = paid.get(memberId) ?? { ahadi: 0, jengo: 0, dayosisi: 0 };
      const amt = Number(row.amount ?? 0);
      if (!Number.isFinite(amt)) continue;
      if (bucket === "ahadi") current.ahadi += amt;
      else if (bucket === "building") current.jengo += amt;
      else current.dayosisi += amt;
      paid.set(memberId, current);
    }
    if (!data || data.length < PAGE_SIZE) break;
  }
  return paid;
}

function memberName(
  details: Record<string, unknown>,
  userId: string | null,
  names: Map<string, string>,
) {
  const detailName = String(details.full_name ?? "").trim();
  const profileName = userId ? names.get(userId) ?? "" : "";
  return detailName || profileName || "—";
}

export async function loadHistoryPledgePaidRows(
  supabase: SupabaseClient,
  orgId: string,
): Promise<PledgePaidRow[]> {
  const members = await loadMembers(supabase, orgId);
  const names = await loadNamesByUserId(
    supabase,
    members.map((m) => String(m.user_id ?? "")),
  );
  const paid = await loadPaidByMember(supabase, orgId, PLEDGE_HISTORY_YEAR);

  const rows: PledgePaidRow[] = [];
  for (const member of members) {
    const details = asMemberDetails(member.member_details);
    const pledged = readDisplayedHistoryPledges(details);
    const given = paid.get(member.id) ?? { ahadi: 0, jengo: 0, dayosisi: 0 };
    const pledgedAhadi = amountNumber(pledged.ahadi);
    const pledgedJengo = amountNumber(pledged.jengo);
    const pledgedDayosisi = amountNumber(pledged.dayosisi);
    if (
      pledgedAhadi <= 0 &&
      pledgedJengo <= 0 &&
      pledgedDayosisi <= 0 &&
      given.ahadi <= 0 &&
      given.jengo <= 0 &&
      given.dayosisi <= 0
    ) {
      continue;
    }
    rows.push({
      id: member.id,
      name: memberName(details, member.user_id, names),
      offeringNumber: String(member.offering_number ?? "").trim() || "—",
      pledgedAhadi,
      pledgedJengo,
      pledgedDayosisi,
      paidAhadi: given.ahadi,
      paidJengo: given.jengo,
      paidDayosisi: given.dayosisi,
    });
  }
  rows.sort((a, b) => a.offeringNumber.localeCompare(b.offeringNumber, undefined, { numeric: true }));
  return rows;
}

export async function loadCampaignPledgeRows(
  supabase: SupabaseClient,
  orgId: string,
): Promise<CampaignPledgeRow[]> {
  const members = await loadMembers(supabase, orgId);
  const names = await loadNamesByUserId(
    supabase,
    members.map((m) => String(m.user_id ?? "")),
  );
  const rows: CampaignPledgeRow[] = [];
  for (const member of members) {
    const details = asMemberDetails(member.member_details);
    const submission = readCampaignPledgeSubmission(details);
    if (!submission) continue;
    rows.push({
      id: member.id,
      name: memberName(details, member.user_id, names),
      offeringNumber: String(member.offering_number ?? "").trim() || "—",
      ahadi: amountNumber(submission.amounts.ahadi),
      jengo: amountNumber(submission.amounts.jengo),
      dayosisi: amountNumber(submission.amounts.dayosisi),
    });
  }
  rows.sort((a, b) => a.offeringNumber.localeCompare(b.offeringNumber, undefined, { numeric: true }));
  return rows;
}

export { PLEDGE_CAMPAIGN_YEAR, PLEDGE_HISTORY_YEAR };
