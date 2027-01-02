import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { getMyRoles } from "@/lib/auth/session";
import { canFinance, hasRole } from "@/lib/auth/permissions";
import { userHeadsPlanningCommittee } from "@/lib/auth/planning-committee";
import { formatAmountTZS } from "@/lib/format/amount";
import {
  PLEDGE_CAMPAIGN_YEAR,
  asMemberDetails,
  readCampaignPledgeSubmission,
} from "@/lib/members/annual-pledges";
import { envelopePledgeLabels } from "@/lib/offering/envelope-pledges";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CampaignPledgeImportClient } from "./import-client";

type MemberPledgeRow = {
  id: string;
  user_id: string | null;
  phone: string | null;
  email: string | null;
  status: string | null;
  offering_number: string | null;
  member_details: unknown;
};

const PAGE_SIZE = 1000;

function amountNumber(value: string): number {
  const n = Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

function formatSubmitted(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Dar_es_Salaam",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function statusLabel(status: string | null, offeringNumber: string | null): string {
  if (status === "pending_offering_number" || !String(offeringNumber ?? "").trim()) {
    return "Pending approval";
  }
  if (status === "active") return "Active";
  return status?.trim() || "—";
}

export default async function Pledges2027Page() {
  const roles = await getMyRoles();
  const finance = canFinance(roles);
  const planningHead = await userHeadsPlanningCommittee();
  if (!finance && !(hasRole(roles, "committee_head") && planningHead)) {
    redirect("/dashboard");
  }

  const supabase = await createClient();
  const members: MemberPledgeRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("members")
      .select("id, user_id, phone, email, status, offering_number, member_details")
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      return (
        <div className="space-y-4">
          <h1 className="text-2xl font-semibold tracking-tight">
            {PLEDGE_CAMPAIGN_YEAR} pledges
          </h1>
          <p className="text-sm text-destructive">{error.message}</p>
        </div>
      );
    }
    members.push(...((data ?? []) as MemberPledgeRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }

  const userIds = Array.from(
    new Set(members.map((member) => String(member.user_id ?? "")).filter(Boolean)),
  );
  const { data: profiles } = userIds.length
    ? await supabase.from("profiles").select("id, full_name").in("id", userIds)
    : { data: [] };
  const nameByUserId = new Map(
    (profiles ?? []).map((profile) => [String(profile.id), String(profile.full_name ?? "").trim()]),
  );

  const rows = members.flatMap((member) => {
    const details = asMemberDetails(member.member_details);
    const submission = readCampaignPledgeSubmission(details);
    if (!submission) return [];
    const detailName = String(details.full_name ?? "").trim();
    const profileName = nameByUserId.get(String(member.user_id ?? "")) ?? "";
    return [
      {
        id: member.id,
        name: detailName || profileName || "—",
        offeringNumber: String(member.offering_number ?? "").trim() || "—",
        phone: String(member.phone ?? "").trim() || "—",
        status: statusLabel(member.status, member.offering_number),
        submittedAt: submission.submittedAt,
        ahadi: amountNumber(submission.amounts.ahadi),
        jengo: amountNumber(submission.amounts.jengo),
        dayosisi: amountNumber(submission.amounts.dayosisi),
      },
    ];
  });

  rows.sort((a, b) => {
    const byDate = b.submittedAt.localeCompare(a.submittedAt);
    if (byDate !== 0) return byDate;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });

  const totals = rows.reduce(
    (sum, row) => ({
      ahadi: sum.ahadi + row.ahadi,
      jengo: sum.jengo + row.jengo,
      dayosisi: sum.dayosisi + row.dayosisi,
    }),
    { ahadi: 0, jengo: 0, dayosisi: 0 },
  );

  const pledgeLabels = envelopePledgeLabels();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{PLEDGE_CAMPAIGN_YEAR} pledges</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {rows.length} {rows.length === 1 ? "member has" : "members have"} submitted{" "}
            {pledgeLabels.ahadi}, {pledgeLabels.building}, and {pledgeLabels.fundFull} for{" "}
            {PLEDGE_CAMPAIGN_YEAR}.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/dashboard/members">Back to members</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Fill {PLEDGE_CAMPAIGN_YEAR} pledges from Excel</CardTitle>
        </CardHeader>
        <CardContent>
          <CampaignPledgeImportClient />
        </CardContent>
      </Card>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No {PLEDGE_CAMPAIGN_YEAR} pledges yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Offering no.</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Submitted</TableHead>
                <TableHead className="text-right">{pledgeLabels.ahadi}</TableHead>
                <TableHead className="text-right">{pledgeLabels.building}</TableHead>
                <TableHead className="text-right">{pledgeLabels.fundShort}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>{row.offeringNumber}</TableCell>
                  <TableCell>{row.phone}</TableCell>
                  <TableCell>{row.status}</TableCell>
                  <TableCell>{formatSubmitted(row.submittedAt)}</TableCell>
                  <TableCell className="text-right">{formatAmountTZS(row.ahadi)}</TableCell>
                  <TableCell className="text-right">{formatAmountTZS(row.jengo)}</TableCell>
                  <TableCell className="text-right">{formatAmountTZS(row.dayosisi)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={5}>Total</TableCell>
                <TableCell className="text-right">{formatAmountTZS(totals.ahadi)}</TableCell>
                <TableCell className="text-right">{formatAmountTZS(totals.jengo)}</TableCell>
                <TableCell className="text-right">{formatAmountTZS(totals.dayosisi)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
    </div>
  );
}
