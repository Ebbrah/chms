"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function TableExportButtons({
  disabled,
  onExcel,
  onPdf,
}: {
  disabled?: boolean;
  onExcel: () => Promise<void>;
  onPdf: () => Promise<void>;
}) {
  const [exporting, setExporting] = useState<"xlsx" | "pdf" | null>(null);

  async function run(kind: "xlsx" | "pdf", fn: () => Promise<void>) {
    if (exporting) return;
    setExporting(kind);
    try {
      await fn();
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant="secondary"
        disabled={disabled || exporting !== null}
        onClick={() => void run("xlsx", onExcel)}
      >
        {exporting === "xlsx" ? "Inaendelea…" : "Export Excel"}
      </Button>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled || exporting !== null}
        onClick={() => void run("pdf", onPdf)}
      >
        {exporting === "pdf" ? "Inaendelea…" : "Export PDF"}
      </Button>
    </div>
  );
}
