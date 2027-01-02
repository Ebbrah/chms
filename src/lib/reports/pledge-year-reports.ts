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

function amountNumber(value: unknown): number {
  const n = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

function offeringKey(value: string): string {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return String(value ?? "").trim().toLowerCase();
  return digits.replace(/^0+/, "") || "0";
}

function yearBoundsIso(year: number) {
  return {
    start: `${year}-01-01T00:00:00+03:00`,
    end: `${year + 1}-01-01T00:00:00+03:00`,
  };
}

type MemberRow = {
  id: string;
  user_id: string | null;
  offering_number: string | null;
  member_details: unknown;
};

type SeedRow = {
  id: string;
  offering_number: string | null;
  full_name: string | null;
  pledge_ahadi: number | string | null;
  pledge_jengo: number | string | null;
  pledge_dayosisi: number | string | null;
  raw: unknown;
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

async function loadMembers(supabase: SupabaseClient): Promise<MemberRow[]> {
  return loadPaged(async (from, to) => {
    const res = await supabase
      .from("members")
      .select("id, user_id, offering_number, member_details")
      .order("created_at", { ascending: false })
      .range(from, to);
    return { data: (res.data ?? null) as MemberRow[] | null, error: res.error };
  });
}

async function loadSeeds(supabase: SupabaseClient): Promise<SeedRow[]> {
  return loadPaged(async (from, to) => {
    const res = await supabase
      .from("member_seeds")
      .select("id, offering_number, full_name, pledge_ahadi, pledge_jengo, pledge_dayosisi, raw")
      .order("created_at", { ascending: false })
      .range(from, to);
    return { data: (res.data ?? null) as SeedRow[] | null, error: res.error };
  });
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

async function loadPaidByMember(supabase: SupabaseClient, year: number) {
  const { start, end } = yearBoundsIso(year);
  const paid = new Map<string, { ahadi: number; jengo: number; dayosisi: number }>();
  const rows = await loadPaged(async (from, to) => {
    const res = await supabase
      .from("offerings")
      .select("member_id, amount, offering_types(name)")
      .gte("received_at", start)
      .lt("received_at", end)
      .order("received_at", { ascending: true })
      .range(from, to);
    return { data: res.data, error: res.error };
  });
  for (const row of rows) {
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
  return paid;
}

function memberName(
  details: Record<string, unknown>,
  userId: string | null,
  names: Map<string, string>,
  fallback = "",
) {
  const detailName = String(details.full_name ?? "").trim();
  const profileName = userId ? names.get(userId) ?? "" : "";
  return detailName || profileName || fallback || "—";
}

export async function loadHistoryPledgePaidRows(supabase: SupabaseClient): Promise<PledgePaidRow[]> {
  const [members, seeds, paid] = await Promise.all([
    loadMembers(supabase),
    loadSeeds(supabase),
    loadPaidByMember(supabase, PLEDGE_HISTORY_YEAR),
  ]);
  const names = await loadNamesByUserId(
    supabase,
    members.map((m) => String(m.user_id ?? "")),
  );
  const seedByOffering = new Map<string, SeedRow>();
  for (const seed of seeds) {
    const key = offeringKey(String(seed.offering_number ?? ""));
    if (key) seedByOffering.set(key, seed);
  }

  const rows: PledgePaidRow[] = [];
  const seenOffering = new Set<string>();

  for (const member of members) {
    const details = asMemberDetails(member.member_details);
    const pledged = readDisplayedHistoryPledges(details);
    let pledgedAhadi = amountNumber(pledged.ahadi);
    let pledgedJengo = amountNumber(pledged.jengo);
    let pledgedDayosisi = amountNumber(pledged.dayosisi);
    const offeringNumber = String(member.offering_number ?? "").trim();
    const key = offeringKey(offeringNumber);
    const seed = key ? seedByOffering.get(key) : undefined;
    if (pledgedAhadi <= 0 && pledgedJengo <= 0 && pledgedDayosisi <= 0 && seed) {
      pledgedAhadi = amountNumber(seed.pledge_ahadi);
      pledgedJengo = amountNumber(seed.pledge_jengo);
      pledgedDayosisi = amountNumber(seed.pledge_dayosisi);
    }
    const given = paid.get(member.id) ?? { ahadi: 0, jengo: 0, dayosisi: 0 };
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
    if (key) seenOffering.add(key);
    rows.push({
      id: member.id,
      name: memberName(details, member.user_id, names, String(seed?.full_name ?? "")),
      offeringNumber: offeringNumber || "—",
      pledgedAhadi,
      pledgedJengo,
      pledgedDayosisi,
      paidAhadi: given.ahadi,
      paidJengo: given.jengo,
      paidDayosisi: given.dayosisi,
    });
  }

  for (const seed of seeds) {
    const key = offeringKey(String(seed.offering_number ?? ""));
    if (!key || seenOffering.has(key)) continue;
    const pledgedAhadi = amountNumber(seed.pledge_ahadi);
    const pledgedJengo = amountNumber(seed.pledge_jengo);
    const pledgedDayosisi = amountNumber(seed.pledge_dayosisi);
    if (pledgedAhadi <= 0 && pledgedJengo <= 0 && pledgedDayosisi <= 0) continue;
    rows.push({
      id: `seed:${seed.id}`,
      name: String(seed.full_name ?? "").trim() || "—",
      offeringNumber: String(seed.offering_number ?? "").trim() || "—",
      pledgedAhadi,
      pledgedJengo,
      pledgedDayosisi,
      paidAhadi: 0,
      paidJengo: 0,
      paidDayosisi: 0,
    });
  }

  rows.sort((a, b) => a.offeringNumber.localeCompare(b.offeringNumber, undefined, { numeric: true }));
  return rows;
}

export async function loadCampaignPledgeRows(supabase: SupabaseClient): Promise<CampaignPledgeRow[]> {
  const [members, seeds] = await Promise.all([loadMembers(supabase), loadSeeds(supabase)]);
  const names = await loadNamesByUserId(
    supabase,
    members.map((m) => String(m.user_id ?? "")),
  );
  const rows: CampaignPledgeRow[] = [];
  const seenOffering = new Set<string>();

  for (const member of members) {
    const details = asMemberDetails(member.member_details);
    const submission = readCampaignPledgeSubmission(details);
    if (!submission) continue;
    const offeringNumber = String(member.offering_number ?? "").trim();
    const key = offeringKey(offeringNumber);
    if (key) seenOffering.add(key);
    rows.push({
      id: member.id,
      name: memberName(details, member.user_id, names),
      offeringNumber: offeringNumber || "—",
      ahadi: amountNumber(submission.amounts.ahadi),
      jengo: amountNumber(submission.amounts.jengo),
      dayosisi: amountNumber(submission.amounts.dayosisi),
    });
  }

  for (const seed of seeds) {
    const key = offeringKey(String(seed.offering_number ?? ""));
    if (!key || seenOffering.has(key)) continue;
    const submission = readCampaignPledgeSubmission(asMemberDetails(seed.raw));
    if (!submission) continue;
    rows.push({
      id: `seed:${seed.id}`,
      name: String(seed.full_name ?? "").trim() || "—",
      offeringNumber: String(seed.offering_number ?? "").trim() || "—",
      ahadi: amountNumber(submission.amounts.ahadi),
      jengo: amountNumber(submission.amounts.jengo),
      dayosisi: amountNumber(submission.amounts.dayosisi),
    });
  }

  rows.sort((a, b) => a.offeringNumber.localeCompare(b.offeringNumber, undefined, { numeric: true }));
  return rows;
}

export { PLEDGE_CAMPAIGN_YEAR, PLEDGE_HISTORY_YEAR };
