/** Chair (viti) pledges: family-level seed import keyed by offering number. */

export const CHAIR_PLEDGE_TITLE = "Pledges for chairs (Viti)";

export type ChairPledgeChannel = "cash" | "bank";

export type ChairPledgeGroupAmounts = {
  pledged_amount: number;
  paid_cash: number;
  paid_bank: number;
  paid_total: number;
  balance: number;
};

export type ChairPledgeSeedInput = {
  offering_numbers: string[];
  full_name: string;
  pledged_amount: number;
  paid_cash: number;
  paid_bank: number;
  paid_total: number;
  balance: number;
};

export type ChairPledgeSeedRow = {
  id: string;
  group_id: string;
  offering_number: string;
  full_name: string;
  display_name: string;
  sibling_offering_numbers: string[];
} & ChairPledgeGroupAmounts;

function cleanText(v: unknown) {
  return String(v ?? "").trim();
}

export function moneyAmount(v: unknown): number {
  if (v === null || v === undefined || v === "") return 0;
  const n = Number(String(v).replace(/,/g, "").replace(/\s/g, "").trim());
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function normalizeChairAmounts(input: {
  pledged_amount?: unknown;
  paid_cash?: unknown;
  paid_bank?: unknown;
  paid_total?: unknown;
  balance?: unknown;
}): ChairPledgeGroupAmounts {
  const pledged_amount = moneyAmount(input.pledged_amount);
  const paid_cash = moneyAmount(input.paid_cash);
  const paid_bank = moneyAmount(input.paid_bank);
  const paidFromParts = Math.round((paid_cash + paid_bank) * 100) / 100;
  const paid_total = moneyAmount(input.paid_total) || paidFromParts;
  const balanceRaw = input.balance;
  const balance =
    balanceRaw === null || balanceRaw === undefined || String(balanceRaw).trim() === ""
      ? Math.round((pledged_amount - paid_total) * 100) / 100
      : moneyAmount(balanceRaw);
  return { pledged_amount, paid_cash, paid_bank, paid_total, balance };
}

export function applyChairPayment(
  current: ChairPledgeGroupAmounts,
  amount: number,
  channel: ChairPledgeChannel,
): ChairPledgeGroupAmounts {
  const add = moneyAmount(amount);
  const paid_cash = channel === "cash" ? moneyAmount(current.paid_cash + add) : current.paid_cash;
  const paid_bank = channel === "bank" ? moneyAmount(current.paid_bank + add) : current.paid_bank;
  const paid_total = moneyAmount(paid_cash + paid_bank);
  const balance = moneyAmount(current.pledged_amount - paid_total);
  return {
    pledged_amount: current.pledged_amount,
    paid_cash,
    paid_bank,
    paid_total,
    balance,
  };
}

/** Split "0123 / 0124" or "123, 124" family cells into distinct offering numbers. */
export function splitOfferingNumbers(raw: unknown): string[] {
  const text = cleanText(raw);
  if (!text) return [];
  const parts = text
    .split(/\s*(?:\/|,|&|;|\+|na|and)\s*/i)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(part);
  }
  return unique;
}

export function sanitizeOfferingSearch(raw: string) {
  return raw.trim().replace(/%/g, "").replace(/_/g, "");
}

/** Exact-match candidates (handles leading zeros like 123 → 0123). */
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

export function isFamiliaName(name: string) {
  return /^\s*familia\s+ya\b/i.test(name.trim());
}
