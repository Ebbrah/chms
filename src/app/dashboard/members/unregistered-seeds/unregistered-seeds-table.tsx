"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatAmountTZS } from "@/lib/format/amount";
import { envelopePledgeLabels } from "@/lib/offering/envelope-pledges";
import { RegistrationOriginBadges } from "@/components/members/registration-origin-badge";
import { isSingleParishDeployment } from "@/lib/deployment";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export type UnregisteredSeedRow = {
  id: string;
  offering_number: string | null;
  full_name: string;
  gender: string | null;
  phone: string | null;
  pledge_ahadi: number | null;
  pledge_jengo: number | null;
  pledge_dayosisi: number | null;
  paper: boolean;
  selfRegistered: boolean;
};

function fmtPledge(v: number | null) {
  return v == null ? "—" : formatAmountTZS(v);
}

export function UnregisteredSeedsTable({
  unmatchedRows,
  allRows,
  canCorrect = false,
  allowShowAll = true,
}: {
  unmatchedRows: UnregisteredSeedRow[];
  allRows: UnregisteredSeedRow[];
  /** Sub admin and finance can open the paper form to fix a mistaken entry. */
  canCorrect?: boolean;
  /** Finance can also browse rows that already have a login. */
  allowShowAll?: boolean;
}) {
  const pledgeLabels = envelopePledgeLabels();
  const showOrigin = isSingleParishDeployment();
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const activeRows = showAll ? allRows : unmatchedRows;

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeRows;
    return activeRows.filter((row) => {
      const offering = String(row.offering_number ?? "").toLowerCase();
      const name = String(row.full_name ?? "").toLowerCase();
      const phone = String(row.phone ?? "").toLowerCase();
      return offering.includes(q) || name.includes(q) || phone.includes(q);
    });
  }, [activeRows, query]);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {allowShowAll ? (
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={showAll}
                onChange={(e) => setShowAll(e.target.checked)}
              />
              Show all uploaded rows
            </label>
          ) : (
            <span>
              {unmatchedRows.length} uploaded {unmatchedRows.length === 1 ? "member" : "members"}{" "}
              not yet paper-entered or self registered
            </span>
          )}
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-[460px] sm:flex-row sm:items-center sm:justify-end">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by offering no, name, phone..."
            aria-label="Search uploaded unregistered members"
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
              <TableHead>Offering no.</TableHead>
              <TableHead>Full name</TableHead>
              {showOrigin ? <TableHead>Origin</TableHead> : null}
              <TableHead>Gender</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>{pledgeLabels.ahadi}</TableHead>
              <TableHead>{pledgeLabels.building}</TableHead>
              <TableHead>{pledgeLabels.fundShort}</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={showOrigin ? 9 : 8} className="text-center text-muted-foreground">
                  No matching uploaded members.
                </TableCell>
              </TableRow>
            ) : (
              filteredRows.map((seed) => (
                <TableRow key={seed.id}>
                  <TableCell>{seed.offering_number}</TableCell>
                  <TableCell>{seed.full_name}</TableCell>
                  {showOrigin ? (
                    <TableCell>
                      <RegistrationOriginBadges
                        paper={seed.paper}
                        selfRegistered={seed.selfRegistered}
                        showSeedOnly
                      />
                    </TableCell>
                  ) : null}
                  <TableCell>{seed.gender ?? "—"}</TableCell>
                  <TableCell>{seed.phone ?? "—"}</TableCell>
                  <TableCell>{fmtPledge(seed.pledge_ahadi)}</TableCell>
                  <TableCell>{fmtPledge(seed.pledge_jengo)}</TableCell>
                  <TableCell>{fmtPledge(seed.pledge_dayosisi)}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/dashboard/members/unregistered-seeds/${seed.id}`}>View</Link>
                      </Button>
                      {canCorrect ? (
                        <Button variant="outline" size="sm" asChild>
                          <Link href={`/dashboard/members/paper-entry?seed=${seed.id}`}>Edit</Link>
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
