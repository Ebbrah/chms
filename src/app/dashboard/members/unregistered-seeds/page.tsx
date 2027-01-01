import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyRoles } from "@/lib/auth/session";
import { canEnterPaperMembers, canFinance } from "@/lib/auth/permissions";
import { isSingleParishDeployment } from "@/lib/deployment";
import {
  PLEDGE_CAMPAIGN_YEAR,
  asMemberDetails,
  readCampaignPledgeSubmission,
} from "@/lib/members/annual-pledges";
import { Button } from "@/components/ui/button";
import { isPaperFedDetails } from "@/lib/members/registration-origin";
import {
  UnregisteredSeedsTable,
  type UnregisteredSeedRow,
} from "./unregistered-seeds-table";

type MemberSeedRow = {
  id: string;
  offering_number: string | null;
  full_name: string;
  gender: string | null;
  phone: string | null;
  pledge_ahadi: number | null;
  pledge_jengo: number | null;
  pledge_dayosisi: number | null;
  updated_at: string;
  raw: unknown;
};

function pledgeNumber(value: string): number | null {
  const n = Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
}

/** Paper registration stores 2027 pledges on the seed JSON. Prefer those over older envelope columns. */
function pledgesForList(seed: MemberSeedRow) {
  const campaign = readCampaignPledgeSubmission(asMemberDetails(seed.raw));
  if (!campaign) {
    return {
      pledge_ahadi: seed.pledge_ahadi,
      pledge_jengo: seed.pledge_jengo,
      pledge_dayosisi: seed.pledge_dayosisi,
    };
  }
  return {
    pledge_ahadi: pledgeNumber(campaign.amounts.ahadi),
    pledge_jengo: pledgeNumber(campaign.amounts.jengo),
    pledge_dayosisi: pledgeNumber(campaign.amounts.dayosisi),
  };
}

type MemberOfferingRow = {
  offering_number: string | null;
  user_id: string | null;
};

const PAGE_SIZE = 1000;

/** PostgREST returns at most 1,000 rows unless the query is paged. */
async function fetchAll<T>(
  run: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await run(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return all;
}

export default async function UnregisteredSeedsPage() {
  const roles = await getMyRoles();
  if (!canFinance(roles) && !canEnterPaperMembers(roles)) redirect("/dashboard");

  const supabase = await createClient();

  let seeds: MemberSeedRow[] = [];
  let members: MemberOfferingRow[] = [];
  let loadError: string | null = null;
  try {
    seeds = await fetchAll<MemberSeedRow>((from, to) =>
      supabase
        .from("member_seeds")
        .select(
          "id,offering_number,full_name,gender,phone,pledge_ahadi,pledge_jengo,pledge_dayosisi,updated_at,raw",
        )
        .order("updated_at", { ascending: false })
        .range(from, to),
    );
  } catch (error) {
    loadError = error instanceof Error ? error.message : "Could not load uploaded rows.";
  }
  try {
    members = await fetchAll<MemberOfferingRow>((from, to) =>
      supabase
        .from("members")
        .select("offering_number, user_id")
        .not("user_id", "is", null)
        .not("offering_number", "is", null)
        .order("id", { ascending: true })
        .range(from, to),
    );
  } catch {
    // Still show the uploaded rows if the registered-member lookup fails.
    members = [];
  }

  const registeredOfferingNumbers = new Set(
    members.map((m) => String(m.offering_number ?? "").trim()).filter(Boolean),
  );

  const toListRow = (seed: MemberSeedRow): UnregisteredSeedRow => {
    const offering = String(seed.offering_number ?? "").trim();
    const paper = isPaperFedDetails(seed.raw);
    const selfRegistered = Boolean(offering && registeredOfferingNumbers.has(offering));
    return {
      id: seed.id,
      offering_number: seed.offering_number,
      full_name: seed.full_name,
      gender: seed.gender,
      phone: seed.phone,
      paper,
      selfRegistered,
      ...pledgesForList(seed),
    };
  };

  const unregisteredSeeds = seeds.filter((seed) => {
    const row = toListRow(seed);
    return !row.paper && !row.selfRegistered;
  });
  const sortedUnregisteredSeeds = [...unregisteredSeeds]
    .sort((a, b) =>
      String(a.offering_number ?? "").localeCompare(String(b.offering_number ?? ""), undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    )
    .map(toListRow);
  const allListRows = seeds.map(toListRow);
  const canCorrect = isSingleParishDeployment() && canEnterPaperMembers(roles);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Uploaded but not registered</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Default list is offering numbers that are still only in the uploaded file.
            {isSingleParishDeployment()
              ? " Green badges mark paper entry or WhatsApp/self registration."
              : null}{" "}
            Pledge columns show {PLEDGE_CAMPAIGN_YEAR} amounts from paper registration when those
            were saved.
          </p>
          {loadError ? <p className="mt-2 text-sm text-destructive">{loadError}</p> : null}
        </div>
        {canFinance(roles) ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/dashboard/members">Back to members</Link>
            </Button>
          </div>
        ) : null}
      </div>
      <UnregisteredSeedsTable
        unmatchedRows={sortedUnregisteredSeeds}
        allRows={allListRows}
        canCorrect={canCorrect}
        allowShowAll={canFinance(roles)}
      />
    </div>
  );
}
