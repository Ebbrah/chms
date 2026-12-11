"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type WhatsappLogRow = {
  id: string;
  to_phone: string;
  body: string;
  status: string;
  sent_at: string | null;
  created_at: string;
  broadcast_id: string | null;
  attachment_url: string | null;
  attachment_name: string | null;
};

type LogTab = "individual" | "broadcast" | "inbox";

type BroadcastSummary = {
  broadcastId: string;
  sentAt: string | null;
  total: number;
  sent: number;
  failed: number;
  bodyPreview: string;
};

function summarizeBroadcasts(rows: WhatsappLogRow[]): BroadcastSummary[] {
  const byId = new Map<string, WhatsappLogRow[]>();
  for (const row of rows) {
    if (!row.broadcast_id) continue;
    const list = byId.get(row.broadcast_id) ?? [];
    list.push(row);
    byId.set(row.broadcast_id, list);
  }

  return [...byId.entries()]
    .map(([broadcastId, items]) => {
      let sent = 0;
      let failed = 0;
      let sentAt: string | null = null;
      for (const item of items) {
        if (item.status === "sent") sent += 1;
        else if (item.status === "failed") failed += 1;
        const candidate = item.sent_at ?? item.created_at;
        if (candidate && (!sentAt || candidate > sentAt)) sentAt = candidate;
      }
      return {
        broadcastId,
        sentAt,
        total: items.length,
        sent,
        failed,
        bodyPreview: items[0]?.body ?? "",
      };
    })
    .sort((a, b) => String(b.sentAt ?? "").localeCompare(String(a.sentAt ?? "")));
}

export function WhatsappMessageLog({ rows }: { rows: WhatsappLogRow[] }) {
  const [tab, setTab] = useState<LogTab>("individual");

  const individualRows = useMemo(
    () => rows.filter((r) => !r.broadcast_id),
    [rows],
  );
  const broadcastSummaries = useMemo(() => summarizeBroadcasts(rows), [rows]);

  const tabs: { id: LogTab; label: string }[] = [
    { id: "individual", label: "Individual messages" },
    { id: "broadcast", label: "Broadcast reports" },
    { id: "inbox", label: "Inbox" },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Button
            key={t.id}
            type="button"
            size="sm"
            variant={tab === t.id ? "default" : "outline"}
            className={cn(tab === t.id && t.id === "broadcast" && "bg-[#128C7E] hover:bg-[#075E54]")}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      <div className="rounded-md border border-[#25D366]/25 bg-[#25D366]/[0.03] dark:border-[#25D366]/20">
        {tab === "individual" ? (
          <MessageTable
            rows={individualRows}
            emptyLabel="No individual WhatsApp messages yet."
          />
        ) : null}

        {tab === "broadcast" ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Sent</TableHead>
                <TableHead>Recipients</TableHead>
                <TableHead>Sent / Failed</TableHead>
                <TableHead>Message</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {broadcastSummaries.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No broadcast reports yet.
                  </TableCell>
                </TableRow>
              ) : (
                broadcastSummaries.map((b) => (
                  <TableRow key={b.broadcastId} className="hover:bg-muted/40">
                    <TableCell>
                      <Link
                        href={`/dashboard/settings/whatsapp/broadcast/${b.broadcastId}`}
                        className="font-medium text-[#075E54] underline-offset-4 hover:underline dark:text-[#DCF8C6]"
                      >
                        {b.sentAt ? new Date(b.sentAt).toLocaleString() : "—"}
                      </Link>
                    </TableCell>
                    <TableCell>{b.total}</TableCell>
                    <TableCell>
                      <span className="text-green-700 dark:text-green-400">{b.sent} sent</span>
                      {b.failed > 0 ? (
                        <>
                          {" · "}
                          <span className="text-destructive">{b.failed} failed</span>
                        </>
                      ) : null}
                    </TableCell>
                    <TableCell className="max-w-xs truncate">
                      <Link
                        href={`/dashboard/settings/whatsapp/broadcast/${b.broadcastId}`}
                        className="hover:underline"
                      >
                        {b.bodyPreview}
                      </Link>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        ) : null}

        {tab === "inbox" ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            No incoming WhatsApp messages yet. Replies will appear here when inbound webhooks are
            connected.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function MessageTable({
  rows,
  emptyLabel,
}: {
  rows: WhatsappLogRow[];
  emptyLabel: string;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>To</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Sent</TableHead>
          <TableHead>Body</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={4} className="text-center text-muted-foreground">
              {emptyLabel}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((m) => (
            <TableRow key={m.id}>
              <TableCell>{m.to_phone}</TableCell>
              <TableCell>{m.status}</TableCell>
              <TableCell>
                {m.sent_at ? new Date(m.sent_at).toLocaleString() : "—"}
              </TableCell>
              <TableCell className="max-w-xs truncate">
                {m.attachment_name ? `[${m.attachment_name}] ` : ""}
                {m.body}
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
