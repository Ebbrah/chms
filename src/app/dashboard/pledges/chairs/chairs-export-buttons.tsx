"use client";

import { TableExportButtons } from "@/components/export/table-export-buttons";
import { downloadExcelSheet, downloadPdfTable } from "@/lib/export/download-table";
import { formatAmountTZS } from "@/lib/format/amount";
import { CHAIR_PLEDGE_TITLE, type ChairPledgeSeedRow } from "@/lib/pledges/chair-pledges";

export function ChairPledgeExportButtons({ rows }: { rows: ChairPledgeSeedRow[] }) {
  return (
    <TableExportButtons
      disabled={rows.length === 0}
      onExcel={async () => {
        await downloadExcelSheet(
          CHAIR_PLEDGE_TITLE,
          "viti-pledges.xlsx",
          [
            { header: "Name", key: "name", width: 28 },
            { header: "Offering number", key: "offeringNumber", width: 16 },
            { header: "Family offering numbers", key: "family", width: 22 },
            { header: "Ahadi", key: "pledged", width: 14 },
            { header: "Cash", key: "cash", width: 14 },
            { header: "Bank", key: "bank", width: 14 },
            { header: "Paid total", key: "paidTotal", width: 14 },
            { header: "Bakaa", key: "balance", width: 14 },
          ],
          rows.map((row) => ({
            name: row.full_name,
            offeringNumber: row.offering_number,
            family: row.sibling_offering_numbers.join(" / "),
            pledged: row.pledged_amount,
            cash: row.paid_cash,
            bank: row.paid_bank,
            paidTotal: row.paid_total,
            balance: row.balance,
          })),
        );
      }}
      onPdf={async () => {
        await downloadPdfTable(
          CHAIR_PLEDGE_TITLE,
          "viti-pledges.pdf",
          ["Name", "Offering", "Family", "Ahadi", "Cash", "Bank", "Paid", "Bakaa"],
          rows.map((row) => [
            row.full_name,
            row.offering_number,
            row.sibling_offering_numbers.join(" / "),
            formatAmountTZS(row.pledged_amount),
            formatAmountTZS(row.paid_cash),
            formatAmountTZS(row.paid_bank),
            formatAmountTZS(row.paid_total),
            formatAmountTZS(row.balance),
          ]),
        );
      }}
    />
  );
}
