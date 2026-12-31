"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyOrgId, getMyRoles } from "@/lib/auth/session";
import { canUploadChairPledges } from "@/lib/auth/permissions";
import { chairPledgesEnabled, userCanAccessChairPledges } from "@/lib/auth/chair-pledges";
import {
  applyChairPayment,
  moneyAmount,
  normalizeChairAmounts,
  offeringNumberLookupVariants,
  splitOfferingNumbers,
  type ChairPledgeChannel,
  type ChairPledgeGroupAmounts,
  type ChairPledgeSeedInput,
} from "@/lib/pledges/chair-pledges";

const MAX_CHAIR_PLEDGE_IMPORT_ROWS = 2000;

async function canManageChairPledges() {
  const access = await userCanAccessChairPledges();
  return access.allowed;
}

async function orgContext() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const orgId = await getMyOrgId();
  return { supabase, user, orgId };
}

function revalidateChairPledgePaths() {
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/pledges/chairs");
  revalidatePath("/dashboard/pledges/chairs/preview");
}

async function findSeedByOfferingVariants(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  variants: string[],
) {
  for (const variant of variants) {
    const { data, error } = await supabase
      .from("chair_pledge_seeds")
      .select("id, group_id, offering_number, full_name")
      .eq("org_id", orgId)
      .ilike("offering_number", variant)
      .maybeSingle();
    if (error) return { error: error.message as string };
    if (data?.id) return { seed: data };
  }
  return { seed: null };
}

export async function lookupChairPledgeByOfferingNumber(offeringNumber: string) {
  if (!(await canManageChairPledges())) return { error: "Unauthorized" } as const;
  const { supabase, orgId } = await orgContext();
  if (!orgId) return { error: "No organization" } as const;

  const variants = offeringNumberLookupVariants(offeringNumber);
  if (!variants.length) return { found: false as const };

  const found = await findSeedByOfferingVariants(supabase, orgId, variants);
  if ("error" in found && found.error) return { error: found.error } as const;
  if (!found.seed) return { found: false as const };

  const { data: group, error } = await supabase
    .from("chair_pledge_groups")
    .select("id, display_name, pledged_amount, paid_cash, paid_bank, paid_total, balance")
    .eq("id", found.seed.group_id)
    .eq("org_id", orgId)
    .maybeSingle();
  if (error) return { error: error.message } as const;
  if (!group) return { found: false as const };

  const { data: siblings } = await supabase
    .from("chair_pledge_seeds")
    .select("offering_number")
    .eq("org_id", orgId)
    .eq("group_id", group.id);

  return {
    found: true as const,
    row: {
      seedId: String(found.seed.id),
      groupId: String(group.id),
      offeringNumber: String(found.seed.offering_number),
      fullName: String(found.seed.full_name ?? ""),
      displayName: String(group.display_name ?? ""),
      siblingOfferingNumbers: (siblings ?? [])
        .map((s) => String(s.offering_number ?? "").trim())
        .filter(Boolean),
      pledged_amount: Number(group.pledged_amount ?? 0),
      paid_cash: Number(group.paid_cash ?? 0),
      paid_bank: Number(group.paid_bank ?? 0),
      paid_total: Number(group.paid_total ?? 0),
      balance: Number(group.balance ?? 0),
    },
  };
}

export async function upsertChairPledgeSeeds(
  inputs: ChairPledgeSeedInput[],
  options?: { replaceExisting?: boolean },
) {
  if (!chairPledgesEnabled()) return { error: "Chair pledges are only available on the multi-parish app." };
  const roles = await getMyRoles();
  if (!canUploadChairPledges(roles)) return { error: "Only the parish admin can upload chair pledges" };

  const { supabase, orgId } = await orgContext();
  if (!orgId) return { error: "Unauthorized" };

  const families: ChairPledgeSeedInput[] = [];
  for (const input of inputs ?? []) {
    const offering_numbers = (input.offering_numbers ?? [])
      .flatMap((n) => splitOfferingNumbers(n))
      .map((n) => n.trim())
      .filter(Boolean);
    const uniqueNumbers = Array.from(new Set(offering_numbers.map((n) => n)));
    const full_name = String(input.full_name ?? "").trim() || uniqueNumbers.join(" / ");
    if (!uniqueNumbers.length) continue;
    families.push({
      offering_numbers: uniqueNumbers,
      full_name,
      ...normalizeChairAmounts(input),
    });
  }

  if (!families.length) return { error: "No valid rows found" };
  if (families.length > MAX_CHAIR_PLEDGE_IMPORT_ROWS) {
    return { error: `A single upload can include at most ${MAX_CHAIR_PLEDGE_IMPORT_ROWS} rows.` };
  }

  const offeringToFamily = new Map<string, ChairPledgeSeedInput>();
  let duplicateOfferingCount = 0;
  for (const family of families) {
    for (const offering of family.offering_numbers) {
      const key = offering.toLowerCase();
      if (offeringToFamily.has(key)) duplicateOfferingCount += 1;
      offeringToFamily.set(key, family);
    }
  }

  const uniqueFamilies: ChairPledgeSeedInput[] = [];
  const seenFamily = new Set<ChairPledgeSeedInput>();
  for (const family of offeringToFamily.values()) {
    if (seenFamily.has(family)) continue;
    seenFamily.add(family);
    const numbers = family.offering_numbers.filter((n) => offeringToFamily.get(n.toLowerCase()) === family);
    uniqueFamilies.push({ ...family, offering_numbers: numbers });
  }

  if (options?.replaceExisting) {
    const { error: payErr } = await supabase.from("chair_pledge_payments").delete().eq("org_id", orgId);
    if (payErr) return { error: payErr.message };
    const { error: seedErr } = await supabase.from("chair_pledge_seeds").delete().eq("org_id", orgId);
    if (seedErr) return { error: seedErr.message };
    const { error: groupErr } = await supabase.from("chair_pledge_groups").delete().eq("org_id", orgId);
    if (groupErr) return { error: groupErr.message };
  }

  let seedCount = 0;
  const chunkSize = 200;
  for (let i = 0; i < uniqueFamilies.length; i += chunkSize) {
    const slice = uniqueFamilies.slice(i, i + chunkSize);
    const groupRows = slice.map((family) => ({
      org_id: orgId,
      display_name: family.full_name,
      pledged_amount: family.pledged_amount,
      paid_cash: family.paid_cash,
      paid_bank: family.paid_bank,
      paid_total: family.paid_total,
      balance: family.balance,
    }));
    const { data: insertedGroups, error: groupInsErr } = await supabase
      .from("chair_pledge_groups")
      .insert(groupRows)
      .select("id");
    if (groupInsErr) return { error: groupInsErr.message };
    if (!insertedGroups?.length || insertedGroups.length !== slice.length) {
      return { error: "Could not create chair pledge groups" };
    }

    const seedRows: {
      org_id: string;
      group_id: string;
      offering_number: string;
      full_name: string;
      updated_at: string;
    }[] = [];
    slice.forEach((family, idx) => {
      const groupId = String(insertedGroups[idx]?.id ?? "");
      for (const offering_number of family.offering_numbers) {
        seedRows.push({
          org_id: orgId,
          group_id: groupId,
          offering_number,
          full_name: family.full_name,
          updated_at: new Date().toISOString(),
        });
      }
    });

    const { error: seedErr } = await supabase.from("chair_pledge_seeds").upsert(seedRows, {
      onConflict: "org_id,offering_number",
    });
    if (seedErr) return { error: seedErr.message };
    seedCount += seedRows.length;
  }

  if (!options?.replaceExisting) {
    const [{ data: allGroups }, { data: usedSeeds }] = await Promise.all([
      supabase.from("chair_pledge_groups").select("id").eq("org_id", orgId),
      supabase.from("chair_pledge_seeds").select("group_id").eq("org_id", orgId),
    ]);
    const used = new Set((usedSeeds ?? []).map((s) => String(s.group_id)));
    const emptyIds = (allGroups ?? []).map((g) => String(g.id)).filter((id) => !used.has(id));
    if (emptyIds.length) {
      await supabase.from("chair_pledge_groups").delete().eq("org_id", orgId).in("id", emptyIds);
    }
  }

  revalidateChairPledgePaths();
  return {
    ok: true as const,
    familyCount: uniqueFamilies.length,
    seedCount,
    duplicateOfferingCount,
  };
}

export async function recordChairPledgePayment(input: {
  offeringNumber: string;
  amount: number;
  channel?: ChairPledgeChannel;
}) {
  if (!(await canManageChairPledges())) return { error: "Unauthorized" };
  const { supabase, user, orgId } = await orgContext();
  if (!orgId || !user) return { error: "Unauthorized" };

  const amount = moneyAmount(input.amount);
  if (amount <= 0) return { error: "Enter an amount paid greater than zero" };
  const channel: ChairPledgeChannel = input.channel === "bank" ? "bank" : "cash";

  const variants = offeringNumberLookupVariants(input.offeringNumber);
  const found = await findSeedByOfferingVariants(supabase, orgId, variants);
  if ("error" in found && found.error) return { error: found.error };
  if (!found.seed) {
    return { error: "Hakuna ahadi ya viti yenye namba hii ya sadaka." };
  }

  const { data: group, error: gErr } = await supabase
    .from("chair_pledge_groups")
    .select("id, pledged_amount, paid_cash, paid_bank, paid_total, balance")
    .eq("id", found.seed.group_id)
    .eq("org_id", orgId)
    .maybeSingle();
  if (gErr || !group) return { error: "Chair pledge not found" };

  const next = applyChairPayment(
    {
      pledged_amount: Number(group.pledged_amount ?? 0),
      paid_cash: Number(group.paid_cash ?? 0),
      paid_bank: Number(group.paid_bank ?? 0),
      paid_total: Number(group.paid_total ?? 0),
      balance: Number(group.balance ?? 0),
    },
    amount,
    channel,
  );

  const { error: payErr } = await supabase.from("chair_pledge_payments").insert({
    org_id: orgId,
    group_id: group.id,
    offering_number: found.seed.offering_number,
    amount,
    channel,
    recorded_by: user.id,
  });
  if (payErr) return { error: payErr.message };

  const { error: upErr } = await supabase
    .from("chair_pledge_groups")
    .update({
      ...next,
      updated_at: new Date().toISOString(),
    })
    .eq("id", group.id)
    .eq("org_id", orgId);
  if (upErr) return { error: upErr.message };

  revalidateChairPledgePaths();
  return {
    ok: true as const,
    offeringNumber: String(found.seed.offering_number),
    fullName: String(found.seed.full_name ?? ""),
    ...next,
  };
}

export async function updateChairPledgeSeedRow(input: {
  seedId: string;
  offering_number: string;
  full_name: string;
  amounts: ChairPledgeGroupAmounts;
}) {
  if (!(await canManageChairPledges())) return { error: "Unauthorized" };
  const { supabase, orgId } = await orgContext();
  if (!orgId) return { error: "Unauthorized" };

  const offering_number = String(input.offering_number ?? "").trim();
  const full_name = String(input.full_name ?? "").trim();
  if (!offering_number) return { error: "Offering number is required" };
  if (!full_name) return { error: "Name is required" };
  const amounts = normalizeChairAmounts(input.amounts);

  const { data: seed, error } = await supabase
    .from("chair_pledge_seeds")
    .select("id, group_id, offering_number")
    .eq("id", input.seedId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (error || !seed) return { error: "Row not found" };

  const { error: seedErr } = await supabase
    .from("chair_pledge_seeds")
    .update({
      offering_number,
      full_name,
      updated_at: new Date().toISOString(),
    })
    .eq("id", seed.id)
    .eq("org_id", orgId);
  if (seedErr) {
    if (seedErr.message.toLowerCase().includes("duplicate") || seedErr.code === "23505") {
      return { error: "That offering number is already on another chair pledge row." };
    }
    return { error: seedErr.message };
  }

  const { error: groupErr } = await supabase
    .from("chair_pledge_groups")
    .update({
      display_name: full_name,
      ...amounts,
      updated_at: new Date().toISOString(),
    })
    .eq("id", seed.group_id)
    .eq("org_id", orgId);
  if (groupErr) return { error: groupErr.message };

  revalidateChairPledgePaths();
  return { ok: true as const };
}

export async function loadMemberChairPledge(offeringNumber: string | null | undefined) {
  if (!chairPledgesEnabled()) return null;
  const { supabase, orgId } = await orgContext();
  if (!orgId) return null;
  const variants = offeringNumberLookupVariants(String(offeringNumber ?? ""));
  if (!variants.length) return null;
  const found = await findSeedByOfferingVariants(supabase, orgId, variants);
  if ("error" in found || !found.seed) return null;

  const { data: group } = await supabase
    .from("chair_pledge_groups")
    .select("display_name, pledged_amount, paid_cash, paid_bank, paid_total, balance")
    .eq("id", found.seed.group_id)
    .eq("org_id", orgId)
    .maybeSingle();
  if (!group) return null;

  return {
    offeringNumber: String(found.seed.offering_number),
    seedName: String(found.seed.full_name ?? ""),
    displayName: String(group.display_name ?? ""),
    pledged_amount: Number(group.pledged_amount ?? 0),
    paid_cash: Number(group.paid_cash ?? 0),
    paid_bank: Number(group.paid_bank ?? 0),
    paid_total: Number(group.paid_total ?? 0),
    balance: Number(group.balance ?? 0),
  };
}
