import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { getMyRoles } from "@/lib/auth/session";
import { canEnterPaperMembers } from "@/lib/auth/permissions";
import { isSingleParishDeployment } from "@/lib/deployment";
import { getResolvedParishOrgId } from "@/lib/members/registration-state";
import { loadMemberEditFormData } from "@/lib/members/member-form-data";
import { getPaperMemberSeedById } from "@/lib/actions/members";
import { PaperEntryClient } from "./paper-entry-client";

export const dynamic = "force-dynamic";

export default async function PaperMemberEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ seed?: string }>;
}) {
  if (!isSingleParishDeployment()) redirect("/dashboard");

  const roles = await getMyRoles();
  if (!canEnterPaperMembers(roles)) redirect("/dashboard");

  const orgId = await getResolvedParishOrgId();
  if (!orgId) redirect("/dashboard");

  const { seed: seedParam } = await searchParams;
  const [{ households, churchElderOptions, jumuiyaChairOptions }, loadedSeed] = await Promise.all([
    loadMemberEditFormData(orgId),
    seedParam ? getPaperMemberSeedById(seedParam) : Promise.resolve(null),
  ]);
  const initialSeed = loadedSeed && "ok" in loadedSeed ? loadedSeed.seed : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Paper registration</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Enter member profiles from paper forms without creating a login. If you leave offering
            number blank, the member appears on Pending registrations so finance can assign a number.
            When they later sign in with WhatsApp, this profile is reused.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/dashboard/members/paper-members">Paper members</Link>
        </Button>
      </div>
      <PaperEntryClient
        key={initialSeed?.seedId ?? "blank"}
        households={households}
        churchElderOptions={churchElderOptions}
        jumuiyaChairOptions={jumuiyaChairOptions}
        initialSeed={initialSeed}
      />
    </div>
  );
}
