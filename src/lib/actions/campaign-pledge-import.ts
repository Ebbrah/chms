"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyOrgId, getMyRoles, getSessionUser } from "@/lib/auth/session";
import { notifyCampaignPledgeReceived } from "@/lib/sms/pledge-received";
import { canFinance, hasRole } from "@/lib/auth/permissions";
import { userHeadsPlanningCommittee } from "@/lib/auth/planning-committee";
import {
  PLEDGE_CAMPAIGN_YEAR,
  asMemberDetails,
  hasSubmittedPledgeYear,
  normalizePledgeAmount,
  withSubmittedCampaignPledge,
  type PledgeAmounts,
} from "@/lib/members/annual-pledges";
import { maxSeedImportRows } from "@/lib/members/seed-import-limit";

export type CampaignPledgeImportRow = {
  offering_number: string;
  ahadi: string;
  jengo: string;
  dayosisi: string;
};

const PAGE_SIZE = 1000;

function offeringMatchKey(value: string): string {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return String(value ?? "").trim().toLowerCase();
  return digits.replace(/^0+/, "") || "0";
}

async function canImportCampaignPledges() {
  const roles = await getMyRoles();
  if (canFinance(roles)) return true;
  return hasRole(roles, "committee_head") && (await userHeadsPlanningCommittee());
}

function parseAmounts(row: CampaignPledgeImportRow): PledgeAmounts | { error: string } {
  const ahadi = normalizePledgeAmount(row.ahadi);
  if (!ahadi.ok) return { error: ahadi.error };
  const jengo = normalizePledgeAmount(row.jengo);
  if (!jengo.ok) return { error: jengo.error };
  const dayosisi = normalizePledgeAmount(row.dayosisi);
  if (!dayosisi.ok) return { error: dayosisi.error };
  const total = Number(ahadi.value) + Number(jengo.value) + Number(dayosisi.value);
  if (total <= 0) return { error: "empty" };
  return { ahadi: ahadi.value, jengo: jengo.value, dayosisi: dayosisi.value };
}

/**
 * Fill 2027 Ahadi / Jengo / Dayosisi from Excel, matched by offering number.
 * Skips members who already submitted 2027 in the app. Does not replace the
 * member list or overwrite 2026 envelope amounts already stored on the profile.
 */
export async function importCampaignPledges2027(inputs: CampaignPledgeImportRow[]) {
  if (!(await canImportCampaignPledges())) return { error: "Unauthorized" } as const;

  const orgId = await getMyOrgId();
  if (!orgId) return { error: "Unauthorized" } as const;

  const byKey = new Map<string, CampaignPledgeImportRow>();
  for (const input of inputs ?? []) {
    const offering = String(input.offering_number ?? "").trim();
    if (!offering) continue;
    byKey.set(offeringMatchKey(offering), {
      offering_number: offering,
      ahadi: String(input.ahadi ?? "").trim(),
      jengo: String(input.jengo ?? "").trim(),
      dayosisi: String(input.dayosisi ?? "").trim(),
    });
  }

  const uniqueRows = Array.from(byKey.values());
  if (!uniqueRows.length) return { error: "No valid offering numbers found." } as const;

  const maxRows = maxSeedImportRows();
  if (uniqueRows.length > maxRows) {
    return { error: `A single upload can include at most ${maxRows} rows.` } as const;
  }

  const supabase = await createClient();

  type MemberRow = {
    id: string;
    user_id: string | null;
    phone: string | null;
    offering_number: string | null;
    member_details: unknown;
  };
  const members: MemberRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("members")
      .select("id, user_id, phone, offering_number, member_details")
      .eq("org_id", orgId)
      .not("offering_number", "is", null)
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { error: error.message } as const;
    members.push(...((data ?? []) as MemberRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }

  type SeedRow = {
    id: string;
    offering_number: string | null;
    phone: string | null;
    raw: unknown;
  };
  const seeds: SeedRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("member_seeds")
      .select("id, offering_number, phone, raw")
      .eq("org_id", orgId)
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { error: error.message } as const;
    seeds.push(...((data ?? []) as SeedRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }

  const membersByKey = new Map<string, MemberRow[]>();
  for (const member of members) {
    const key = offeringMatchKey(String(member.offering_number ?? ""));
    if (!key) continue;
    const list = membersByKey.get(key) ?? [];
    list.push(member);
    membersByKey.set(key, list);
  }

  const seedsByKey = new Map<string, SeedRow[]>();
  for (const seed of seeds) {
    const key = offeringMatchKey(String(seed.offering_number ?? ""));
    if (!key) continue;
    const list = seedsByKey.get(key) ?? [];
    list.push(seed);
    seedsByKey.set(key, list);
  }

  let appliedMembers = 0;
  let appliedSeeds = 0;
  let skippedSubmitted = 0;
  let skippedEmpty = 0;
  let unmatched = 0;
  let invalid = 0;
  const smsJobs: {
    phone: string | null;
    userId: string | null;
    offeringNumber: string | null;
    amounts: PledgeAmounts;
  }[] = [];
  const smsOfferingKeys = new Set<string>();

  for (const row of uniqueRows) {
    const key = offeringMatchKey(row.offering_number);
    const amounts = parseAmounts(row);
    if ("error" in amounts) {
      if (amounts.error === "empty") skippedEmpty += 1;
      else invalid += 1;
      continue;
    }

    const matchedMembers = membersByKey.get(key) ?? [];
    const matchedSeeds = seedsByKey.get(key) ?? [];
    if (!matchedMembers.length && !matchedSeeds.length) {
      unmatched += 1;
      continue;
    }

    for (const member of matchedMembers) {
      const details = asMemberDetails(member.member_details);
      if (hasSubmittedPledgeYear(details, PLEDGE_CAMPAIGN_YEAR)) {
        skippedSubmitted += 1;
        continue;
      }
      const next = withSubmittedCampaignPledge(details, amounts);
      const { error } = await supabase
        .from("members")
        .update({ member_details: next })
        .eq("id", member.id)
        .eq("org_id", orgId);
      if (error) return { error: error.message } as const;
      appliedMembers += 1;
      if (key && !smsOfferingKeys.has(key)) {
        smsOfferingKeys.add(key);
        smsJobs.push({
          phone: member.phone,
          userId: member.user_id,
          offeringNumber: member.offering_number,
          amounts,
        });
      }
    }

    for (const seed of matchedSeeds) {
      const raw = asMemberDetails(seed.raw);
      if (hasSubmittedPledgeYear(raw, PLEDGE_CAMPAIGN_YEAR)) continue;
      const prior =
        raw.pledges_by_year && typeof raw.pledges_by_year === "object" && !Array.isArray(raw.pledges_by_year)
          ? (raw.pledges_by_year as Record<string, unknown>)
          : {};
      // Keep seed envelope columns as 2026. Only stamp 2027 on the year map.
      const nextRaw = {
        ...raw,
        pledges_by_year: {
          ...prior,
          [String(PLEDGE_CAMPAIGN_YEAR)]: {
            ahadi: amounts.ahadi,
            jengo: amounts.jengo,
            dayosisi: amounts.dayosisi,
            submitted_at: new Date().toISOString(),
          },
        },
      };
      const { error } = await supabase
        .from("member_seeds")
        .update({ raw: nextRaw })
        .eq("id", seed.id)
        .eq("org_id", orgId);
      if (error) return { error: error.message } as const;
      appliedSeeds += 1;
      if (key && !smsOfferingKeys.has(key)) {
        smsOfferingKeys.add(key);
        smsJobs.push({
          phone: seed.phone,
          userId: null,
          offeringNumber: seed.offering_number,
          amounts,
        });
      }
    }
  }

  const sessionUser = await getSessionUser();
  const IMPORT_SMS_SEND_NOW = 15;
  for (let i = 0; i < smsJobs.length; i += 1) {
    const job = smsJobs[i];
    await notifyCampaignPledgeReceived({
      supabase,
      orgId,
      phone: job.phone,
      userId: job.userId,
      offeringNumber: job.offeringNumber,
      amounts: job.amounts,
      createdBy: sessionUser?.id ?? null,
      sendNow: i < IMPORT_SMS_SEND_NOW,
    });
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/members");
  revalidatePath("/dashboard/members/pledges-2027");
  revalidatePath("/dashboard/members/unregistered-seeds");
  revalidatePath("/dashboard/settings/sms");

  return {
    ok: true as const,
    year: PLEDGE_CAMPAIGN_YEAR,
    fileRows: uniqueRows.length,
    appliedMembers,
    appliedSeeds,
    skippedSubmitted,
    skippedEmpty,
    unmatched,
    invalid,
    smsQueued: smsJobs.length,
  };
}
