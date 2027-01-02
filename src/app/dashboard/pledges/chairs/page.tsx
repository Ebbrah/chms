import Link from "next/link";
import { redirect } from "next/navigation";
import { userCanAccessChairPledges } from "@/lib/auth/chair-pledges";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChairPledgeUploadClient } from "./upload-client";
import { ChairPledgePaymentForm } from "./payment-form";
import { ChairPledgeExportButtons } from "./chairs-export-buttons";
import { CHAIR_PLEDGE_TITLE } from "@/lib/pledges/chair-pledges";
import { loadChairPledgePreviewRows } from "@/lib/pledges/load-chair-pledge-rows";
import { createClient } from "@/lib/supabase/server";
import { getMyOrgId } from "@/lib/auth/session";

export default async function ChairPledgesPage() {
  const access = await userCanAccessChairPledges();
  if (!access.allowed) redirect("/dashboard");

  const canUpload = access.canUpload;
  const supabase = await createClient();
  const orgId = await getMyOrgId();
  const { rows: exportRows } = orgId
    ? await loadChairPledgePreviewRows(supabase, orgId)
    : { rows: [] };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{CHAIR_PLEDGE_TITLE}</h1>
          <p className="text-sm text-muted-foreground">
            Family pledges stay on one total. Each offering number in a cell can see the same amounts on
            their dashboard.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ChairPledgeExportButtons rows={exportRows} />
          <Button variant="outline" asChild>
            <Link href="/dashboard/pledges/chairs/preview">Preview uploaded seeds</Link>
          </Button>
        </div>
      </div>

      {canUpload ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Upload Excel</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-sm text-muted-foreground">
              Columns: Name, Offering Number, Pledges (Ahadi), Paid Cash, Paid Bank, Paid Total, Balance
              (Bakaa). Two offering numbers in one cell (Bw & Bibi) are copied to both people.
            </p>
            <ChairPledgeUploadClient />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Record a payment</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-4 text-sm text-muted-foreground">
            Enter an offering number and the amount paid. The family chair-pledge seed and both
            dashboards update together.
          </p>
          <ChairPledgePaymentForm />
        </CardContent>
      </Card>
    </div>
  );
}
