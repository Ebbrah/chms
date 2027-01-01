"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { removeFreeOfferingNumber, type FreeOfferingNumberRow } from "@/lib/actions/free-offering-numbers";
import { ActionButton } from "@/components/ui/action-button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function FreeOfferingNumbersTable({ rows }: { rows: FreeOfferingNumberRow[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => row.offering_number.toLowerCase().includes(q));
  }, [query, rows]);

  async function onRemove(id: string) {
    if (!confirm("Remove this number from the unused list?")) return;
    setBusyId(id);
    setMsg(null);
    const res = await removeFreeOfferingNumber(id);
    setBusyId(null);
    if ("error" in res && res.error) {
      setMsg(res.error);
      return;
    }
    router.refresh();
  }

  if (!rows.length) {
    return <p className="text-sm text-muted-foreground">No unused offering numbers are queued yet.</p>;
  }

  return (
    <div className="space-y-3">
      {msg ? <p className="text-sm text-destructive">{msg}</p> : null}
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search unused numbers"
      />
      <p className="text-sm text-muted-foreground">
        {filtered.length} of {rows.length} unused number(s). The smallest eligible number is assigned first.
      </p>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Offering number</TableHead>
              <TableHead>Added</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.slice(0, 500).map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.offering_number}</TableCell>
                <TableCell>{row.created_at ? new Date(row.created_at).toLocaleDateString() : "—"}</TableCell>
                <TableCell className="text-right">
                  <ActionButton
                    variant="outline"
                    size="sm"
                    loading={busyId === row.id}
                    loadingText="Removing…"
                    onClick={() => void onRemove(row.id)}
                  >
                    Remove
                  </ActionButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {filtered.length > 500 ? (
        <p className="text-sm text-muted-foreground">Showing the first 500 matches. Search to narrow the list.</p>
      ) : null}
    </div>
  );
}
