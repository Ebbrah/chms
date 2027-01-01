import { parseAmountInput } from "@/lib/format/currency-input";

/** Shown on the dashboard until 1 Jan 2027 (Africa/Dar_es_Salaam), then removed. */
export const PLEDGE_HISTORY_YEAR = 2026;

/** Campaign collected before the year starts, then copied onto the member record. */
export const PLEDGE_CAMPAIGN_YEAR = 2027;

export const PLEDGE_CAMPAIGN_BANNER =
  "Karibu uweke ahadi yako kwa Bwana kwa Mwaka 2027";

/** True through 31 Dec 2026 in the parish calendar. */
export function isBeforePledgeCampaignYear(now = new Date()): boolean {
  return pledgeCalendarYear(now) < PLEDGE_CAMPAIGN_YEAR;
}

export type PledgeAmounts = {
  ahadi: string;
  jengo: string;
  dayosisi: string;
};

type StoredYearPledge = PledgeAmounts & {
  submitted_at?: string;
  applied_at?: string;
};

const EMPTY_PLEDGES: PledgeAmounts = { ahadi: "", jengo: "", dayosisi: "" };

/** Parish calendar (East Africa), not the server's UTC year. */
export function pledgeCalendarYear(now = new Date()): number {
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Dar_es_Salaam",
    year: "numeric",
  }).format(now);
  return Number(year);
}

export function asMemberDetails(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return { ...(raw as Record<string, unknown>) };
}

function pledgesMap(details: Record<string, unknown>): Record<string, StoredYearPledge> {
  const raw = details.pledges_by_year;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, StoredYearPledge>;
}

function amountText(value: unknown): string {
  return String(value ?? "").trim();
}

export function pledgeAmountsFromLegacy(details: Record<string, unknown>): PledgeAmounts {
  return {
    ahadi: amountText(details.pledge_1),
    jengo: amountText(details.pledge_2),
    dayosisi: amountText(details.pledge_3),
  };
}

function storedYear(details: Record<string, unknown>, year: number): StoredYearPledge | null {
  const row = pledgesMap(details)[String(year)];
  if (!row || typeof row !== "object") return null;
  return row;
}

export function hasSubmittedPledgeYear(details: Record<string, unknown>, year: number): boolean {
  return Boolean(storedYear(details, year)?.submitted_at);
}

/** Submitted 2027 campaign row, including amounts shown after the year starts. */
export function readCampaignPledgeSubmission(
  details: Record<string, unknown>,
): { amounts: PledgeAmounts; submittedAt: string } | null {
  const row = storedYear(details, PLEDGE_CAMPAIGN_YEAR);
  if (!row?.submitted_at) return null;
  return {
    amounts: readDisplayedCampaignPledges(details),
    submittedAt: String(row.submitted_at),
  };
}

/** 2026 row: live profile pledges until 1 Jan 2027, then the snapshot taken at promotion. */
export function readDisplayedHistoryPledges(details: Record<string, unknown>): PledgeAmounts {
  const applied = Boolean(storedYear(details, PLEDGE_CAMPAIGN_YEAR)?.applied_at);
  if (applied) {
    const snap = storedYear(details, PLEDGE_HISTORY_YEAR);
    if (snap) {
      return {
        ahadi: amountText(snap.ahadi),
        jengo: amountText(snap.jengo),
        dayosisi: amountText(snap.dayosisi),
      };
    }
  }
  return pledgeAmountsFromLegacy(details);
}

export function readDisplayedCampaignPledges(details: Record<string, unknown>): PledgeAmounts {
  const row = storedYear(details, PLEDGE_CAMPAIGN_YEAR);
  // After 1 Jan 2027 the live profile fields are the new pledges, including later edits.
  if (row?.applied_at) return pledgeAmountsFromLegacy(details);
  if (!row?.submitted_at) return EMPTY_PLEDGES;
  return {
    ahadi: amountText(row.ahadi),
    jengo: amountText(row.jengo),
    dayosisi: amountText(row.dayosisi),
  };
}

export function normalizePledgeAmount(
  raw: unknown,
): { ok: true; value: string } | { ok: false; error: string } {
  const text = String(raw ?? "").trim();
  if (!text) return { ok: true, value: "0" };
  if (!/^[\d,.\s]+$/.test(text)) return { ok: false, error: "Weka kiasi sahihi (namba tu)." };
  const n = parseAmountInput(text);
  if (!Number.isFinite(n) || n < 0) return { ok: false, error: "Weka kiasi sahihi (0 au zaidi)." };
  return { ok: true, value: String(n) };
}

/**
 * Store the 2027 pledge without touching Ahadi/Jengo/Dayosisi on the profile.
 * Those fields stay as the 2026 pledge until the East Africa year rolls to 2027.
 */
export function withSubmittedCampaignPledge(
  details: Record<string, unknown>,
  amounts: PledgeAmounts,
  now = new Date(),
): Record<string, unknown> {
  const map = pledgesMap(details);
  const next: Record<string, unknown> = {
    ...details,
    pledges_by_year: {
      ...map,
      [String(PLEDGE_CAMPAIGN_YEAR)]: {
        ahadi: amounts.ahadi,
        jengo: amounts.jengo,
        dayosisi: amounts.dayosisi,
        submitted_at: now.toISOString(),
      },
    },
  };
  return applyCampaignPledgeIfDue(next, now);
}

/**
 * On/after 1 Jan 2027 (Africa/Dar_es_Salaam), copy the submitted 2027 amounts
 * onto pledge_1/2/3 and keep the previous amounts as the 2026 snapshot.
 * Returns the same object when nothing should change.
 */
export function applyCampaignPledgeIfDue(
  details: Record<string, unknown>,
  now = new Date(),
): Record<string, unknown> {
  if (pledgeCalendarYear(now) < PLEDGE_CAMPAIGN_YEAR) return details;

  const map = pledgesMap(details);
  const campaign = map[String(PLEDGE_CAMPAIGN_YEAR)];
  if (!campaign?.submitted_at || campaign.applied_at) return details;

  const historyKey = String(PLEDGE_HISTORY_YEAR);
  const history = map[historyKey] ?? pledgeAmountsFromLegacy(details);

  return {
    ...details,
    pledge_1: amountText(campaign.ahadi),
    pledge_2: amountText(campaign.jengo),
    pledge_3: amountText(campaign.dayosisi),
    pledges_by_year: {
      ...map,
      [historyKey]: {
        ahadi: amountText(history.ahadi),
        jengo: amountText(history.jengo),
        dayosisi: amountText(history.dayosisi),
      },
      [String(PLEDGE_CAMPAIGN_YEAR)]: {
        ...campaign,
        applied_at: now.toISOString(),
      },
    },
  };
}
