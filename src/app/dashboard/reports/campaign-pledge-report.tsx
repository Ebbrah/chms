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
import { PLEDGE_CAMPAIGN_YEAR, type CampaignPledgeRow } from "@/lib/reports/pledge-year-reports";
import { downloadExcelSheet, downloadPdfTable } from "@/lib/export/download-table";

function money(n: number) {
  return formatAmountTZS(n);
}

export function CampaignPledgeReport({ rows }: { rows: CampaignPledgeRow[] }) {
  const labels = envelopePledgeLabels();
  const [query, setQuery] = useState("");
  const [offeringDir, setOfferingDir] = useState<"asc" | "desc">("asc");
  const [exporting, setExporting] = useState<"xlsx" | "pdf" | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? rows.filter((row) => {
          const offering = row.offeringNumber.toLowerCase();
          const name = row.name.toLowerCase();
          return offering.includes(q) || name.includes(q);
        })
      : [...rows];
    list.sort((a, b) => {
      const cmp = a.offeringNumber.localeCompare(b.offeringNumber, undefined, { numeric: true });
      return offeringDir === "asc" ? cmp : -cmp;
    });
    return list;
  }, [rows, query, offeringDir]);

  const totals = useMemo(
    () =>
      filtered.reduce(
        (sum, row) => ({
          ahadi: sum.ahadi + row.ahadi,
          jengo: sum.jengo + row.jengo,
          dayosisi: sum.dayosisi + row.dayosisi,
        }),
        { ahadi: 0, jengo: 0, dayosisi: 0 },
      ),
    [filtered],
  );

  async function exportXlsx() {
    setExporting("xlsx");
    try {
      await downloadExcelSheet(
        `${PLEDGE_CAMPAIGN_YEAR} pledges`,
        `pledges-${PLEDGE_CAMPAIGN_YEAR}.xlsx`,
        [
          { header: "Name", key: "name", width: 28 },
          { header: "Offering no.", key: "offeringNumber", width: 14 },
          { header: labels.ahadi, key: "ahadi", width: 14 },
          { header: labels.building, key: "jengo", width: 14 },
          { header: labels.fundFull, key: "dayosisi", width: 18 },
          { header: "Total", key: "total", width: 14 },
        ],
        filtered.map((row) => ({
          name: row.name,
          offeringNumber: row.offeringNumber,
          ahadi: row.ahadi,
          jengo: row.jengo,
          dayosisi: row.dayosisi,
          total: row.ahadi + row.jengo + row.dayosisi,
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
        `${PLEDGE_CAMPAIGN_YEAR} member pledges`,
        `pledges-${PLEDGE_CAMPAIGN_YEAR}.pdf`,
        ["Name", "Offering no.", labels.ahadi, labels.building, labels.fundFull, "Total"],
        filtered.map((row) => [
          row.name,
          row.offeringNumber,
          money(row.ahadi),
          money(row.jengo),
          money(row.dayosisi),
          money(row.ahadi + row.jengo + row.dayosisi),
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
          placeholder="Search by name or offering number…"
          aria-label="Search 2027 pledges by name or offering number"
          className="sm:max-w-xs"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setOfferingDir((d) => (d === "asc" ? "desc" : "asc"))}
          >
            Offering no. {offeringDir === "asc" ? "↑" : "↓"}
          </Button>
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
              <TableHead className="text-right">{labels.ahadi}</TableHead>
              <TableHead className="text-right">{labels.building}</TableHead>
              <TableHead className="text-right">{labels.fundShort}</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground">
                  No matching members.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>{row.offeringNumber}</TableCell>
                  <TableCell className="text-right">{money(row.ahadi)}</TableCell>
                  <TableCell className="text-right">{money(row.jengo)}</TableCell>
                  <TableCell className="text-right">{money(row.dayosisi)}</TableCell>
                  <TableCell className="text-right">
                    {money(row.ahadi + row.jengo + row.dayosisi)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
          {filtered.length ? (
            <TableFooter>
              <TableRow>
                <TableCell colSpan={2}>Total</TableCell>
                <TableCell className="text-right">{money(totals.ahadi)}</TableCell>
                <TableCell className="text-right">{money(totals.jengo)}</TableCell>
                <TableCell className="text-right">{money(totals.dayosisi)}</TableCell>
                <TableCell className="text-right">
                  {money(totals.ahadi + totals.jengo + totals.dayosisi)}
                </TableCell>
              </TableRow>
            </TableFooter>
          ) : null}
        </Table>
      </div>
    </div>
  );
}
