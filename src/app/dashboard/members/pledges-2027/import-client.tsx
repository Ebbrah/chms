"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ExcelJS from "exceljs";
import {
  importCampaignPledges2027,
  type CampaignPledgeImportRow,
} from "@/lib/actions/campaign-pledge-import";
import { PLEDGE_CAMPAIGN_YEAR } from "@/lib/members/annual-pledges";
import { maxSeedImportRows } from "@/lib/members/seed-import-limit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatAmountTZS } from "@/lib/format/amount";
import { envelopePledgeLabels } from "@/lib/offering/envelope-pledges";
import { parseAmountInput } from "@/lib/format/currency-input";

const MAX_ROWS = maxSeedImportRows();

type ExcelCellLike =
  | string
  | number
  | boolean
  | Date
  | null
  | undefined
  | { text?: string; hyperlink?: string; result?: unknown; formula?: string; richText?: Array<{ text?: string }> };

function cellText(v: ExcelCellLike) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v).trim();
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if (Array.isArray(v.richText) && v.richText.length) {
      return v.richText.map((r) => r.text ?? "").join("").trim();
    }
    if (typeof v.text === "string" && v.text.trim()) return v.text.trim();
    if (v.result !== undefined && v.result !== null) return String(v.result).trim();
    if (typeof v.hyperlink === "string" && v.hyperlink.trim()) return v.hyperlink.trim();
  }
  return String(v).trim();
}

function normHeader(v: string) {
  return v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function fmtPledge(raw: string) {
  const n = parseAmountInput(raw);
  return n ? formatAmountTZS(n) : "—";
}

export function CampaignPledgeImportClient() {
  const router = useRouter();
  const pledgeLabels = envelopePledgeLabels();
  const [rows, setRows] = useState<CampaignPledgeImportRow[]>([]);
  const [preview, setPreview] = useState<CampaignPledgeImportRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);

  const canUpload = useMemo(() => rows.length > 0 && !loading, [rows.length, loading]);

  async function parseXlsx(f: File) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await f.arrayBuffer());
    const ws = wb.worksheets[0];
    if (!ws) throw new Error("No worksheet found");

    let headerRowNumber = 1;
    let headers: string[] = [];
    const maxHeaderScan = Math.min(5, ws.rowCount);
    for (let r = 1; r <= maxHeaderScan; r += 1) {
      const candidate: string[] = [];
      ws.getRow(r).eachCell((cell, col) => {
        candidate[col - 1] = normHeader(cellText(cell.value as ExcelCellLike));
      });
      const joined = candidate.join(" ");
      if (
        joined.includes("offering") ||
        joined.includes("ffering") ||
        joined.includes("namba") ||
        joined.includes("ahadi")
      ) {
        headerRowNumber = r;
        headers = candidate;
        break;
      }
    }
    if (!headers.length) throw new Error("Could not find a header row.");

    const idx = (names: string[]) =>
      headers.findIndex((h) => names.some((n) => h.includes(normHeader(n))));

    const offeringIdx = idx([
      "offering number",
      "offering no",
      "offering",
      "ffering number",
      "member number",
      "namba ya bahasha",
      "namba",
    ]);
    const ahadiIdx = idx(["ahadi"]);
    const jengoIdx = idx(["jengo"]);
    const dayosisiIdx = idx(["maendeleo ya dayosisi", "maendeleo", "dayosisi"]);

    if (offeringIdx < 0) throw new Error("Could not find Offering number column.");
    if (ahadiIdx < 0) throw new Error("Could not find Ahadi column.");
    if (jengoIdx < 0) throw new Error("Could not find Jengo column.");
    if (dayosisiIdx < 0) throw new Error("Could not find Maendeleo ya Dayosisi column.");

    const seen = new Map<string, CampaignPledgeImportRow>();
    let truncated = false;
    for (let r = headerRowNumber + 1; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const cell = (i: number) => row.getCell(i + 1).value as ExcelCellLike;
      const offering_number = cellText(cell(offeringIdx));
      if (!offering_number) continue;
      if (!seen.has(offering_number) && seen.size >= MAX_ROWS) {
        truncated = true;
        break;
      }
      seen.set(offering_number, {
        offering_number,
        ahadi: cellText(cell(ahadiIdx)),
        jengo: cellText(cell(jengoIdx)),
        dayosisi: cellText(cell(dayosisiIdx)),
      });
    }
    const parsed = Array.from(seen.values());
    setPreview(parsed.slice(0, 25));
    setMessage(
      truncated
        ? `Parsed the first ${MAX_ROWS} offering-number rows. Duplicate offering numbers keep the last row.`
        : `Parsed ${parsed.length} offering-number row(s). Duplicate offering numbers keep the last row. Preview shows first 25.`,
    );
    return parsed;
  }

  async function onChoose(f: File | null) {
    if (!f) return;
    setError(null);
    setMessage(null);
    if (!f.name.toLowerCase().endsWith(".xlsx")) {
      setError("Please upload an Excel .xlsx file.");
      setRows([]);
      setPreview([]);
      return;
    }
    try {
      setRows(await parseXlsx(f));
    } catch (e) {
      setRows([]);
      setPreview([]);
      setError(e instanceof Error ? e.message : "Failed to parse file");
    }
  }

  async function onUpload() {
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await importCampaignPledges2027(rows);
      if ("error" in res && res.error) {
        setError(res.error);
        return;
      }
      setMessage(
        `Filled ${PLEDGE_CAMPAIGN_YEAR} pledges for ${res.appliedMembers} member profile(s)` +
          (res.appliedSeeds ? ` and ${res.appliedSeeds} uploaded seed row(s)` : "") +
          `. Skipped ${res.skippedSubmitted} already submitted in the app` +
          (res.skippedEmpty ? `, ${res.skippedEmpty} with no amounts` : "") +
          (res.unmatched ? `, ${res.unmatched} offering numbers not found` : "") +
          (res.invalid ? `, ${res.invalid} invalid amount row(s)` : "") +
          (res.smsQueued
            ? `. Receipt SMS queued for ${res.smsQueued} member(s) with a phone number`
            : "") +
          ". 2026 amounts were not replaced.",
      );
      setRows([]);
      setPreview([]);
      setFileInputKey((k) => k + 1);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {message ? (
        <Alert>
          <AlertTitle>2027 pledge file</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      ) : null}

      <p className="text-sm text-muted-foreground">
        Columns: Offering number, {pledgeLabels.ahadi}, {pledgeLabels.building},{" "}
        {pledgeLabels.fundFull}. This does not replace the member list. It only
        writes {PLEDGE_CAMPAIGN_YEAR} pledges for offering numbers that have not already
        submitted in the app.
      </p>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          key={fileInputKey}
          type="file"
          accept=".xlsx"
          onChange={(e) => void onChoose(e.target.files?.[0] ?? null)}
        />
        <Button type="button" disabled={!canUpload} onClick={() => void onUpload()}>
          {loading ? "Inaendelea…" : `Fill ${PLEDGE_CAMPAIGN_YEAR} pledges`}
        </Button>
      </div>

      {preview.length ? (
        <div className="rounded-md border border-border p-3 text-sm">
          <div className="mb-2 font-medium">Preview</div>
          <ul className="space-y-1 text-muted-foreground">
            {preview.map((r) => (
              <li key={r.offering_number}>
                {r.offering_number} — {pledgeLabels.ahadi} {fmtPledge(r.ahadi)},{" "}
                {pledgeLabels.building} {fmtPledge(r.jengo)}, {pledgeLabels.fundShort}{" "}
                {fmtPledge(r.dayosisi)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
