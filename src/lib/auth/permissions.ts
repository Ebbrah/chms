import type { AppRole } from "./roles";

export function hasRole(roles: AppRole[], r: AppRole) {
  return roles.includes(r);
}

export function isAdmin(roles: AppRole[]) {
  return hasRole(roles, "admin");
}

export function canFinance(roles: AppRole[]) {
  return hasRole(roles, "admin") || hasRole(roles, "treasurer");
}

export function canManageCommitteeBudget(roles: AppRole[]) {
  return canFinance(roles) || hasRole(roles, "committee_head");
}

export function canPastoral(roles: AppRole[]) {
  return (
    hasRole(roles, "admin") ||
    hasRole(roles, "treasurer") ||
    hasRole(roles, "pastor") ||
    hasRole(roles, "assistant_pastor")
  );
}

export function canManageMembers(roles: AppRole[]) {
  return canFinance(roles);
}

export function canManageTravelCertificates(roles: AppRole[]) {
  return (
    hasRole(roles, "admin") ||
    hasRole(roles, "treasurer") ||
    hasRole(roles, "pastor") ||
    hasRole(roles, "assistant_pastor") ||
    hasRole(roles, "evangelist")
  );
}

export function canIssueTravelCertificates(roles: AppRole[]) {
  return hasRole(roles, "pastor") || hasRole(roles, "evangelist");
}

/** Church elder, or Sub Admin (single-parish) who inherits those offering rights. */
export function hasChurchElderRights(roles: AppRole[]) {
  return hasRole(roles, "church_elder") || hasRole(roles, "sub_admin");
}

/**
 * Sunday offering clerks: elders and Sub Admins who do not also hold a
 * weekday offering role. The offerings screen is limited to Sundays for them.
 */
export function isSundayOfferingClerk(roles: AppRole[]) {
  return (
    hasChurchElderRights(roles) &&
    !hasRole(roles, "admin") &&
    !hasRole(roles, "treasurer") &&
    !hasRole(roles, "committee_head")
  );
}

/** Enter a full member profile from a paper form, without creating a login. */
export function canEnterPaperMembers(roles: AppRole[]) {
  return hasRole(roles, "sub_admin") || canFinance(roles);
}

export function canManageOfferings(roles: AppRole[]) {
  return (
    hasRole(roles, "admin") ||
    hasRole(roles, "treasurer") ||
    hasRole(roles, "committee_head") ||
    hasChurchElderRights(roles)
  );
}

export function canManageRoles(roles: AppRole[]) {
  return isAdmin(roles);
}

export function canViewJumuiyaReports(roles: AppRole[]) {
  return canPastoral(roles) || hasRole(roles, "jumuiya_chairman");
}

/** UI hint: finance always; committee_head may access if they head Planning (checked server-side). */
export function canViewOfferingReportsNav(roles: AppRole[]) {
  return canFinance(roles) || hasRole(roles, "committee_head");
}

/**
 * 2027 pledge list: admin and treasurer always; committee heads see the link,
 * and the page allows only the Planning committee head.
 */
export function canViewCampaignPledgesNav(roles: AppRole[]) {
  return canFinance(roles) || hasRole(roles, "committee_head");
}

/** Excel upload for chair (viti) pledges — parish admin only, multi-parish app. */
export function canUploadChairPledges(roles: AppRole[]) {
  return isAdmin(roles);
}

/**
 * Chair pledge payments / preview on the multi-parish app: admin, treasurer, and
 * Planning committee head (the Planning assignment is checked on the server).
 * The single-parish app never shows this nav item.
 */
export function canViewChairPledgesNav(roles: AppRole[]) {
  return canFinance(roles) || hasRole(roles, "committee_head");
}

export function canApproveOfferingBatch(roles: AppRole[]) {
  return hasRole(roles, "treasurer") || isAdmin(roles);
}

export function canAuthorizeOfferingBatch(roles: AppRole[]) {
  return hasRole(roles, "committee_head") || isAdmin(roles);
}

export function canRecordWeeklyOfferings(roles: AppRole[]) {
  return (
    hasRole(roles, "admin") ||
    hasRole(roles, "committee_head") ||
    hasChurchElderRights(roles)
  );
}

/** Mid-week / collective offerings and treasurer-recorded batches (batch slot 2). */
export function canRecordMidWeekOfferings(roles: AppRole[]) {
  return (
    hasRole(roles, "admin") ||
    hasRole(roles, "treasurer") ||
    hasRole(roles, "committee_head")
  );
}

export function canEditPendingOfferings(roles: AppRole[]) {
  return canRecordWeeklyOfferings(roles);
}
