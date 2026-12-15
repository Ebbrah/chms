/**
 * Deployment profile for the same codebase on cloud (multi-parish) vs on-prem (single parish).
 * On-prem installs set DEPLOYMENT_MODE=single-parish so users never see diocese/district pickers
 * or platform/regional admin routes.
 */
export type DeploymentMode = "platform" | "single-parish";

export function getDeploymentMode(): DeploymentMode {
  // NEXT_PUBLIC_ is inlined for client components (see next.config.ts).
  // DEPLOYMENT_MODE remains the server-only source when the public var is absent.
  const raw = (
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE ??
    process.env.DEPLOYMENT_MODE ??
    ""
  )
    .trim()
    .toLowerCase();
  if (raw === "single-parish" || raw === "single_parish") return "single-parish";
  return "platform";
}

export function isSingleParishDeployment(): boolean {
  return getDeploymentMode() === "single-parish";
}

/** Join slug for single-parish mode (e.g. `/join/klc`). */
export function getSingleParishJoinSlug(): string | null {
  const slug =
    process.env.CHMS_PARISH_SLUG?.trim() ||
    process.env.SINGLE_PARISH_JOIN_SLUG?.trim();
  if (!slug) return null;
  return slug.replace(/^\/+|\/+$/g, "");
}
