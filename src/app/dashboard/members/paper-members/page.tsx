import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { getMyRoles } from "@/lib/auth/session";
import { canEnterPaperMembers } from "@/lib/auth/permissions";
import { isSingleParishDeployment } from "@/lib/deployment";
import { asMemberDetails } from "@/lib/members/annual-pledges";
import { isPaperMemberRow, isPaperSeedRow } from "@/lib/members/registration-origin";
import { PaperMembersTable, type PaperMemberRow } from "./paper-members-table";

export const dynamic = "force-dynamic";

type MemberListRow = {
  id: string;
  user_id: string | null;
  phone: string | null;
  offering_number: string | null;
  household_id: string | null;
  member_details: unknown;
  status: string | null;
  updated_at: string;
};

type SeedListRow = {
  id: string;
  offering_number: string | null;
  full_name: string | null;
  gender: string | null;
  phone: string | null;
  updated_at: string;
  raw: unknown;
};

const PAGE_SIZE = 1000;

function detailText(details: unknown, key: string): string {
  return String(asMemberDetails(details)[key] ?? "").trim();
}

function formatSaved(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Dar_es_Salaam",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

async function fetchAll<T>(
  run: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ rows: T[]; error: string | null }> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await run(from, from + PAGE_SIZE - 1);
    if (error) return { rows: all, error: error.message };
    all.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return { rows: all, error: null };
}

function offeringKey(value: unknown): string {
  return String(value ?? "").trim();
}

export default async function PaperMembersPage() {
  if (!isSingleParishDeployment()) redirect("/dashboard");

  const roles = await getMyRoles();
  if (!canEnterPaperMembers(roles)) redirect("/dashboard");

  const supabase = await createClient();
  const [seedsResult, membersResult] = await Promise.all([
    fetchAll<SeedListRow>((from, to) =>
      supabase
        .from("member_seeds")
        .select("id, offering_number, full_name, gender, phone, updated_at, raw")
        .order("updated_at", { ascending: false })
        .range(from, to),
    ),
    fetchAll<MemberListRow>((from, to) =>
      supabase
        .from("members")
        .select("id, user_id, phone, offering_number, household_id, member_details, status, updated_at")
        .order("updated_at", { ascending: false })
        .range(from, to),
    ),
  ]);

  if (seedsResult.error || membersResult.error) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Paper members</h1>
        <p className="text-sm text-destructive">
          {seedsResult.error ?? membersResult.error}
        </p>
      </div>
    );
  }

  const paperSeeds = seedsResult.rows.filter((seed) => isPaperSeedRow(seed));
  const paperMembers = membersResult.rows.filter((member) => isPaperMemberRow(member));
  const membersBySeedId = new Map<string, MemberListRow>();
  const membersByOffering = new Map<string, MemberListRow>();
  // Attach any church row (tagged or not) so early paper seeds still pick up jumuiya/phone.
  for (const member of membersResult.rows) {
    const seedId = detailText(member.member_details, "paper_seed_id");
    if (seedId && !membersBySeedId.has(seedId)) membersBySeedId.set(seedId, member);
    const offering = offeringKey(member.offering_number);
    if (offering && !membersByOffering.has(offering)) membersByOffering.set(offering, member);
  }

  const usedMemberIds = new Set<string>();
  const householdIds = new Set<string>();
  const merged: Array<{
    id: string;
    seedId: string;
    fullName: string;
    phone: string;
    offeringNumber: string;
    gender: string;
    householdId: string;
    updatedAt: string;
    paper: boolean;
    selfRegistered: boolean;
  }> = [];

  for (const seed of paperSeeds) {
    const member =
      membersBySeedId.get(seed.id) ??
      (offeringKey(seed.offering_number)
        ? membersByOffering.get(offeringKey(seed.offering_number))
        : undefined);
    if (member) usedMemberIds.add(member.id);
    const details = member?.member_details ?? seed.raw;
    const householdId =
      String(member?.household_id ?? "").trim() || detailText(details, "household_id");
    if (householdId) householdIds.add(householdId);
    const updatedAt = [member?.updated_at, seed.updated_at]
      .filter(Boolean)
      .sort()
      .at(-1) as string;
    merged.push({
      id: member?.id ?? `seed:${seed.id}`,
      seedId: seed.id,
      fullName:
        detailText(details, "full_name") || String(seed.full_name ?? "").trim(),
      phone: String(member?.phone ?? seed.phone ?? "").trim() || detailText(details, "phone"),
      offeringNumber:
        offeringKey(member?.offering_number) ||
        offeringKey(seed.offering_number) ||
        detailText(details, "offering_number"),
      gender: detailText(details, "gender") || String(seed.gender ?? "").trim(),
      householdId,
      updatedAt: formatSaved(updatedAt),
      paper: true,
      selfRegistered: Boolean(member?.user_id),
    });
  }

  for (const member of paperMembers) {
    if (usedMemberIds.has(member.id)) continue;
    const details = member.member_details;
    const householdId = String(member.household_id ?? "").trim() || detailText(details, "household_id");
    if (householdId) householdIds.add(householdId);
    merged.push({
      id: member.id,
      seedId: detailText(details, "paper_seed_id"),
      fullName: detailText(details, "full_name"),
      phone: String(member.phone ?? "").trim() || detailText(details, "phone"),
      offeringNumber: offeringKey(member.offering_number) || detailText(details, "offering_number"),
      gender: detailText(details, "gender"),
      householdId,
      updatedAt: formatSaved(member.updated_at),
      paper: true,
      selfRegistered: Boolean(member.user_id),
    });
  }

  const { data: households } = householdIds.size
    ? await supabase
        .from("households")
        .select("id, name")
        .in("id", Array.from(householdIds))
    : { data: [] };
  const householdNameById = new Map(
    (households ?? []).map((household) => [
      String(household.id),
      String(household.name ?? "").trim(),
    ]),
  );

  const rows: PaperMemberRow[] = merged.map((row) => ({
    id: row.id,
    seedId: row.seedId,
    fullName: row.fullName,
    phone: row.phone,
    offeringNumber: row.offeringNumber,
    gender: row.gender,
    householdName: householdNameById.get(row.householdId) ?? "",
    updatedAt: row.updatedAt,
    paper: row.paper,
    selfRegistered: row.selfRegistered,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Paper members</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Everyone entered from a paper form, including people saved from 28 Dec before this list
            existed. Excel-only uploaded numbers stay on Uploaded but not registered. A green badge
            marks paper entry; Self registered means they later signed in with WhatsApp.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/dashboard/members/paper-entry">Paper registration</Link>
        </Button>
      </div>
      <PaperMembersTable rows={rows} />
    </div>
  );
}
