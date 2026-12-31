import { getMyRoles } from "./session";
import { canUploadChairPledges, canViewChairPledgesNav, hasRole, isAdmin } from "./permissions";
import { userHeadsPlanningCommittee } from "./planning-committee";
import { isSingleParishDeployment } from "@/lib/deployment";

/** Viti pledges are a cloud multi-parish feature. Kijitonyama does not use them. */
export function chairPledgesEnabled() {
  return !isSingleParishDeployment();
}

/** Admin, treasurer, or Planning (economic) committee head. Hidden on the single-parish app. */
export async function userCanAccessChairPledges() {
  if (!chairPledgesEnabled()) {
    return { allowed: false, canUpload: false, roles: [] };
  }
  const roles = await getMyRoles();
  if (!canViewChairPledgesNav(roles)) {
    return { allowed: false, canUpload: false, roles };
  }
  if (isAdmin(roles) || hasRole(roles, "treasurer")) {
    return { allowed: true, canUpload: canUploadChairPledges(roles), roles };
  }
  if (hasRole(roles, "committee_head") && (await userHeadsPlanningCommittee())) {
    return { allowed: true, canUpload: false, roles };
  }
  return { allowed: false, canUpload: false, roles };
}
