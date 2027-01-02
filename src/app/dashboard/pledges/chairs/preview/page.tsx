import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyOrgId } from "@/lib/auth/session";
import { userCanAccessChairPledges } from "@/lib/auth/chair-pledges";
import { Button } from "@/components/ui/button";
import { ChairPledgePreviewTable } from "./preview-table";
import { CHAIR_PLEDGE_TITLE } from "@/lib/pledges/chair-pledges";
import { loadChairPledgePreviewRows } from "@/lib/pledges/load-chair-pledge-rows";

export default async function ChairPledgesPreviewPage() {
  const access = await userCanAccessChairPledges();
  if (!access.allowed) redirect("/dashboard");

  const supabase = await createClient();
  const orgId = await getMyOrgId();
  if (!orgId) redirect("/dashboard");

  const { rows, error } = await loadChairPledgePreviewRows(supabase, orgId);
  if (error) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{CHAIR_PLEDGE_TITLE}</h1>
        <p className="text-sm text-destructive">{error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{CHAIR_PLEDGE_TITLE}</h1>
          <p className="text-sm text-muted-foreground">
            {rows.length} offering-number {rows.length === 1 ? "row" : "rows"}. Parish totals count each
            family once.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/dashboard/pledges/chairs">Back to upload / payments</Link>
        </Button>
      </div>
      <ChairPledgePreviewTable rows={rows} />
    </div>
  );
}
