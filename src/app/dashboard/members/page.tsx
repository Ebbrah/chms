import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { getMyRoles } from "@/lib/auth/session";
import { canEnterPaperMembers, canFinance, canViewCampaignPledgesNav, isAdmin } from "@/lib/auth/permissions";
import { isSingleParishDeployment } from "@/lib/deployment";
import { MembersTable, type MemberRow, type ProfileRow } from "./members-table";

export default async function MembersPage() {
  const roles = await getMyRoles();
  if (!canFinance(roles)) {
    if (canEnterPaperMembers(roles)) redirect("/dashboard/members/unregistered-seeds");
    redirect("/dashboard");
  }

  const supabase = await createClient();
  const showPendingLink = canFinance(roles);
  const showPaperMembersLink = isSingleParishDeployment() && canEnterPaperMembers(roles);
  const showFreeNumbersLink = isSingleParishDeployment() && isAdmin(roles);
  const showPledge2027Link = canViewCampaignPledgesNav(roles);
  const [{ data: profiles }, { data: members }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, phone")
      .order("created_at", { ascending: false }),
    supabase
      .from("members")
      .select("id, user_id, email, phone, offering_number, status, member_details")
      .order("created_at", { ascending: false }),
  ]);

  const membersByUser = new Map<string, MemberRow>();
  for (const m of members ?? []) {
    const key = String(m.user_id ?? "");
    if (!key || membersByUser.has(key)) continue;
    membersByUser.set(key, m);
  }

  const membersByUserRecord: Record<string, MemberRow> = {};
  for (const [key, value] of membersByUser.entries()) {
    membersByUserRecord[key] = value;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Members</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {showPaperMembersLink ? (
            <Button variant="outline" asChild>
              <Link href="/dashboard/members/paper-members">Paper members</Link>
            </Button>
          ) : null}
          {showPendingLink ? (
            <Button variant="outline" asChild>
              <Link href="/dashboard/members/pending-registrations">Pending registrations</Link>
            </Button>
          ) : null}
          {showFreeNumbersLink ? (
            <Button variant="outline" asChild>
              <Link href="/dashboard/members/free-offering-numbers">Free offering numbers</Link>
            </Button>
          ) : null}
          {showPledge2027Link ? (
            <Button variant="outline" asChild>
              <Link href="/dashboard/members/pledges-2027">2027 pledges</Link>
            </Button>
          ) : null}
          <Button variant="outline" asChild>
            <Link href="/dashboard/members/unregistered-seeds">Uploaded but not registered</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/dashboard/members/cards">Members with offering cards</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/dashboard/members/import">Import from Excel</Link>
          </Button>
        </div>
      </div>
      <MembersTable profiles={(profiles ?? []) as ProfileRow[]} membersByUser={membersByUserRecord} />
    </div>
  );
}
