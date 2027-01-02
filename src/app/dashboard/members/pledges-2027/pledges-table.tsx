"use client";

import { TableExportButtons } from "@/components/export/table-export-buttons";
import { downloadExcelSheet, downloadPdfTable } from "@/lib/export/download-table";
import { formatAmountTZS } from "@/lib/format/amount";
import { PLEDGE_CAMPAIGN_YEAR } from "@/lib/members/annual-pledges";
import type { EnvelopePledgeLabels } from "@/lib/offering/envelope-pledges";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export type Pledge2027TableRow = {
  id: string;
  name: string;
  offeringNumber: string;
  phone: string;
  status: string;
  submittedAt: string;
  ahadi: number;
  jengo: number;
  dayosisi: number;
};

function formatSubmitted(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Dar_es_Salaam",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function Pledges2027Table({
  rows,
  labels,
}: {
  rows: Pledge2027TableRow[];
  labels: EnvelopePledgeLabels;
}) {
  const totals = rows.reduce(
    (sum, row) => ({
      ahadi: sum.ahadi + row.ahadi,
      jengo: sum.jengo + row.jengo,
      dayosisi: sum.dayosisi + row.dayosisi,
    }),
    { ahadi: 0, jengo: 0, dayosisi: 0 },
  );

  return (
    <div className="space-y-3">
      <TableExportButtons
        disabled={rows.length === 0}
        onExcel={async () => {
          await downloadExcelSheet(
            `${PLEDGE_CAMPAIGN_YEAR} pledges`,
            `pledges-${PLEDGE_CAMPAIGN_YEAR}.xlsx`,
            [
              { header: "Name", key: "name", width: 28 },
              { header: "Offering no.", key: "offeringNumber", width: 14 },
              { header: "Phone", key: "phone", width: 16 },
              { header: "Status", key: "status", width: 16 },
              { header: "Submitted", key: "submitted", width: 20 },
              { header: labels.ahadi, key: "ahadi", width: 14 },
              { header: labels.building, key: "jengo", width: 14 },
              { header: labels.fundShort, key: "dayosisi", width: 16 },
            ],
            rows.map((row) => ({
              name: row.name,
              offeringNumber: row.offeringNumber,
              phone: row.phone,
              status: row.status,
              submitted: formatSubmitted(row.submittedAt),
              ahadi: row.ahadi,
              jengo: row.jengo,
              dayosisi: row.dayosisi,
            })),
          );
        }}
        onPdf={async () => {
          await downloadPdfTable(
            `${PLEDGE_CAMPAIGN_YEAR} member pledges`,
            `pledges-${PLEDGE_CAMPAIGN_YEAR}.pdf`,
            [
              "Name",
              "Offering",
              "Phone",
              "Status",
              "Submitted",
              labels.ahadi,
              labels.building,
              labels.fundShort,
            ],
            rows.map((row) => [
              row.name,
              row.offeringNumber,
              row.phone,
              row.status,
              formatSubmitted(row.submittedAt),
              formatAmountTZS(row.ahadi),
              formatAmountTZS(row.jengo),
              formatAmountTZS(row.dayosisi),
            ]),
          );
        }}
      />
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Offering no.</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Submitted</TableHead>
              <TableHead className="text-right">{labels.ahadi}</TableHead>
              <TableHead className="text-right">{labels.building}</TableHead>
              <TableHead className="text-right">{labels.fundShort}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.offeringNumber}</TableCell>
                <TableCell>{row.phone}</TableCell>
                <TableCell>{row.status}</TableCell>
                <TableCell>{formatSubmitted(row.submittedAt)}</TableCell>
                <TableCell className="text-right">{formatAmountTZS(row.ahadi)}</TableCell>
                <TableCell className="text-right">{formatAmountTZS(row.jengo)}</TableCell>
                <TableCell className="text-right">{formatAmountTZS(row.dayosisi)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={5}>Total</TableCell>
              <TableCell className="text-right">{formatAmountTZS(totals.ahadi)}</TableCell>
              <TableCell className="text-right">{formatAmountTZS(totals.jengo)}</TableCell>
              <TableCell className="text-right">{formatAmountTZS(totals.dayosisi)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </div>
  );
}
