"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toDisplayCaps } from "@/lib/format/name";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export type PaperMemberRow = {
  id: string;
  fullName: string;
  phone: string;
  offeringNumber: string;
  gender: string;
  householdName: string;
  updatedAt: string;
};

export function PaperMembersTable({ rows }: { rows: PaperMemberRow[] }) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => {
      return (
        row.fullName.toLowerCase().includes(q) ||
        row.phone.toLowerCase().includes(q) ||
        row.offeringNumber.toLowerCase().includes(q) ||
        row.householdName.toLowerCase().includes(q)
      );
    });
  }, [query, rows]);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Showing {filtered.length} of {rows.length}
        </p>
        <div className="flex w-full flex-col gap-2 sm:w-[360px] sm:flex-row sm:items-center">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, phone, offering no…"
            aria-label="Search paper members"
          />
          {query.trim() ? (
            <Button variant="outline" onClick={() => setQuery("")} type="button">
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      <div className="rounded-md border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Offering no.</TableHead>
              <TableHead>Gender</TableHead>
              <TableHead>Jumuiya</TableHead>
              <TableHead>Saved</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground">
                  No paper registrations yet.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{toDisplayCaps(row.fullName) || "—"}</TableCell>
                  <TableCell>{row.phone || "—"}</TableCell>
                  <TableCell>{row.offeringNumber || "Not assigned"}</TableCell>
                  <TableCell>{row.gender || "—"}</TableCell>
                  <TableCell>{row.householdName || "—"}</TableCell>
                  <TableCell>{row.updatedAt || "—"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
