"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ExcelJS from "exceljs";
import { upsertChairPledgeSeeds } from "@/lib/actions/chair-pledges";
import {
  moneyAmount,
  splitOfferingNumbers,
  type ChairPledgeSeedInput,
} from "@/lib/pledges/chair-pledges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatAmountTZS } from "@/lib/format/amount";

const MAX_ROWS = 2000;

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

export function ChairPledgeUploadClient() {
  const router = useRouter();
  const [rows, setRows] = useState<ChairPledgeSeedInput[]>([]);
  const [preview, setPreview] = useState<ChairPledgeSeedInput[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(false);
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
      if (joined.includes("offering") || joined.includes("namba") || joined.includes("ahadi")) {
        headerRowNumber = r;
        headers = candidate;
        break;
      }
    }
    if (!headers.length) {
      ws.getRow(1).eachCell((cell, col) => {
        headers[col - 1] = normHeader(cellText(cell.value as ExcelCellLike));
      });
    }

    const idx = (names: string[]) =>
      headers.findIndex((h) => names.some((n) => h.includes(normHeader(n))));

    const nameIdx = idx(["name", "jina", "full name"]);
    const offeringIdx = idx(["offering", "offering number", "namba", "namba ya sadaka"]);
    const pledgedIdx = idx(["ahadi", "pledge", "pledges"]);
    const cashIdx = idx(["cash", "taslim"]);
    const bankIdx = idx(["bank", "benki"]);
    const totalIdx = idx(["total", "jumla"]);
    const balanceIdx = idx(["bakaa", "balance", "salio"]);

    if (offeringIdx < 0) throw new Error("Could not find Offering Number column");
    if (pledgedIdx < 0) throw new Error("Could not find Pledges / Ahadi column");

    const parsed: ChairPledgeSeedInput[] = [];
    let truncated = false;
    for (let r = headerRowNumber + 1; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const cell = (i: number) => (i >= 0 ? (row.getCell(i + 1).value as ExcelCellLike) : null);
      const offeringRaw = cellText(cell(offeringIdx));
      const offering_numbers = splitOfferingNumbers(offeringRaw);
      if (!offering_numbers.length) continue;

      const paid_cash = moneyAmount(cellText(cell(cashIdx)));
      const paid_bank = moneyAmount(cellText(cell(bankIdx)));
      const paid_total = moneyAmount(cellText(cell(totalIdx))) || moneyAmount(paid_cash + paid_bank);
      const pledged_amount = moneyAmount(cellText(cell(pledgedIdx)));
      const balanceText = cellText(cell(balanceIdx));
      const balance =
        balanceText === "" ? moneyAmount(pledged_amount - paid_total) : moneyAmount(balanceText);

      parsed.push({
        offering_numbers,
        full_name: cellText(cell(nameIdx)) || offering_numbers.join(" / "),
        pledged_amount,
        paid_cash,
        paid_bank,
        paid_total,
        balance,
      });
      if (parsed.length >= MAX_ROWS) {
        truncated = true;
        break;
      }
    }

    setPreview(parsed.slice(0, 20));
    setMessage(
      truncated
        ? `Parsed ${parsed.length} row(s) (file truncated at ${MAX_ROWS}). Preview shows the first 20.`
        : `Parsed ${parsed.length} family row(s). Preview shows the first 20. Two offering numbers in one cell become two dashboard records that share one total.`,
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
      const res = await upsertChairPledgeSeeds(rows, { replaceExisting });
      if ("error" in res && res.error) {
        setError(res.error);
        return;
      }
      setMessage(
        `Uploaded ${res.familyCount} family pledge(s) as ${res.seedCount} offering-number seed(s).` +
          (res.duplicateOfferingCount
            ? ` Ignored ${res.duplicateOfferingCount} duplicate offering number(s); the last row wins.`
            : "") +
          (replaceExisting ? " Previous chair pledge rows were replaced." : ""),
      );
      setRows([]);
      setPreview([]);
      setFileInputKey((prev) => prev + 1);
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
          <AlertTitle>Import</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          key={fileInputKey}
          type="file"
          accept=".xlsx"
          onChange={(e) => void onChoose(e.target.files?.[0] ?? null)}
        />
        <Button type="button" disabled={!canUpload} onClick={() => void onUpload()}>
          {loading ? "Uploading…" : "Upload chair pledges"}
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          checked={replaceExisting}
          onChange={(e) => setReplaceExisting(e.target.checked)}
          disabled={loading}
        />
        Replace existing chair pledge seeds before upload
      </label>

      {preview.length ? (
        <div className="rounded-md border border-border p-3 text-sm">
          <div className="mb-2 font-medium">Preview</div>
          <ul className="space-y-1 text-muted-foreground">
            {preview.map((r, i) => (
              <li key={`${r.offering_numbers.join("-")}-${i}`}>
                {r.offering_numbers.join(" / ")} — {r.full_name} — Ahadi {formatAmountTZS(r.pledged_amount)},
                paid {formatAmountTZS(r.paid_total)}, bakaa {formatAmountTZS(r.balance)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
