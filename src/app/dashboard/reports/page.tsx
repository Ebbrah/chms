import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { getMyOrgId, getMyRoles } from "@/lib/auth/session";
import { canFinance, canViewCampaignPledgesNav, canViewJumuiyaReports, hasRole } from "@/lib/auth/permissions";
import { userHeadsPlanningCommittee } from "@/lib/auth/planning-committee";
import {
  loadCampaignPledgeRows,
  loadHistoryPledgePaidRows,
  PLEDGE_CAMPAIGN_YEAR,
  PLEDGE_HISTORY_YEAR,
} from "@/lib/reports/pledge-year-reports";
import { HistoryPledgeReport } from "./history-pledge-report";
import { CampaignPledgeReport } from "./campaign-pledge-report";

export default async function ReportsPage() {
  const roles = await getMyRoles();
  const jumuiya = canViewJumuiyaReports(roles);
  const finance = canFinance(roles);
  const planningHead = await userHeadsPlanningCommittee();
  const canPledgeReports =
    finance || (hasRole(roles, "committee_head") && planningHead) || canViewCampaignPledgesNav(roles);

  if (!jumuiya && !canPledgeReports) redirect("/dashboard");

  let historyRows = [] as Awaited<ReturnType<typeof loadHistoryPledgePaidRows>>;
  let campaignRows = [] as Awaited<ReturnType<typeof loadCampaignPledgeRows>>;
  let pledgeError: string | null = null;

  if (canPledgeReports) {
    const orgId = await getMyOrgId();
    if (orgId) {
      try {
        const supabase = await createClient();
        [historyRows, campaignRows] = await Promise.all([
          loadHistoryPledgePaidRows(supabase, orgId),
          loadCampaignPledgeRows(supabase, orgId),
        ]);
      } catch (e) {
        pledgeError = e instanceof Error ? e.message : "Could not load pledge reports.";
      }
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Reports & export</h1>
      </div>

      {canPledgeReports ? (
        <>
          {pledgeError ? <p className="text-sm text-destructive">{pledgeError}</p> : null}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {PLEDGE_HISTORY_YEAR} member pledges vs paid
              </CardTitle>
            </CardHeader>
            <CardContent>
              <HistoryPledgeReport rows={historyRows} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{PLEDGE_CAMPAIGN_YEAR} member pledges</CardTitle>
            </CardHeader>
            <CardContent>
              <CampaignPledgeReport rows={campaignRows} />
            </CardContent>
          </Card>
        </>
      ) : null}

      {jumuiya ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Members (Excel)</CardTitle>
            </CardHeader>
            <CardContent>
              <Button asChild variant="secondary">
                <Link href="/api/export/members" target="_blank" rel="noreferrer">
                  Download .xlsx
                </Link>
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Offerings (Excel)</CardTitle>
            </CardHeader>
            <CardContent>
              <Button asChild variant="secondary">
                <Link href="/api/export/offerings" target="_blank" rel="noreferrer">
                  Download .xlsx
                </Link>
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Members directory (PDF)</CardTitle>
            </CardHeader>
            <CardContent>
              <Button asChild variant="secondary">
                <Link href="/api/reports/members-pdf" target="_blank" rel="noreferrer">
                  Download .pdf
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
