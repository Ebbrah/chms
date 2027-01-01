import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getMyOrgId } from "@/lib/auth/session";
import { isSingleParishDeployment } from "@/lib/deployment";

/** On-prem KLCERP originally shipped as "Kanisa la KLC". */
const LEGACY_SINGLE_PARISH_NAME = "Kanisa la KLC";
const SINGLE_PARISH_DISPLAY_NAME = "Kijitonyama LC";

/** Canonical parish label for UI (welcome, login, nav). */
export function resolveParishDisplayName(
  name: string | null | undefined,
  fallback = "Ebenezer",
): string {
  const raw = String(name ?? "").trim();
  if (raw === LEGACY_SINGLE_PARISH_NAME) return SINGLE_PARISH_DISPLAY_NAME;
  if (!raw && isSingleParishDeployment()) return SINGLE_PARISH_DISPLAY_NAME;
  return raw || fallback;
}

export type ParishBranding = {
  displayName: string;
  logoUrl: string | null;
  slug: string | null;
};

function isMissingColumnError(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  const msg = String(error.message ?? "").toLowerCase();
  return (
    error.code === "42703" ||
    msg.includes("column") ||
    msg.includes("does not exist")
  );
}

/** Load display name and logo for the user's effective parish. */
export const getCurrentParishBranding = cache(async (): Promise<ParishBranding | null> => {
  try {
    const supabase = await createClient();
    const orgId = await getMyOrgId();
    if (!orgId) return null;

    const { data: org, error } = await supabase
      .from("organizations")
      .select("display_name, name, logo_url, slug")
      .eq("id", orgId)
      .maybeSingle();

    if (!error && org) {
      return {
        displayName: resolveParishDisplayName(org.display_name ?? org.name),
        logoUrl: org.logo_url ?? null,
        slug: org.slug ?? null,
      };
    }

    // MT-1 columns may not exist yet — use legacy name column only.
    if (isMissingColumnError(error)) {
      const { data: basic } = await supabase
        .from("organizations")
        .select("name")
        .eq("id", orgId)
        .maybeSingle();
      if (!basic) return null;
      return {
        displayName: resolveParishDisplayName(basic.name),
        logoUrl: null,
        slug: null,
      };
    }

    return null;
  } catch {
    return null;
  }
});
