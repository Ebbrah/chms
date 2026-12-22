import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { getMyRoles } from "@/lib/auth/session";
import { canEnterPaperMembers } from "@/lib/auth/permissions";
import { isSingleParishDeployment } from "@/lib/deployment";
import { PaperMembersTable, type PaperMemberRow } from "./paper-members-table";

export const dynamic = "force-dynamic";

type MemberListRow = {
  id: string;
  phone: string | null;
  offering_number: string | null;
  household_id: string | null;
  member_details: unknown;
  updated_at: string;
};

const PAGE_SIZE = 1000;

function detailText(details: unknown, key: string): string {
  if (!details || typeof details !== "object" || Array.isArray(details)) return "";
  return String((details as Record<string, unknown>)[key] ?? "").trim();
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

export default async function PaperMembersPage() {
  if (!isSingleParishDeployment()) redirect("/dashboard");

  const roles = await getMyRoles();
  if (!canEnterPaperMembers(roles)) redirect("/dashboard");

  const supabase = await createClient();
  const members: MemberListRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("members")
      .select("id, phone, offering_number, household_id, member_details, updated_at")
      .eq("status", "paper")
      .is("user_id", null)
      .order("updated_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      return (
        <div className="space-y-4">
          <h1 className="text-2xl font-semibold tracking-tight">Paper members</h1>
          <p className="text-sm text-destructive">{error.message}</p>
        </div>
      );
    }
    members.push(...((data ?? []) as MemberListRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }

  const householdIds = Array.from(
    new Set(members.map((row) => String(row.household_id ?? "")).filter(Boolean)),
  );
  const { data: households } = householdIds.length
    ? await supabase.from("households").select("id, name").in("id", householdIds)
    : { data: [] };
  const householdNameById = new Map(
    (households ?? []).map((household) => [
      String(household.id),
      String(household.name ?? "").trim(),
    ]),
  );

  const rows: PaperMemberRow[] = members.map((member) => ({
    id: member.id,
    fullName: detailText(member.member_details, "full_name"),
    phone: String(member.phone ?? "").trim(),
    offeringNumber: String(member.offering_number ?? "").trim(),
    gender: detailText(member.member_details, "gender"),
    householdName: householdNameById.get(String(member.household_id ?? "")) ?? "",
    updatedAt: formatSaved(member.updated_at),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Paper members</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Church members entered from paper forms. They stay on this list until they sign in
            with WhatsApp.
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
