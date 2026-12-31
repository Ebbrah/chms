"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ExcelJS from "exceljs";
import { upsertFreeOfferingNumbers } from "@/lib/actions/free-offering-numbers";
import {
  MAX_FREE_OFFERING_NUMBER_UPLOAD,
  parseFreeOfferingNumber,
  splitFreeOfferingNumberCells,
} from "@/lib/members/free-offering-numbers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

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

export function FreeOfferingNumbersUploadClient() {
  const router = useRouter();
  const [numbers, setNumbers] = useState<string[]>([]);
  const [preview, setPreview] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [replaceAvailable, setReplaceAvailable] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);

  const canUpload = useMemo(() => numbers.length > 0 && !loading, [numbers.length, loading]);

  async function parseXlsx(f: File) {
    setError(null);
    setMessage(null);
    setPreview([]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await f.arrayBuffer());
    const ws = wb.worksheets[0];
    if (!ws) throw new Error("No worksheet found");

    const headerRow = ws.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell((cell, col) => {
      headers[col - 1] = normHeader(cellText(cell.value as ExcelCellLike));
    });

    const idx = (names: string[]) =>
      headers.findIndex((h) => names.some((n) => h.includes(normHeader(n))));

    let offeringIdx = idx([
      "offering",
      "offering number",
      "namba",
      "namba ya sadaka",
      "free number",
      "unused",
    ]);
    if (offeringIdx < 0) offeringIdx = 0;

    const unique: string[] = [];
    const seen = new Set<string>();
    let truncated = false;
    let duplicateCount = 0;

    for (let r = 1; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const raw = cellText(row.getCell(offeringIdx + 1).value as ExcelCellLike);
      if (!raw) continue;
      if (r === 1 && parseFreeOfferingNumber(raw) == null) continue;

      for (const part of splitFreeOfferingNumberCells(raw)) {
        const parsed = parseFreeOfferingNumber(part);
        if (!parsed) continue;
        const key = String(parsed.numberValue);
        if (seen.has(key)) {
          duplicateCount += 1;
          continue;
        }
        seen.add(key);
        unique.push(parsed.offeringNumber);
        if (unique.length >= MAX_FREE_OFFERING_NUMBER_UPLOAD) {
          truncated = true;
          break;
        }
      }
      if (truncated) break;
    }

    if (!unique.length) {
      throw new Error("Could not find offering numbers. Use a column named Offering Number, or put numbers in the first column.");
    }

    setPreview(unique.slice(0, 40));
    const truncationNote = truncated
      ? ` File has more rows; only the first ${MAX_FREE_OFFERING_NUMBER_UPLOAD} unique numbers were read.`
      : "";
    setMessage(
      duplicateCount
        ? `Parsed ${unique.length} unique free number(s). Ignored ${duplicateCount} duplicate(s). Preview shows the first 40.${truncationNote}`
        : `Parsed ${unique.length} unique free number(s). Preview shows the first 40.${truncationNote}`,
    );
    return unique;
  }

  async function onChoose(f: File | null) {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".xlsx")) {
      setError("Please upload an Excel .xlsx file.");
      setNumbers([]);
      setPreview([]);
      return;
    }
    try {
      setNumbers(await parseXlsx(f));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to parse file");
      setNumbers([]);
    }
  }

  async function onUpload() {
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await upsertFreeOfferingNumbers(
        numbers.map((offering_number) => ({ offering_number })),
        { replaceAvailable },
      );
      if ("error" in res && res.error) {
        setError(res.error);
        return;
      }
      const parts = [`Queued ${res.added} free number(s) for new registrations.`];
      if (res.skippedInUse) parts.push(`${res.skippedInUse} already belong to a member or seed and were skipped.`);
      if (res.alreadyQueued) parts.push(`${res.alreadyQueued} were already in the unused list.`);
      if (replaceAvailable) parts.push("Previous unused numbers were replaced.");
      setMessage(parts.join(" "));
      setNumbers([]);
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
          {loading ? "Uploading…" : "Upload free numbers"}
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          checked={replaceAvailable}
          onChange={(e) => setReplaceAvailable(e.target.checked)}
          disabled={loading}
        />
        Replace unused numbers currently in the list (already assigned numbers stay in history)
      </label>

      {preview.length ? (
        <div className="rounded-md border border-border p-3 text-sm">
          <div className="mb-2 font-medium">Preview</div>
          <p className="text-muted-foreground">{preview.join(", ")}</p>
        </div>
      ) : null}
    </div>
  );
}
