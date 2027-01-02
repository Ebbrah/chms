"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatAmountTZS } from "@/lib/format/amount";
import { envelopePledgeLabels } from "@/lib/offering/envelope-pledges";
import { PLEDGE_HISTORY_YEAR, type PledgePaidRow } from "@/lib/reports/pledge-year-reports";
import { downloadExcelSheet, downloadPdfTable } from "@/lib/export/download-table";

function money(n: number) {
  return formatAmountTZS(n);
}

export function HistoryPledgeReport({ rows }: { rows: PledgePaidRow[] }) {
  const labels = envelopePledgeLabels();
  const [query, setQuery] = useState("");
  const [exporting, setExporting] = useState<"xlsx" | "pdf" | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s/g, "");
    if (!q) return rows;
    return rows.filter((row) =>
      row.offeringNumber.toLowerCase().replace(/\s/g, "").includes(q),
    );
  }, [rows, query]);

  const totals = useMemo(
    () =>
      filtered.reduce(
        (sum, row) => ({
          pledgedAhadi: sum.pledgedAhadi + row.pledgedAhadi,
          paidAhadi: sum.paidAhadi + row.paidAhadi,
          pledgedJengo: sum.pledgedJengo + row.pledgedJengo,
          paidJengo: sum.paidJengo + row.paidJengo,
          pledgedDayosisi: sum.pledgedDayosisi + row.pledgedDayosisi,
          paidDayosisi: sum.paidDayosisi + row.paidDayosisi,
        }),
        {
          pledgedAhadi: 0,
          paidAhadi: 0,
          pledgedJengo: 0,
          paidJengo: 0,
          pledgedDayosisi: 0,
          paidDayosisi: 0,
        },
      ),
    [filtered],
  );

  async function exportXlsx() {
    setExporting("xlsx");
    try {
      await downloadExcelSheet(
        `${PLEDGE_HISTORY_YEAR} pledges`,
        `pledges-${PLEDGE_HISTORY_YEAR}.xlsx`,
        [
          { header: "Name", key: "name", width: 28 },
          { header: "Offering no.", key: "offeringNumber", width: 14 },
          { header: `${labels.ahadi} pledged`, key: "pledgedAhadi", width: 14 },
          { header: `${labels.ahadi} paid`, key: "paidAhadi", width: 14 },
          { header: `${labels.ahadi} balance`, key: "balAhadi", width: 14 },
          { header: `${labels.building} pledged`, key: "pledgedJengo", width: 14 },
          { header: `${labels.building} paid`, key: "paidJengo", width: 14 },
          { header: `${labels.building} balance`, key: "balJengo", width: 14 },
          { header: `${labels.fundShort} pledged`, key: "pledgedDayosisi", width: 16 },
          { header: `${labels.fundShort} paid`, key: "paidDayosisi", width: 14 },
          { header: `${labels.fundShort} balance`, key: "balDayosisi", width: 14 },
        ],
        filtered.map((row) => ({
          name: row.name,
          offeringNumber: row.offeringNumber,
          pledgedAhadi: row.pledgedAhadi,
          paidAhadi: row.paidAhadi,
          balAhadi: row.pledgedAhadi - row.paidAhadi,
          pledgedJengo: row.pledgedJengo,
          paidJengo: row.paidJengo,
          balJengo: row.pledgedJengo - row.paidJengo,
          pledgedDayosisi: row.pledgedDayosisi,
          paidDayosisi: row.paidDayosisi,
          balDayosisi: row.pledgedDayosisi - row.paidDayosisi,
        })),
      );
    } finally {
      setExporting(null);
    }
  }

  async function exportPdf() {
    setExporting("pdf");
    try {
      await downloadPdfTable(
        `${PLEDGE_HISTORY_YEAR} member pledges vs paid`,
        `pledges-${PLEDGE_HISTORY_YEAR}.pdf`,
        [
          "Name",
          "Offering",
          `${labels.ahadi} pldg`,
          "Paid",
          "Bal",
          `${labels.building} pldg`,
          "Paid",
          "Bal",
          `${labels.fundShort} pldg`,
          "Paid",
          "Bal",
        ],
        filtered.map((row) => [
          row.name,
          row.offeringNumber,
          money(row.pledgedAhadi),
          money(row.paidAhadi),
          money(row.pledgedAhadi - row.paidAhadi),
          money(row.pledgedJengo),
          money(row.paidJengo),
          money(row.pledgedJengo - row.paidJengo),
          money(row.pledgedDayosisi),
          money(row.paidDayosisi),
          money(row.pledgedDayosisi - row.paidDayosisi),
        ]),
      );
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by offering number…"
          aria-label="Search 2026 pledges by offering number"
          className="sm:max-w-xs"
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={exporting !== null} onClick={() => void exportXlsx()}>
            {exporting === "xlsx" ? "Inaendelea…" : "Export Excel"}
          </Button>
          <Button type="button" variant="secondary" disabled={exporting !== null} onClick={() => void exportPdf()}>
            {exporting === "pdf" ? "Inaendelea…" : "Export PDF"}
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Showing {filtered.length} of {rows.length} members.
      </p>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Offering no.</TableHead>
              <TableHead className="text-right">{labels.ahadi} pledged</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead className="text-right">{labels.building} pledged</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead className="text-right">{labels.fundShort} pledged</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={11} className="text-center text-muted-foreground">
                  No matching members.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>{row.offeringNumber}</TableCell>
                  <TableCell className="text-right">{money(row.pledgedAhadi)}</TableCell>
                  <TableCell className="text-right">{money(row.paidAhadi)}</TableCell>
                  <TableCell className="text-right">{money(row.pledgedAhadi - row.paidAhadi)}</TableCell>
                  <TableCell className="text-right">{money(row.pledgedJengo)}</TableCell>
                  <TableCell className="text-right">{money(row.paidJengo)}</TableCell>
                  <TableCell className="text-right">{money(row.pledgedJengo - row.paidJengo)}</TableCell>
                  <TableCell className="text-right">{money(row.pledgedDayosisi)}</TableCell>
                  <TableCell className="text-right">{money(row.paidDayosisi)}</TableCell>
                  <TableCell className="text-right">
                    {money(row.pledgedDayosisi - row.paidDayosisi)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
          {filtered.length ? (
            <TableFooter>
              <TableRow>
                <TableCell colSpan={2}>Total</TableCell>
                <TableCell className="text-right">{money(totals.pledgedAhadi)}</TableCell>
                <TableCell className="text-right">{money(totals.paidAhadi)}</TableCell>
                <TableCell className="text-right">
                  {money(totals.pledgedAhadi - totals.paidAhadi)}
                </TableCell>
                <TableCell className="text-right">{money(totals.pledgedJengo)}</TableCell>
                <TableCell className="text-right">{money(totals.paidJengo)}</TableCell>
                <TableCell className="text-right">
                  {money(totals.pledgedJengo - totals.paidJengo)}
                </TableCell>
                <TableCell className="text-right">{money(totals.pledgedDayosisi)}</TableCell>
                <TableCell className="text-right">{money(totals.paidDayosisi)}</TableCell>
                <TableCell className="text-right">
                  {money(totals.pledgedDayosisi - totals.paidDayosisi)}
                </TableCell>
              </TableRow>
            </TableFooter>
          ) : null}
        </Table>
      </div>
    </div>
  );
}
