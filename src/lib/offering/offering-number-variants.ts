/** Exact-match candidates for offering numbers (handles leading zeros). */
export function sanitizeOfferingSearch(raw: string) {
  return raw.trim().replace(/%/g, "").replace(/_/g, "");
}

export function offeringNumberLookupVariants(raw: string): string[] {
  const q = sanitizeOfferingSearch(raw);
  if (!q) return [];

  const variants = new Set<string>([q]);
  const digits = q.replace(/[^0-9]/g, "");
  const isNumericQuery = digits.length > 0 && digits === q.replace(/\s/g, "");
  if (isNumericQuery) {
    variants.add(digits);
    const maxPad = Math.max(8, digits.length + 2);
    for (let len = digits.length; len <= maxPad; len += 1) {
      variants.add(digits.padStart(len, "0"));
    }
  }
  return Array.from(variants);
}
