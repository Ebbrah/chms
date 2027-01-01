import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyRoles } from "@/lib/auth/session";
import { isAdmin } from "@/lib/auth/permissions";
import { isSingleParishDeployment } from "@/lib/deployment";
import { loadAvailableFreeOfferingNumbers } from "@/lib/actions/free-offering-numbers";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FreeOfferingNumbersUploadClient } from "./upload-client";
import { FreeOfferingNumbersTable } from "./pool-table";

export const dynamic = "force-dynamic";

export default async function FreeOfferingNumbersPage() {
  if (!isSingleParishDeployment()) redirect("/dashboard");
  const roles = await getMyRoles();
  if (!isAdmin(roles)) redirect("/dashboard");

  const loaded = await loadAvailableFreeOfferingNumbers();
  if ("error" in loaded) redirect("/dashboard");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Free offering numbers</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Upload unused numbers between 1 and the last issued offering number. When a pending member is
            approved, the system assigns the smallest queued free number first, then continues incrementing
            only after the list is empty.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/dashboard/members">Back to members</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Upload .xlsx</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Use a column named Offering Number (or Namba), or put one number per row in the first column.
            Numbers that already belong to a member or an uploaded seed are skipped.
          </p>
          <FreeOfferingNumbersUploadClient />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Unused numbers ready to assign</CardTitle>
        </CardHeader>
        <CardContent>
          <FreeOfferingNumbersTable rows={loaded.rows} />
        </CardContent>
      </Card>
    </div>
  );
}
