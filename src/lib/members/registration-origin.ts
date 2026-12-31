import { asMemberDetails } from "@/lib/members/annual-pledges";

/** How a congregation row was registered, vs Excel seed-only. */
export type RegistrationKind = "paper" | "self_registered" | "seed_only";

/** Keys the paper form writes into seed/member JSON. Excel import does not. */
const PAPER_FORM_KEYS = [
  "registration_source",
  "paper_seed_id",
  "church_elder_user_id",
  "jumuiya_chairperson_user_id",
  "church_elder_name",
  "jumuiya_chairperson",
  "birth_date",
  "marital_status",
  "household_id",
  "join_date",
  "address",
  "notes",
  "pastoral_notes",
  "ministries",
  "children",
  "passport_photo_path",
  "passport_photo_url",
] as const;

function isExcelImportRaw(details: Record<string, unknown>): boolean {
  const keys = Object.keys(details);
  if (!keys.length) return true;
  return keys.every((key) => key === "first_name" || key === "middle_name" || key === "last_name");
}

/** True for anyone entered on a paper form, including rows saved before registration_source existed. */
export function isPaperFedDetails(details: unknown): boolean {
  const d = asMemberDetails(details);
  if (String(d.registration_source ?? "").trim().toLowerCase() === "paper") return true;
  if (String(d.paper_seed_id ?? "").trim()) return true;
  const photo = `${String(d.passport_photo_path ?? "")} ${String(d.passport_photo_url ?? "")}`;
  if (photo.includes("/paper/")) return true;
  if (PAPER_FORM_KEYS.some((key) => key in d)) return true;
  // Paper save always stores full_name on the JSON; Excel import stores first/middle/last only.
  if ("full_name" in d && !isExcelImportRaw(d)) return true;
  return false;
}

export function isPaperMemberRow(row: {
  status?: string | null;
  user_id?: string | null;
  member_details?: unknown;
  offering_number?: string | null;
}): boolean {
  if (String(row.status ?? "").trim() === "paper") return true;
  if (isPaperFedDetails(row.member_details)) return true;
  // Staff-entered church rows with no login (early paper sync, or pending paper without a tag).
  if (!String(row.user_id ?? "").trim()) {
    const status = String(row.status ?? "").trim();
    if (status === "pending_offering_number" || status === "paper" || !status) return true;
  }
  return false;
}

export function isPaperSeedRow(seed: {
  offering_number?: string | null;
  raw?: unknown;
}): boolean {
  if (isPaperFedDetails(seed.raw)) return true;
  // Phone-only paper registration leaves offering number empty; Excel rows always have a number.
  if (!String(seed.offering_number ?? "").trim()) return true;
  return false;
}
