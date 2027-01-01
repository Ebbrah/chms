import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { getMyRoles } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  loadSignedInMemberContext,
  shouldShowCompleteRegistration,
} from "@/lib/members/registration-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatAmountTZS } from "@/lib/format/amount";
import { toDisplayCaps } from "@/lib/format/name";
import {
  canEnterPaperMembers,
  canFinance,
  canPastoral,
  canViewCampaignPledgesNav,
  hasRole,
} from "@/lib/auth/permissions";
import type { AppRole } from "@/lib/auth/roles";
import { CongregationNotesCard } from "./congregation-notes-card";
import { loadChairProfileForHousehold, loadEldersForHousehold } from "@/lib/members/household-leaders";
import { loadMemberYearlyPledgeTotals, type PledgeBucketTotals } from "@/lib/members/pledge-totals";
import { sanitizeMemberDetailsForDisplay } from "@/lib/members/sanitize-member-details";
import {
  hasSubmittedPledgeYear,
  isBeforePledgeCampaignYear,
  PLEDGE_CAMPAIGN_YEAR,
  PLEDGE_HISTORY_YEAR,
  readDisplayedCampaignPledges,
  readDisplayedHistoryPledges,
} from "@/lib/members/annual-pledges";
import { resolveMemberPledgeDetails } from "@/lib/actions/annual-pledges";
import { RegistrationProcessingNotice } from "@/components/members/registration-processing-notice";
import { DashboardAvatarUploader } from "./dashboard-avatar-uploader";
import { Pledge2027Dialog } from "./pledge-2027-dialog";
import { envelopePledgeLabels } from "@/lib/offering/envelope-pledges";
import { userCanAccessChairPledges } from "@/lib/auth/chair-pledges";
import { CHAIR_PLEDGE_TITLE } from "@/lib/pledges/chair-pledges";
import { isSingleParishDeployment } from "@/lib/deployment";

/** Sub Admin has no Members screen, so the upload list has to live on Home. */
function SubAdminUnregisteredCard({ roles }: { roles: AppRole[] }) {
  if (!canEnterPaperMembers(roles) || canFinance(roles)) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Uploaded but not registered</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          People from the uploaded file who do not have a login yet.
        </p>
        <Button asChild>
          <Link href="/dashboard/members/unregistered-seeds">Open list</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function CampaignPledgesAdminCard({ canAccess }: { canAccess: boolean }) {
  if (!canAccess) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>2027 pledges</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Members who have submitted Ahadi, Jengo, and Maendeleo ya Dayosisi for {PLEDGE_CAMPAIGN_YEAR}.
        </p>
        <Button asChild>
          <Link href="/dashboard/members/pledges-2027">Open 2027 pledges</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function ChairPledgesAdminCard({
  canAccess,
  canUpload,
}: {
  canAccess: boolean;
  canUpload: boolean;
}) {
  if (!canAccess) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{CHAIR_PLEDGE_TITLE}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {canUpload
            ? "Upload the chairs (viti) Excel file, record later payments, and preview seed rows."
            : "Record later payments against uploaded chair pledges and preview seed rows."}
        </p>
        <Button asChild>
          <Link href="/dashboard/pledges/chairs">{canUpload ? "Upload Excel" : "Open chair pledges"}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function vitiPledgeGroupsForMember(
  offeringNumber: string | null | undefined,
  seeds: Array<{
    offering_number?: string | null;
    chair_pledge_groups?: VitiPledgeGroup | VitiPledgeGroup[] | null;
  }>,
) {
  const memberKey = offeringKey(offeringNumber);
  if (!memberKey) return [];
  const seen = new Set<string>();
  const groups: VitiPledgeGroup[] = [];
  for (const seed of seeds) {
    if (offeringKey(seed.offering_number) !== memberKey) continue;
    const linked = seed.chair_pledge_groups;
    const group = Array.isArray(linked) ? linked[0] : linked;
    if (!group?.id || seen.has(group.id)) continue;
    seen.add(group.id);
    groups.push(group);
  }
  return groups;
}

function isVitiPledgeTitle(title: string) {
  return title.toLowerCase().includes("viti");
}

function offeringKey(value: string | null | undefined) {
  const digits = String(value ?? "").replace(/\D/g, "");
  const trimmed = digits.replace(/^0+/, "");
  return trimmed || (digits ? "0" : "");
}

type VitiPledgeGroup = {
  id: string;
  display_name: string | null;
  pledged_amount: number | string | null;
  paid_cash: number | string | null;
  paid_bank: number | string | null;
  paid_total: number | string | null;
  balance: number | string | null;
};

export default async function DashboardHomePage({
  searchParams,
}: {
  searchParams: Promise<{ registration?: string }>;
}) {
  const [{ registration }, roles, memberContext, supabase, chairAccess] = await Promise.all([
    searchParams,
    getMyRoles(),
    loadSignedInMemberContext(),
    createClient(),
    userCanAccessChairPledges(),
  ]);

  const profile = memberContext?.profile ?? null;
  const member = memberContext?.member ?? null;
  const registrationState = memberContext?.registrationState ?? null;
  const orgId = memberContext?.orgId ?? null;
  const details = sanitizeMemberDetailsForDisplay(member?.member_details) as Record<
    string,
    string | undefined
  >;
  const avatarUrl =
    details.passport_photo_url?.trim() ||
    (profile as { avatar_url?: string | null } | null)?.avatar_url ||
    null;
  const parishOrgId = orgId;

  // Minimal dashboard only when there is genuinely no member row yet.
  if (shouldShowCompleteRegistration(registrationState) && !member?.id) {
    const showRegistrationProcessing =
      registration === "submitted" && registrationState?.kind === "needs_onboarding";

    return (
      <div className="space-y-6">
        {showRegistrationProcessing ? (
          <RegistrationProcessingNotice pollWhileProcessing />
        ) : registration === "submitted" ? (
          <Alert>
            <AlertTitle>Registration submitted</AlertTitle>
            <AlertDescription>
              Your member profile has been submitted. The parish will review and assign your offering
              number.
            </AlertDescription>
          </Alert>
        ) : null}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Complete your member profile using the prompt above to unlock your full dashboard.
          </p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Your roles</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {roles.length === 0 ? (
              <span className="text-sm text-muted-foreground">No roles loaded.</span>
            ) : (
              roles.map((r) => (
                <Badge key={r} variant="secondary">
                  {toDisplayCaps(r.replaceAll("_", " "))}
                </Badge>
              ))
            )}
          </CardContent>
        </Card>
        <SubAdminUnregisteredCard roles={roles} />
        <CampaignPledgesAdminCard canAccess={canViewCampaignPledgesNav(roles)} />
        <ChairPledgesAdminCard canAccess={chairAccess.allowed} canUpload={chairAccess.canUpload} />
      </div>
    );
  }

  const householdId = member?.household_id ?? null;
  const pledgeDetails = member?.id
    ? await resolveMemberPledgeDetails(String(member.id), member.member_details)
    : {};
  const historyPledges = readDisplayedHistoryPledges(pledgeDetails);
  const campaignPledges = readDisplayedCampaignPledges(pledgeDetails);
  const campaignSubmitted = hasSubmittedPledgeYear(pledgeDetails, PLEDGE_CAMPAIGN_YEAR);
  // 2026 stays until 1 Jan 2027 (parish calendar); after that only 2027 remains.
  const showHistoryPledges = isBeforePledgeCampaignYear();

  const [
    householdResult,
    roleUsersResult,
    elders,
    chair,
    historyPledgeTotals,
    campaignPledgeTotals,
    notesRowsResult,
    otherPledgeRowsResult,
    vitiPledgeGroupsResult,
  ] = await Promise.all([
    householdId
      ? supabase
          .from("households")
          .select("name, chairperson_user_id")
          .eq("id", String(householdId))
          .maybeSingle()
      : Promise.resolve({ data: null }),
    parishOrgId
      ? supabase
          .from("user_roles")
          .select("role, user_id")
          .in("role", ["pastor", "assistant_pastor"])
          .eq("org_id", parishOrgId)
          .limit(4)
      : Promise.resolve({ data: [] as { role: string; user_id: string }[] }),
    loadEldersForHousehold(supabase, householdId),
    loadChairProfileForHousehold(supabase, householdId),
    showHistoryPledges && member?.id
      ? loadMemberYearlyPledgeTotals(supabase, member.id, PLEDGE_HISTORY_YEAR)
      : Promise.resolve({ ahadi: 0, jengo: 0, dayosisi: 0 }),
    member?.id
      ? loadMemberYearlyPledgeTotals(supabase, member.id, PLEDGE_CAMPAIGN_YEAR)
      : Promise.resolve({ ahadi: 0, jengo: 0, dayosisi: 0 }),
    supabase
      .from("congregation_notes")
      .select("id, title, body, image_url, created_at, author_user_id, household_id")
      .order("created_at", { ascending: false })
      .limit(20),
    member?.id
      ? supabase
          .from("member_other_pledges")
          .select("pledge_date, title, amount, paid_amount, full_name")
          .eq("member_id", member.id)
          .order("pledge_date", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: null }),
    !isSingleParishDeployment() && member?.offering_number
      ? supabase.from("chair_pledge_seeds").select(
          "offering_number, chair_pledge_groups(id, display_name, pledged_amount, paid_cash, paid_bank, paid_total, balance)",
        )
      : Promise.resolve({ data: null, error: null }),
  ]);

  const household = householdResult.data;
  const roleUserIds = Array.from(
    new Set((roleUsersResult.data ?? []).map((r) => String(r.user_id ?? "")).filter(Boolean)),
  );
  const { data: roleProfiles } = roleUserIds.length
    ? await supabase.from("profiles").select("id, full_name, phone").in("id", roleUserIds)
    : { data: [] };
  const profileById = new Map((roleProfiles ?? []).map((p) => [String(p.id), p]));
  const pastorId = (roleUsersResult.data ?? []).find((r) => r.role === "pastor")?.user_id ?? null;
  const assistantPastorId =
    (roleUsersResult.data ?? []).find((r) => r.role === "assistant_pastor")?.user_id ?? null;
  const pastor = pastorId ? profileById.get(String(pastorId)) : null;
  const assistantPastor = assistantPastorId ? profileById.get(String(assistantPastorId)) : null;

  const jumuiyaName = details?.jumuiya_name?.trim()
    ? details.jumuiya_name
    : household?.name ?? "Not assigned";

  const notesRows = notesRowsResult.data;
  const authorIds = Array.from(
    new Set((notesRows ?? []).map((n) => String(n.author_user_id ?? "")).filter(Boolean)),
  );
  const { data: authorProfiles } = authorIds.length
    ? await supabase.from("profiles").select("id, full_name").in("id", authorIds)
    : { data: [] };
  const authorMap = new Map((authorProfiles ?? []).map((p) => [String(p.id), String(p.full_name ?? "")]));
  const notes = (notesRows ?? []).map((n) => ({
    id: String(n.id),
    title: String(n.title ?? ""),
    body: String(n.body ?? ""),
    image_url: n.image_url ? String(n.image_url) : null,
    created_at: String(n.created_at ?? ""),
    author_user_id: String(n.author_user_id ?? ""),
    author_name: authorMap.get(String(n.author_user_id ?? "")) ?? "Unknown",
    scope_label: n.household_id ? "Taarifa ya Jumuiya" : "Taarifa ya Kanisa",
  }));

  const otherPledgeRows = (otherPledgeRowsResult.data ?? []).filter(
    (row) => !isVitiPledgeTitle(String(row.title ?? "")),
  );
  const vitiPledgeGroups = vitiPledgeGroupsForMember(
    member?.offering_number,
    vitiPledgeGroupsResult.error ? [] : (vitiPledgeGroupsResult.data ?? []),
  );

  function pledgeAmount(v: string | undefined): number {
    const n = Number(String(v ?? "").replace(/,/g, "").trim());
    return Number.isFinite(n) ? n : 0;
  }

  function pledgeDisplay(v: string | undefined): string {
    const n = pledgeAmount(v);
    if (!Number.isFinite(n) || n === 0) return v?.trim() ? v : "—";
    return formatAmountTZS(n);
  }

  const isPastor = hasRole(roles, "pastor");
  const isChair = hasRole(roles, "jumuiya_chairman");
  const isCommitteeHead = hasRole(roles, "committee_head");

  const memberStatusLabel =
    registrationState?.kind === "pending_approval"
      ? "Pending parish approval"
      : registrationState?.kind === "active"
        ? "Active"
        : (member?.status ?? "pending_profile");
  const showRegistrationSubmittedNotice =
    registration === "submitted" && registrationState?.kind !== "active";
  const showRegistrationProcessing =
    registration === "submitted" && registrationState?.kind === "needs_onboarding";

  return (
    <div className="space-y-6">
      {showRegistrationProcessing ? (
        <RegistrationProcessingNotice pollWhileProcessing />
      ) : showRegistrationSubmittedNotice ? (
        <Alert>
          <AlertTitle>Registration submitted</AlertTitle>
          <AlertDescription>
            Your member profile has been submitted. The parish will review and assign your offering number.
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        </div>
        <DashboardAvatarUploader avatarUrl={avatarUrl} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Your roles</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {roles.length === 0 ? (
            <span className="text-sm text-muted-foreground">No roles loaded.</span>
          ) : (
            roles.map((r) => (
              <Badge key={r} variant="secondary">
                {toDisplayCaps(r.replaceAll("_", " "))}
              </Badge>
            ))
          )}
        </CardContent>
      </Card>
      <SubAdminUnregisteredCard roles={roles} />
      <CampaignPledgesAdminCard canAccess={canViewCampaignPledgesNav(roles)} />
      <ChairPledgesAdminCard canAccess={chairAccess.allowed} canUpload={chairAccess.canUpload} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Your member details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <p>
              Offering number: <strong>{member?.offering_number ?? "Pending assignment"}</strong>
            </p>
            <p>
              Status: <strong>{memberStatusLabel}</strong>
            </p>
            <p>Jumuiya: {toDisplayCaps(jumuiyaName)}</p>
            <p>Occupation: {toDisplayCaps(details?.occupation ?? "—")}</p>
            <p>
              Pastor: <strong>{toDisplayCaps(String(pastor?.full_name ?? "—"))}</strong> ({String(pastor?.phone ?? "—")})
            </p>
            <p>
              Assistant pastor:{" "}
              <strong>{toDisplayCaps(String(assistantPastor?.full_name ?? "—"))}</strong> (
              {String(assistantPastor?.phone ?? "—")})
            </p>
            <p>
              Mzee wa kanisa 1: <strong>{toDisplayCaps(String(elders[0]?.full_name ?? "—"))}</strong> (
              {String(elders[0]?.phone ?? "—")})
            </p>
            <p>
              Mzee wa kanisa 2: <strong>{toDisplayCaps(String(elders[1]?.full_name ?? "—"))}</strong> (
              {String(elders[1]?.phone ?? "—")})
            </p>
            <p>
              Mwenyekiti wa Jumuiya: <strong>{toDisplayCaps(String(chair?.full_name ?? "—"))}</strong> (
              {String(chair?.phone ?? "—")})
            </p>
          </CardContent>
        </Card>
        <CongregationNotesCard
          notes={notes}
          canPostGlobal={isPastor || isCommitteeHead}
          canPostJumuiya={isChair}
          currentUserId={profile?.id ?? null}
          canModerateNotes={hasRole(roles, "admin") || canPastoral(roles)}
        />
      </div>
      {showHistoryPledges ? (
        <AnnualPledgeCard
          year={PLEDGE_HISTORY_YEAR}
          pledged={historyPledges}
          given={historyPledgeTotals}
          pledgeAmount={pledgeAmount}
          pledgeDisplay={pledgeDisplay}
        />
      ) : null}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle>Annual pledges ({PLEDGE_CAMPAIGN_YEAR})</CardTitle>
          {member?.id ? (
            <Pledge2027Dialog
              memberId={String(member.id)}
              initial={campaignPledges}
              submitted={campaignSubmitted}
            />
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          <AnnualPledgeTable
            pledged={campaignPledges}
            given={campaignPledgeTotals}
            pledgeAmount={pledgeAmount}
            pledgeDisplay={pledgeDisplay}
          />
        </CardContent>
      </Card>
      {vitiPledgeGroups.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Ahadi ya Viti</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Jina</TableHead>
                  <TableHead className="text-right">Aliyoahidi</TableHead>
                  <TableHead className="text-right">Taslimu</TableHead>
                  <TableHead className="text-right">Benki</TableHead>
                  <TableHead className="text-right">Jumla iliyolipwa</TableHead>
                  <TableHead className="text-right">Salio</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vitiPledgeGroups.map((row) => (
                  <TableRow key={String(row.id)}>
                    <TableCell>{toDisplayCaps(String(row.display_name ?? ""))}</TableCell>
                    <TableCell className="text-right">
                      {formatAmountTZS(Number(row.pledged_amount ?? 0))}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatAmountTZS(Number(row.paid_cash ?? 0))}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatAmountTZS(Number(row.paid_bank ?? 0))}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatAmountTZS(Number(row.paid_total ?? 0))}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatAmountTZS(Number(row.balance ?? 0))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Other pledges</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {otherPledgeRows.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead className="text-right">Pledged</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {otherPledgeRows.map((o, i) => {
                  const pledged = Number(o.amount ?? 0);
                  const paid = Number((o as { paid_amount?: number | null }).paid_amount ?? 0);
                  const balance = pledged - paid;
                  return (
                    <TableRow key={`${String(o.pledge_date)}-${i}`}>
                      <TableCell>{String(o.pledge_date)}</TableCell>
                      <TableCell>{String(o.title ?? "")}</TableCell>
                      <TableCell className="text-right">{formatAmountTZS(pledged)}</TableCell>
                      <TableCell className="text-right">{formatAmountTZS(paid)}</TableCell>
                      <TableCell className="text-right">{formatAmountTZS(balance)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <div className="px-4 py-4 text-sm text-muted-foreground">—</div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function AnnualPledgeCard({
  year,
  pledged,
  given,
  pledgeAmount,
  pledgeDisplay,
}: {
  year: number;
  pledged: { ahadi: string; jengo: string; dayosisi: string };
  given: PledgeBucketTotals;
  pledgeAmount: (value: string | undefined) => number;
  pledgeDisplay: (value: string | undefined) => string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Annual pledges ({year})</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <AnnualPledgeTable
          pledged={pledged}
          given={given}
          pledgeAmount={pledgeAmount}
          pledgeDisplay={pledgeDisplay}
        />
      </CardContent>
    </Card>
  );
}

function AnnualPledgeTable({
  pledged,
  given,
  pledgeAmount,
  pledgeDisplay,
}: {
  pledged: { ahadi: string; jengo: string; dayosisi: string };
  given: PledgeBucketTotals;
  pledgeAmount: (value: string | undefined) => number;
  pledgeDisplay: (value: string | undefined) => string;
}) {
  const labels = envelopePledgeLabels();
  const rows = [
    { label: labels.ahadi, amount: pledged.ahadi, given: given.ahadi },
    { label: labels.building, amount: pledged.jengo, given: given.jengo },
    { label: labels.fundFull, amount: pledged.dayosisi, given: given.dayosisi },
  ];

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Type</TableHead>
          <TableHead className="text-right">Pledged</TableHead>
          <TableHead className="text-right">Given</TableHead>
          <TableHead className="text-right">Balance</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.label}>
            <TableCell>{row.label}</TableCell>
            <TableCell className="text-right">{pledgeDisplay(row.amount)}</TableCell>
            <TableCell className="text-right">{formatAmountTZS(row.given)}</TableCell>
            <TableCell className="text-right">
              {formatAmountTZS(pledgeAmount(row.amount) - row.given)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
