import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChairPledgeSeedRow } from "@/lib/pledges/chair-pledges";

const PAGE_SIZE = 1000;

export async function loadChairPledgePreviewRows(
  supabase: SupabaseClient,
  orgId: string,
): Promise<{ rows: ChairPledgeSeedRow[]; error: string | null }> {
  const seeds: {
    id: string;
    group_id: string;
    offering_number: string;
    full_name: string;
  }[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("chair_pledge_seeds")
      .select("id, group_id, offering_number, full_name")
      .eq("org_id", orgId)
      .order("offering_number", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { rows: [], error: error.message };
    seeds.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }

  const groups: {
    id: string;
    display_name: string;
    pledged_amount: number | string | null;
    paid_cash: number | string | null;
    paid_bank: number | string | null;
    paid_total: number | string | null;
    balance: number | string | null;
  }[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("chair_pledge_groups")
      .select("id, display_name, pledged_amount, paid_cash, paid_bank, paid_total, balance")
      .eq("org_id", orgId)
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { rows: [], error: error.message };
    groups.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }

  const groupById = new Map(groups.map((g) => [String(g.id), g]));
  const siblingsByGroup = new Map<string, string[]>();
  for (const seed of seeds) {
    const list = siblingsByGroup.get(seed.group_id) ?? [];
    list.push(seed.offering_number);
    siblingsByGroup.set(seed.group_id, list);
  }

  const rows: ChairPledgeSeedRow[] = seeds.map((seed) => {
    const group = groupById.get(seed.group_id);
    return {
      id: seed.id,
      group_id: seed.group_id,
      offering_number: seed.offering_number,
      full_name: seed.full_name,
      display_name: String(group?.display_name ?? seed.full_name),
      sibling_offering_numbers: siblingsByGroup.get(seed.group_id) ?? [seed.offering_number],
      pledged_amount: Number(group?.pledged_amount ?? 0),
      paid_cash: Number(group?.paid_cash ?? 0),
      paid_bank: Number(group?.paid_bank ?? 0),
      paid_total: Number(group?.paid_total ?? 0),
      balance: Number(group?.balance ?? 0),
    };
  });

  return { rows, error: null };
}
