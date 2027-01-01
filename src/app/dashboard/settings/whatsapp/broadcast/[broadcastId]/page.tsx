import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { WhatsappPageHeader } from "@/components/whatsapp/whatsapp-page-header";

export default async function WhatsappBroadcastDetailPage({
  params,
}: {
  params: Promise<{ broadcastId: string }>;
}) {
  const { broadcastId } = await params;
  const supabase = await createClient();

  const { data: rows, error } = await supabase
    .from("whatsapp_messages")
    .select("id, to_phone, body, status, sent_at, created_at, error, attachment_name")
    .eq("broadcast_id", broadcastId)
    .order("status", { ascending: true })
    .order("to_phone", { ascending: true });

  if (error || !rows?.length) notFound();

  const sent = rows.filter((r) => r.status === "sent");
  const failed = rows.filter((r) => r.status === "failed");
  const previewBody = String(rows[0]?.body ?? "");
  const sentAt = rows.reduce<string | null>((latest, row) => {
    const candidate = row.sent_at ? String(row.sent_at) : String(row.created_at);
    if (!latest || candidate > latest) return candidate;
    return latest;
  }, null);

  return (
    <div className="space-y-6">
      <WhatsappPageHeader />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Broadcast report</h2>
          <p className="text-sm text-muted-foreground">
            {sentAt ? new Date(sentAt).toLocaleString() : "—"} · {rows.length} recipients ·{" "}
            {sent.length} sent · {failed.length} failed
          </p>
          <p className="mt-2 max-w-2xl truncate text-sm">{previewBody}</p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <Link href="/dashboard/settings/whatsapp">Back to WhatsApp</Link>
        </Button>
      </div>

      <section className="space-y-2">
        <h3 className="font-medium text-green-700 dark:text-green-400">
          Sent ({sent.length})
        </h3>
        <RecipientTable rows={sent} empty="No successful deliveries." />
      </section>

      <section className="space-y-2">
        <h3 className="font-medium text-destructive">Failed ({failed.length})</h3>
        <RecipientTable rows={failed} empty="No failures for this broadcast." showError />
      </section>
    </div>
  );
}

function RecipientTable({
  rows,
  empty,
  showError,
}: {
  rows: {
    id: string;
    to_phone: string;
    status: string;
    sent_at: string | null;
    error?: string | null;
  }[];
  empty: string;
  showError?: boolean;
}) {
  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Phone</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Sent</TableHead>
            {showError ? <TableHead>Error</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={showError ? 4 : 3}
                className="text-center text-muted-foreground"
              >
                {empty}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{String(r.to_phone)}</TableCell>
                <TableCell>{String(r.status)}</TableCell>
                <TableCell>
                  {r.sent_at ? new Date(String(r.sent_at)).toLocaleString() : "—"}
                </TableCell>
                {showError ? (
                  <TableCell className="max-w-md text-sm text-muted-foreground">
                    {r.error ? String(r.error) : "—"}
                  </TableCell>
                ) : null}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
