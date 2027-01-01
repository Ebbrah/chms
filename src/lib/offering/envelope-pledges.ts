import { isSingleParishDeployment } from "@/lib/deployment";

/**
 * Envelope pledges recorded against an offering number.
 *
 * Stored `offering_types.name` values stay Ahadi, Jengo, and Maendeleo ya Dayosisi
 * on both the multi-parish app and the single-parish app. Only the labels change.
 * Kijitonyama (single parish) sees Uwakili and Mfuko wa Elimu, the names on their cards.
 */
export type EnvelopePledgeLabels = {
  ahadi: string;
  /** Second envelope column (pledge_2 / stored name Jengo). */
  building: string;
  /** Third envelope column, full name (pledge_3 / stored name Maendeleo ya Dayosisi). */
  fundFull: string;
  /** Third column where the table previously said "Dayosisi". */
  fundShort: string;
  /** Member-form label for pledge_2. Platform keeps the longer registration wording. */
  buildingForm: string;
};

const PLATFORM_LABELS: EnvelopePledgeLabels = {
  ahadi: "Ahadi",
  building: "Jengo",
  fundFull: "Maendeleo ya Dayosisi",
  fundShort: "Dayosisi",
  buildingForm: "Ujenzi/Maendeleo ya Usharika",
};

const SINGLE_PARISH_LABELS: EnvelopePledgeLabels = {
  ahadi: "Ahadi",
  building: "Uwakili",
  fundFull: "Mfuko wa Elimu",
  fundShort: "Mfuko wa Elimu",
  buildingForm: "Uwakili",
};

/** Names stored in `offering_types.name`. Never rewritten for a deployment. */
export const STORED_ENVELOPE_PLEDGE_TYPE_NAMES = [
  "Ahadi",
  "Jengo",
  "Maendeleo ya Dayosisi",
] as const;

export function envelopePledgeLabels(): EnvelopePledgeLabels {
  return isSingleParishDeployment() ? SINGLE_PARISH_LABELS : PLATFORM_LABELS;
}

/** Names written to `offering_types.name`. Same on every deployment. */
export function envelopePledgeTypeNames(): readonly [string, string, string] {
  return STORED_ENVELOPE_PLEDGE_TYPE_NAMES;
}

/**
 * Names to search before inserting a type.
 * Single-parish databases may already have been renamed to Uwakili / Mfuko wa Elimu.
 * Reuse that row so gifts stay on one type. New rows are still created with the stored names.
 */
export function envelopePledgeTypeLookupNames(canonical: string): string[] {
  if (!isSingleParishDeployment()) return [canonical];
  if (canonical === "Jengo") return ["Jengo", "Uwakili"];
  if (canonical === "Maendeleo ya Dayosisi") {
    return ["Maendeleo ya Dayosisi", "Mfuko wa Elimu"];
  }
  return [canonical];
}

export type EnvelopePledgeBucket = "ahadi" | "building" | "fund";

/**
 * Bucket an offering-type name into the three envelope columns.
 * Multi-parish matching stays ahadi / jengo / maendeleo / dayosisi.
 * Single parish also recognizes the card labels, in case those names were already stored.
 */
export function classifyEnvelopePledge(typeName: string | null | undefined): EnvelopePledgeBucket | null {
  const n = String(typeName ?? "").toLowerCase();
  if (!n) return null;
  if (n.includes("ahadi")) return "ahadi";
  if (n.includes("jengo")) return "building";
  if (n.includes("maendeleo") || n.includes("dayosisi")) return "fund";
  if (!isSingleParishDeployment()) return null;
  if (n.includes("uwakili")) return "building";
  if (n.includes("mfuko") || n.includes("elimu")) return "fund";
  return null;
}

/** Exact stored names (plus single-parish aliases) that belong on the pledged-offerings table. */
export function isStoredEnvelopePledgeTypeName(typeName: string | null | undefined): boolean {
  const name = String(typeName ?? "");
  if ((STORED_ENVELOPE_PLEDGE_TYPE_NAMES as readonly string[]).includes(name)) return true;
  if (!isSingleParishDeployment()) return false;
  return name === "Uwakili" || name === "Mfuko wa Elimu";
}
