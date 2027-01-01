/** Normalize an uploaded offering number into digits + display text. */

export const MAX_FREE_OFFERING_NUMBER_DIGITS = 12;
export const MAX_FREE_OFFERING_NUMBER_UPLOAD = 7000;

export function offeringNumberDigits(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .replace(/[^0-9]/g, "");
}

export function parseFreeOfferingNumber(raw: unknown): { offeringNumber: string; numberValue: number } | null {
  const display = String(raw ?? "").trim();
  const digits = offeringNumberDigits(display);
  if (!digits || digits.length > MAX_FREE_OFFERING_NUMBER_DIGITS) return null;
  const numberValue = Number(digits);
  if (!Number.isSafeInteger(numberValue) || numberValue < 1) return null;
  return { offeringNumber: display.replace(/\s+/g, " "), numberValue };
}

/** Split cells that list several numbers ("12 / 15" or "12, 15"). */
export function splitFreeOfferingNumberCells(raw: unknown): string[] {
  const text = String(raw ?? "").trim();
  if (!text) return [];
  return text
    .split(/\s*(?:\/|,|&|;|\+|na|and)\s*/i)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}
