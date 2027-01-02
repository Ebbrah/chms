"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canEnterPaperMembers, canFinance, isAdmin } from "@/lib/auth/permissions";
import { getMyRoles, getSessionUser } from "@/lib/auth/session";
import { normalizePhoneE164 } from "@/lib/auth/phone";
import { isSingleParishDeployment } from "@/lib/deployment";
import { getResolvedParishOrgId } from "@/lib/members/registration-state";
import {
  ensureParishProfile,
  loadParishProfileRow,
  resolveEffectiveParishOrgId,
} from "@/lib/members/ensure-parish-profile";
import { loadLinkedMemberRow } from "@/lib/members/load-linked-member";
import {
  hasSubmittedPledgeYear,
  normalizePledgeAmount,
  PLEDGE_CAMPAIGN_YEAR,
  withSubmittedCampaignPledge,
} from "@/lib/members/annual-pledges";
import { notifyCampaignPledgeReceived } from "@/lib/sms/pledge-received";

function readText(formData: FormData, key: string) {
  return String(formData.get(key) || "").trim();
}

function readNullable(formData: FormData, key: string) {
  const v = readText(formData, key);
  return v || null;
}

function buildMemberDetails(formData: FormData) {
  const children: Array<{ full_name: string; birth_date: string; relationship: string }> = [];
  for (let i = 0; i < 7; i += 1) {
    const fullName = readText(formData, `child_full_name_${i}`);
    const birthDate = readText(formData, `child_birth_date_${i}`);
    const relationship = readText(formData, `child_relationship_${i}`);
    if (fullName || birthDate || relationship) {
      children.push({
        full_name: fullName,
        birth_date: birthDate,
        relationship,
      });
    }
  }

  const ministries = formData
    .getAll("ministries")
    .map((v) => String(v).trim())
    .filter(Boolean);

  return {
    passport_photo_data_url: readText(formData, "passport_photo_data_url"),
    birth_place: readText(formData, "birth_place"),
    marital_status: readText(formData, "marital_status"),
    spouse_name: readText(formData, "spouse_name"),
    spouse_phone: readText(formData, "spouse_phone"),
    postal_address: readText(formData, "postal_address"),
    occupation: readText(formData, "occupation"),
    education_level: readText(formData, "education_level"),
    profession: readText(formData, "profession"),
    work_place: readText(formData, "work_place"),
    is_baptized: readText(formData, "is_baptized"),
    has_confirmation: readText(formData, "has_confirmation"),
    takes_holy_communion: readText(formData, "takes_holy_communion"),
    participates_in_jumuiya: readText(formData, "participates_in_jumuiya"),
    marriage_type: readText(formData, "marriage_type"),
    marriage_date: readText(formData, "marriage_date"),
    pledge_1: readText(formData, "pledge_1"),
    pledge_2: readText(formData, "pledge_2"),
    pledge_3: readText(formData, "pledge_3"),
    ministries,
    children,
  };
}

function parseDataUrlImage(
  dataUrl: string,
): { contentType: string; bytes: Uint8Array; extension: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;

  const contentType = match[1];
  const base64 = match[2];
  const bytes = Buffer.from(base64, "base64");

  let extension = "jpg";
  if (contentType.includes("png")) extension = "png";
  else if (contentType.includes("webp")) extension = "webp";
  else if (contentType.includes("gif")) extension = "gif";
  else if (contentType.includes("jpeg") || contentType.includes("jpg")) extension = "jpg";

  return { contentType, bytes, extension };
}

async function orgContext() {
  const supabase = await createClient();
  const user = await getSessionUser();
  if (!user) return { supabase, user: null, orgId: null as string | null };

  const orgId = await getResolvedParishOrgId();
  return { supabase, user, orgId };
}

function registrationAlreadySubmitted(member: {
  offering_number?: string | null;
  status?: string | null;
} | null): boolean {
  if (!member) return false;
  if (String(member.offering_number ?? "").trim()) return true;
  return member.status === "pending_offering_number";
}

async function linkUnassignedOfferingsByNumber(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  memberId: string,
  offeringNumber: string | null,
) {
  const normalizedOfferingNumber = String(offeringNumber ?? "").trim();
  if (!normalizedOfferingNumber) return;

  const { error } = await supabase
    .from("offerings")
    .update({ member_id: memberId })
    .eq("org_id", orgId)
    .is("member_id", null)
    .ilike("offering_number_snapshot", normalizedOfferingNumber);

  if (error) {
    throw new Error(`Could not auto-link prior offerings: ${error.message}`);
  }
}

export async function createMember(formData: FormData) {
  const roles = await getMyRoles();
  if (!canFinance(roles)) return { error: "Unauthorized" };

  const { supabase, orgId } = await orgContext();
  if (!orgId) return { error: "Unauthorized" };

  const email = readNullable(formData, "email");
  const phone = readNullable(formData, "phone");
  const address = readNullable(formData, "address");
  const notes = readNullable(formData, "notes");
  const pastoral_notes = readNullable(formData, "pastoral_notes");
  const status = readText(formData, "status") || "active";

  const { error } = await supabase.from("members").insert({
    org_id: orgId,
    email,
    phone,
    address,
    notes,
    pastoral_notes,
    status,
    member_details: {},
  });

  if (error) return { error: error.message };
  revalidatePath("/dashboard/members");
  return { ok: true };
}

/** When user picks a jumuiya on the member form, fill chair + assigned mzee from DB. */
export async function getHouseholdLeaderIdsForForm(householdId: string) {
  const roles = await getMyRoles();
  const isMember = roles.includes("member");
  if (!canFinance(roles) && !isMember && !canEnterPaperMembers(roles)) {
    const { supabase, user, orgId } = await orgContext();
    if (!user || !orgId) return { error: "Unauthorized" } as const;
    const { data: roleRows } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("org_id", orgId)
      .eq("role", "member")
      .limit(1);
    if (!roleRows?.length) return { error: "Unauthorized" } as const;
  }
  const hid = String(householdId ?? "").trim();
  if (!hid || hid === "__none__") {
    return { chairUserId: "", elderUserId: "" } as const;
  }

  const { supabase, orgId } = await orgContext();
  if (!orgId) return { error: "Unauthorized" } as const;

  const { data: h } = await supabase
    .from("households")
    .select("chairperson_user_id, org_id")
    .eq("id", hid)
    .maybeSingle();
  if (!h || String(h.org_id) !== orgId) return { error: "Jumuiya not found" } as const;

  const { data: e } = await supabase
    .from("jumuiya_elder_assignments")
    .select("user_id")
    .eq("household_id", hid)
    .eq("org_id", orgId)
    .limit(1)
    .maybeSingle();

  let chairUserId = String(h.chairperson_user_id ?? "").trim();
  if (!chairUserId) {
    const { data: ca } = await supabase
      .from("jumuiya_chair_assignments")
      .select("user_id")
      .eq("household_id", hid)
      .eq("org_id", orgId)
      .limit(1)
      .maybeSingle();
    chairUserId = String(ca?.user_id ?? "").trim();
  }

  return {
    chairUserId,
    elderUserId: String(e?.user_id ?? ""),
  } as const;
}

type MemberUpsertMode = "admin" | "self" | "onboarding";

export async function upsertMemberForUser(userId: string, formData: FormData) {
  try {
    return await upsertMemberForUserInner(userId, formData, "admin");
  } catch (e) {
    console.error("upsertMemberForUser", e);
    return { error: e instanceof Error ? e.message : "Unexpected server error" };
  }
}

/** Members with seed-linked offering numbers may fill profile gaps (not name/email/pledges). */
export async function updateMyMemberProfile(formData: FormData) {
  try {
    const { user, orgId } = await orgContext();
    if (!user) return { error: "Please sign in again and retry." };
    if (!orgId) return { error: "Your parish profile is not set up yet. Contact the parish office." };
    return await upsertMemberForUserInner(user.id, formData, "self");
  } catch (e) {
    console.error("updateMyMemberProfile", e);
    return { error: e instanceof Error ? e.message : "Unexpected server error" };
  }
}

/** Second-tier registration for users who signed up without an offering number. */
export async function completeMemberRegistration(formData: FormData) {
  try {
    const { supabase, user, orgId: resolvedOrgId } = await orgContext();
    if (!user) return { error: "Please sign in again and retry." };
    if (!resolvedOrgId) {
      return { error: "Your parish profile is not set up yet. Contact the parish office." };
    }

    const profile = await loadParishProfileRow(supabase, user.id);
    const orgId = resolveEffectiveParishOrgId(profile?.org_id, resolvedOrgId);
    if (!orgId) {
      return { error: "Your parish profile is not set up yet. Contact the parish office." };
    }

    const existing = await loadLinkedMemberRow(
      supabase,
      user.id,
      orgId,
      "id, offering_number, status",
    );
    if (registrationAlreadySubmitted(existing)) {
      return { error: "Registration profile already submitted." };
    }

    return await upsertMemberForUserInner(user.id, formData, "onboarding");
  } catch (e) {
    console.error("completeMemberRegistration", e);
    return { error: e instanceof Error ? e.message : "Unexpected server error" };
  }
}

export async function approvePendingMemberRegistration(memberId: string) {
  const roles = await getMyRoles();
  if (!canFinance(roles)) return { error: "Unauthorized" };
  const id = String(memberId ?? "").trim();
  if (!id) return { error: "Missing member id" };

  const { supabase } = await orgContext();
  const { data: offeringNumber, error } = await supabase.rpc("approve_pending_member_registration", {
    _member_id: id,
  });
  if (error) return { error: error.message };

  revalidatePath("/dashboard/members/pending-registrations");
  revalidatePath("/dashboard/members");
  revalidatePath("/dashboard/members/paper-members");
  revalidatePath("/dashboard/members/unregistered-seeds");
  revalidatePath("/dashboard");
  return { ok: true, offeringNumber: String(offeringNumber ?? "") };
}

async function upsertMemberForUserInner(
  userId: string,
  formData: FormData,
  mode: MemberUpsertMode,
) {
  if (mode === "admin") {
    const roles = await getMyRoles();
    if (!canFinance(roles)) return { error: "Unauthorized" };
  } else {
    const { user, orgId } = await orgContext();
    if (!user || user.id !== userId) {
      return { error: "Please sign in again and retry." };
    }
    if (!orgId) {
      return { error: "Your parish profile is not set up yet. Contact the parish office." };
    }
  }
  if (!userId) return { error: "Missing user id" };

  const context = await orgContext();
  const { supabase } = context;
  let orgId = context.orgId;
  if (!orgId) return { error: "Your parish profile is not set up yet. Contact the parish office." };

  const sessionUser = await getSessionUser();
  let profileUser = await loadParishProfileRow(supabase, userId);
  if (!profileUser?.id && sessionUser?.id === userId) {
    profileUser = await ensureParishProfile(supabase, sessionUser, orgId);
  }

  if (!profileUser?.id) {
    return { error: "User profile not found in your organization" };
  }

  orgId = resolveEffectiveParishOrgId(profileUser.org_id, orgId);
  if (!orgId) {
    return { error: "Your parish profile is not set up yet. Contact the parish office." };
  }

  if (!String(profileUser.org_id ?? "").trim()) {
    const { error: profileOrgError } = await supabase
      .from("profiles")
      .update({ org_id: orgId })
      .eq("id", userId);
    if (profileOrgError) {
      return { error: "Could not link your profile to the parish. Contact the parish office." };
    }
    profileUser = { ...profileUser, org_id: orgId };
  }

  const existing = await loadLinkedMemberRow(
    supabase,
    userId,
    orgId,
    "id, member_details, offering_number, household_id, join_date, email, phone, address, notes, pastoral_notes, status",
  );

  if (mode === "self") {
    if (!existing?.id) return { error: "Member record not found. Complete registration first." };
  }

  if (mode === "onboarding" && registrationAlreadySubmitted(existing)) {
    return { error: "Registration profile already submitted." };
  }

  const submittedDisplayName = readText(formData, "full_name");
  const profileDisplayName =
    String(profileUser.full_name ?? "").trim() ||
    String(profileUser.email ?? "").split("@")[0] ||
    "Member";
  const resolvedDisplayName =
    mode === "self" || mode === "onboarding"
      ? profileDisplayName
      : submittedDisplayName.trim() || profileDisplayName;

  const household_id = readNullable(formData, "household_id");
  const join_date = readNullable(formData, "join_date");
  const email =
    mode === "self" || mode === "onboarding"
      ? profileUser.email ?? null
      : readNullable(formData, "email") ?? profileUser.email ?? null;
  const phone = readNullable(formData, "phone");
  const address = readNullable(formData, "address");
  const notes = readNullable(formData, "notes");
  const pastoral_notes =
    mode === "self" ? String(existing?.pastoral_notes ?? "") || null : readNullable(formData, "pastoral_notes");
  const existingOfferingNumber = String(existing?.offering_number ?? "").trim();
  const status =
    mode === "onboarding"
      ? "pending_offering_number"
      : mode === "self"
        ? existingOfferingNumber
          ? String(existing?.status ?? "active")
          : "pending_offering_number"
        : readText(formData, "status") || "active";
  const gender = readText(formData, "gender");
  const birthDate = readText(formData, "birth_date");

  const details = buildMemberDetails(formData);
  const detailsWithoutPhotoData = { ...details };
  delete (detailsWithoutPhotoData as Record<string, unknown>).passport_photo_data_url;

  const churchElderUserId = readNullable(formData, "church_elder_user_id");
  const jumuiyaChairUserId = readNullable(formData, "jumuiya_chairperson_user_id");
  let church_elder_name = "";
  let jumuiya_chairperson = "";
  if (churchElderUserId) {
    const { data: ep } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", churchElderUserId)
      .maybeSingle();
    church_elder_name = String(ep?.full_name ?? "").trim();
  }
  if (jumuiyaChairUserId) {
    const { data: cp } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", jumuiyaChairUserId)
      .maybeSingle();
    jumuiya_chairperson = String(cp?.full_name ?? "").trim();
  }

  // Offering number is managed by seed loading / approval flows, not freeform profile edits.
  const offering_number =
    mode === "onboarding"
      ? null
      : existing?.offering_number != null
        ? String(existing.offering_number).trim() || null
        : null;

  let passportPhotoPath: string | undefined;
  let passportPhotoUrl: string | undefined;

  const oldDetails = (existing?.member_details ?? {}) as Record<string, unknown>;
  const oldPhotoPath =
    typeof oldDetails.passport_photo_path === "string" ? oldDetails.passport_photo_path : "";

  const photoDataUrl = details.passport_photo_data_url;
  if (photoDataUrl && photoDataUrl.startsWith("data:image/")) {
    const parsed = parseDataUrlImage(photoDataUrl);
    if (!parsed) return { error: "Invalid passport photo format" };

    const path = `${orgId}/${userId}/passport-${Date.now()}.${parsed.extension}`;
    const upload = await supabase.storage
      .from("member-passports")
      .upload(path, parsed.bytes, { contentType: parsed.contentType, upsert: true });

    if (upload.error) return { error: upload.error.message };

    const { data: publicData } = supabase.storage.from("member-passports").getPublicUrl(path);

    passportPhotoPath = path;
    passportPhotoUrl = publicData.publicUrl;

    if (oldPhotoPath && oldPhotoPath !== path) {
      await supabase.storage.from("member-passports").remove([oldPhotoPath]);
    }
  } else if (oldPhotoPath) {
    passportPhotoPath = oldPhotoPath;
    const { data: publicData } = supabase.storage
      .from("member-passports")
      .getPublicUrl(oldPhotoPath);
    passportPhotoUrl = publicData.publicUrl;
  }

  const nextMemberDetails = {
    ...oldDetails,
    ...detailsWithoutPhotoData,
    passport_photo_path: passportPhotoPath,
    passport_photo_url: passportPhotoUrl,
    full_name:
      mode === "self"
        ? String(oldDetails.full_name ?? profileUser.full_name ?? resolvedDisplayName)
        : resolvedDisplayName,
    gender,
    birth_date: birthDate,
    church_elder_name,
    church_elder_user_id: churchElderUserId ?? "",
    jumuiya_chairperson,
    jumuiya_chairperson_user_id: jumuiyaChairUserId ?? "",
    // New registrations pledge for 2027. Leave pledge_1/2/3 as the 2026 fields.
    pledge_1:
      mode === "onboarding"
        ? String(oldDetails.pledge_1 ?? "").trim()
        : String(oldDetails.pledge_1 ?? detailsWithoutPhotoData.pledge_1 ?? "").trim(),
    pledge_2:
      mode === "onboarding"
        ? String(oldDetails.pledge_2 ?? "").trim()
        : String(oldDetails.pledge_2 ?? detailsWithoutPhotoData.pledge_2 ?? "").trim(),
    pledge_3:
      mode === "onboarding"
        ? String(oldDetails.pledge_3 ?? "").trim()
        : String(oldDetails.pledge_3 ?? detailsWithoutPhotoData.pledge_3 ?? "").trim(),
  };

  if (mode === "onboarding") {
    const ahadi = normalizePledgeAmount(formData.get("pledge_1"));
    if (!ahadi.ok) return { error: ahadi.error };
    const jengo = normalizePledgeAmount(formData.get("pledge_2"));
    if (!jengo.ok) return { error: jengo.error };
    const dayosisi = normalizePledgeAmount(formData.get("pledge_3"));
    if (!dayosisi.ok) return { error: dayosisi.error };
    const total = Number(ahadi.value) + Number(jengo.value) + Number(dayosisi.value);
    if (total <= 0) {
      return { error: "Enter at least one 2027 pledge amount." };
    }
    const withCampaign = withSubmittedCampaignPledge(nextMemberDetails, {
      ahadi: ahadi.value,
      jengo: jengo.value,
      dayosisi: dayosisi.value,
    });
    Object.assign(nextMemberDetails, withCampaign);
  }

  const memberDetailsJson = JSON.parse(JSON.stringify(nextMemberDetails)) as Record<string, unknown>;

  const payload = {
    org_id: orgId,
    user_id: userId,
    household_id,
    offering_number,
    join_date,
    email,
    phone,
    address,
    notes,
    pastoral_notes,
    status,
    member_details: memberDetailsJson,
  };

  if (offering_number) {
    const { data: numberOwner } = await supabase
      .from("members")
      .select("id, user_id")
      .eq("org_id", orgId)
      .eq("offering_number", offering_number)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (numberOwner?.id && numberOwner.id !== existing?.id) {
      return { error: `Offering number "${offering_number}" is already assigned to another member.` };
    }
  }

  const writeResult = existing?.id
    ? await supabase.from("members").update(payload).eq("id", existing.id).select("id").single()
    : await supabase.from("members").insert(payload).select("id").single();
  const { data: savedMember, error } = writeResult;

  if (error) {
    if (error.code === "23505" && error.message.includes("idx_members_org_offering_number_uniq")) {
      return {
        error: `Offering number "${offering_number ?? ""}" is already assigned to another member.`,
      };
    }
    return { error: error.message };
  }

  if (mode === "admin") {
    const profileUpdate: { full_name: string; phone?: string | null } = {
      full_name: resolvedDisplayName,
    };
    if (phone) profileUpdate.phone = phone;
    const { error: profileNameErr } = await supabase
      .from("profiles")
      .update(profileUpdate)
      .eq("id", userId)
      .eq("org_id", orgId);
    if (profileNameErr) return { error: profileNameErr.message };
  } else if (phone) {
    const { error: profilePhoneErr } = await supabase
      .from("profiles")
      .update({ phone })
      .eq("id", userId);
    if (profilePhoneErr && mode !== "onboarding") {
      return { error: profilePhoneErr.message };
    }
  }

  if (offering_number) {
    try {
      await linkUnassignedOfferingsByNumber(
        supabase,
        orgId,
        String(savedMember?.id ?? existing?.id ?? ""),
        offering_number,
      );
    } catch (e) {
      if (mode !== "onboarding" && mode !== "self") {
        return { error: e instanceof Error ? e.message : "Could not auto-link prior offerings" };
      }
      console.warn("linkUnassignedOfferingsByNumber", e);
    }
  }

  revalidatePath("/dashboard/members");
  revalidatePath("/dashboard/members/cards");
  revalidatePath("/dashboard/members/pending-registrations");
  revalidatePath(`/dashboard/members/${userId}`);
  revalidatePath("/dashboard/my-profile");
  revalidatePath("/dashboard/my-profile/edit");
  revalidatePath("/dashboard/complete-registration");
  revalidatePath("/dashboard");

  if (mode === "onboarding") {
    const alreadyCampaign = hasSubmittedPledgeYear(oldDetails, PLEDGE_CAMPAIGN_YEAR);
    const ahadi = normalizePledgeAmount(formData.get("pledge_1"));
    const jengo = normalizePledgeAmount(formData.get("pledge_2"));
    const dayosisi = normalizePledgeAmount(formData.get("pledge_3"));
    if (!alreadyCampaign && ahadi.ok && jengo.ok && dayosisi.ok) {
      await notifyCampaignPledgeReceived({
        supabase,
        orgId,
        phone,
        userId,
        offeringNumber: offering_number,
        amounts: { ahadi: ahadi.value, jengo: jengo.value, dayosisi: dayosisi.value },
        createdBy: userId,
      });
    }
  }

  return { ok: true };
}

export async function revokeUserIfNoOfferingNumber(userId: string) {
  const roles = await getMyRoles();
  if (!canFinance(roles)) return { error: "Unauthorized" };
  const isAdminUser = isAdmin(roles);
  if (!userId) return { error: "Missing user id" };

  const { supabase, orgId } = await orgContext();
  if (!orgId) return { error: "Unauthorized" };

  const { data: member } = await supabase
    .from("members")
    .select("id, offering_number")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (member?.offering_number && String(member.offering_number).trim() && !isAdminUser) {
    return { error: "Only admins can revoke users with an assigned offering number" };
  }

  if (member?.id) {
    const { error: memberDeleteError } = await supabase.from("members").delete().eq("id", member.id);

    if (memberDeleteError) return { error: memberDeleteError.message };
  }

  const admin = createAdminClient();
  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) return { error: deleteError.message };

  revalidatePath("/dashboard/members");
  revalidatePath("/dashboard/settings/roles");
  return { ok: true };
}

export type PaperMemberSeedView = {
  seedId: string;
  fullName: string;
  email: string;
  offeringNumber: string;
  phone: string;
  householdId: string;
  joinDate: string;
  address: string;
  notes: string;
  pastoralNotes: string;
  memberDetails: Record<string, unknown>;
};

function phoneLookupVariants(raw: string): string[] {
  const variants = new Set<string>();
  const trimmed = raw.trim();
  if (trimmed) variants.add(trimmed);
  const e164 = normalizePhoneE164(trimmed);
  if (e164) {
    variants.add(e164);
    const digits = e164.replace(/\D/g, "");
    variants.add(digits);
    variants.add(`+${digits}`);
    if (digits.startsWith("255") && digits.length >= 12) {
      variants.add(`0${digits.slice(3)}`);
    }
  }
  return Array.from(variants);
}

function seedRowToView(row: {
  id: string;
  offering_number?: string | null;
  full_name?: string | null;
  phone?: string | null;
  gender?: string | null;
  raw?: unknown;
}): PaperMemberSeedView {
  const raw =
    row.raw && typeof row.raw === "object" && !Array.isArray(row.raw)
      ? { ...(row.raw as Record<string, unknown>) }
      : {};
  if (!raw.gender && row.gender) raw.gender = row.gender;
  if (!raw.full_name && row.full_name) raw.full_name = row.full_name;
  return {
    seedId: row.id,
    fullName: String(raw.full_name ?? row.full_name ?? "").trim(),
    email: String(raw.email ?? "").trim(),
    offeringNumber: String(row.offering_number ?? raw.offering_number ?? "").trim(),
    phone: String(row.phone ?? raw.phone ?? "").trim(),
    householdId: String(raw.household_id ?? "").trim(),
    joinDate: String(raw.join_date ?? "").trim(),
    address: String(raw.address ?? "").trim(),
    notes: String(raw.notes ?? "").trim(),
    pastoralNotes: String(raw.pastoral_notes ?? "").trim(),
    memberDetails: raw,
  };
}

async function assertPaperEntryAccess() {
  if (!isSingleParishDeployment()) {
    return { error: "Paper registration is only available on the single-parish app." };
  }
  const roles = await getMyRoles();
  if (!canEnterPaperMembers(roles)) return { error: "Unauthorized" };
  const { supabase, orgId } = await orgContext();
  if (!orgId) return { error: "Unauthorized" };
  return { supabase, orgId };
}

/** Find an uploaded or paper-entered seed by offering number or phone. */
export async function lookupPaperMemberSeed(
  formData: FormData,
): Promise<{ error: string } | { ok: true; seed: PaperMemberSeedView | null }> {
  const access = await assertPaperEntryAccess();
  if ("error" in access) return { error: access.error ?? "Unauthorized" };

  const offeringNumber = readText(formData, "offering_number");
  const phone = readText(formData, "phone");
  if (!offeringNumber && !phone) {
    return { error: "Enter an offering number or phone number to look up a member." };
  }

  const { supabase, orgId } = access;

  if (offeringNumber) {
    const { data, error } = await supabase
      .from("member_seeds")
      .select("id, offering_number, full_name, phone, gender, raw")
      .eq("org_id", orgId)
      .eq("offering_number", offeringNumber)
      .maybeSingle();
    if (error) return { error: error.message };
    if (data) return { ok: true as const, seed: seedRowToView(data) };
  }

  if (phone) {
    const variants = phoneLookupVariants(phone);
    if (variants.length) {
      const { data, error } = await supabase
        .from("member_seeds")
        .select("id, offering_number, full_name, phone, gender, raw, updated_at")
        .eq("org_id", orgId)
        .in("phone", variants)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return { error: error.message };
      if (data) return { ok: true as const, seed: seedRowToView(data) };
    }
  }

  return { ok: true as const, seed: null };
}

/** Load one uploaded row so paper registration can correct a previous entry. */
export async function getPaperMemberSeedById(
  seedId: string,
): Promise<{ error: string } | { ok: true; seed: PaperMemberSeedView | null }> {
  const access = await assertPaperEntryAccess();
  if ("error" in access) return { error: access.error ?? "Unauthorized" };

  const id = seedId.trim();
  if (!id) return { ok: true, seed: null };

  const { data, error } = await access.supabase
    .from("member_seeds")
    .select("id, offering_number, full_name, phone, gender, raw")
    .eq("org_id", access.orgId)
    .eq("id", id)
    .maybeSingle();
  if (error) return { error: error.message };
  return { ok: true, seed: data ? seedRowToView(data) : null };
}

/**
 * Paper registration has no login, so the church member row is stored with
 * user_id null until WhatsApp signup claims it. A signed-in member who already
 * owns the offering number is left unchanged.
 */
async function syncPaperMemberRecord(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  seedId: string,
  fields: {
    offeringNumber: string | null;
    phone: string | null;
    email: string | null;
    householdId: string | null;
    joinDate: string | null;
    address: string | null;
    notes: string | null;
    pastoralNotes: string | null;
    memberDetails: Record<string, unknown>;
  },
): Promise<{ error: string } | { ok: true }> {
  if (!seedId) return { error: "Could not save this member into the church list." };

  const { data: bySeed, error: seedLookupError } = await supabase
    .from("members")
    .select("id, user_id")
    .eq("org_id", orgId)
    .eq("member_details->>paper_seed_id", seedId)
    .limit(1)
    .maybeSingle();
  if (seedLookupError) return { error: seedLookupError.message };
  if (bySeed?.user_id) return { ok: true };

  let targetId = bySeed?.id ?? null;
  if (!targetId && fields.offeringNumber) {
    const { data: byNumber, error } = await supabase
      .from("members")
      .select("id, user_id")
      .eq("org_id", orgId)
      .eq("offering_number", fields.offeringNumber)
      .limit(1)
      .maybeSingle();
    if (error) return { error: error.message };
    if (byNumber?.user_id) return { ok: true };
    targetId = byNumber?.id ?? null;
  }

  const row = {
    org_id: orgId,
    household_id: fields.householdId || null,
    offering_number: fields.offeringNumber,
    join_date: fields.joinDate || null,
    email: fields.email,
    phone: fields.phone,
    address: fields.address,
    notes: fields.notes,
    pastoral_notes: fields.pastoralNotes,
    status: "paper",
    member_details: fields.memberDetails,
  };

  const write = targetId
    ? await supabase
        .from("members")
        .update(row)
        .eq("id", targetId)
        .eq("org_id", orgId)
        .is("user_id", null)
        .select("id")
        .maybeSingle()
    : await supabase
        .from("members")
        .insert({ ...row, user_id: null })
        .select("id")
        .single();

  if (write.error) {
    if (write.error.code === "23505") {
      return {
        error: `Offering number "${fields.offeringNumber ?? ""}" is already assigned to another member.`,
      };
    }
    return { error: write.error.message };
  }
  if (!write.data?.id) {
    return { error: "Could not save this member into the church list." };
  }
  return { ok: true };
}

/**
 * Save a full paper registration form onto member_seeds (no login / OTP).
 * WhatsApp signup later copies this row onto the member profile.
 */
export async function savePaperMemberRegistration(formData: FormData) {
  try {
    const access = await assertPaperEntryAccess();
    if ("error" in access) return access;
    const { supabase, orgId } = access;

    const seedId = readText(formData, "seed_id");
    const fullName = readText(formData, "full_name");
    if (!fullName) return { error: "Member full name is required." };

    const offeringNumber = readText(formData, "offering_number") || null;
    const rawPhone = readText(formData, "phone");
    const phone = rawPhone ? normalizePhoneE164(rawPhone) ?? rawPhone : null;
    if (!offeringNumber && !phone) {
      return { error: "Enter an offering number or a phone number so the profile can be matched at WhatsApp signup." };
    }

    const household_id = readNullable(formData, "household_id");
    const join_date = readNullable(formData, "join_date");
    const email = readNullable(formData, "email");
    const address = readNullable(formData, "address");
    const notes = readNullable(formData, "notes");
    const pastoral_notes = readNullable(formData, "pastoral_notes");
    const gender = readText(formData, "gender") || null;
    const birthDate = readText(formData, "birth_date");

    let existing: {
      id: string;
      offering_number: string | null;
      pledge_ahadi: number | null;
      pledge_jengo: number | null;
      pledge_dayosisi: number | null;
      raw: unknown;
    } | null = null;

    if (seedId) {
      const { data, error } = await supabase
        .from("member_seeds")
        .select("id, offering_number, pledge_ahadi, pledge_jengo, pledge_dayosisi, raw")
        .eq("org_id", orgId)
        .eq("id", seedId)
        .maybeSingle();
      if (error) return { error: error.message };
      existing = data;
    } else if (offeringNumber) {
      const { data, error } = await supabase
        .from("member_seeds")
        .select("id, offering_number, pledge_ahadi, pledge_jengo, pledge_dayosisi, raw")
        .eq("org_id", orgId)
        .eq("offering_number", offeringNumber)
        .maybeSingle();
      if (error) return { error: error.message };
      existing = data;
    }

    if (offeringNumber) {
      const { data: taken } = await supabase
        .from("member_seeds")
        .select("id")
        .eq("org_id", orgId)
        .eq("offering_number", offeringNumber)
        .maybeSingle();
      if (taken?.id && taken.id !== existing?.id) {
        return { error: `Offering number "${offeringNumber}" is already on another uploaded member.` };
      }
    }

    const details = buildMemberDetails(formData);
    const detailsWithoutPhotoData = { ...details } as Record<string, unknown>;
    delete detailsWithoutPhotoData.passport_photo_data_url;
    // 2027 campaign amounts live in pledges_by_year; keep 2026 envelope amounts on the seed columns.
    delete detailsWithoutPhotoData.pledge_1;
    delete detailsWithoutPhotoData.pledge_2;
    delete detailsWithoutPhotoData.pledge_3;

    const churchElderUserId = readNullable(formData, "church_elder_user_id");
    const jumuiyaChairUserId = readNullable(formData, "jumuiya_chairperson_user_id");
    let church_elder_name = "";
    let jumuiya_chairperson = "";
    if (churchElderUserId) {
      const { data: ep } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", churchElderUserId)
        .maybeSingle();
      church_elder_name = String(ep?.full_name ?? "").trim();
    }
    if (jumuiyaChairUserId) {
      const { data: cp } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", jumuiyaChairUserId)
        .maybeSingle();
      jumuiya_chairperson = String(cp?.full_name ?? "").trim();
    }

    const oldRaw =
      existing?.raw && typeof existing.raw === "object" && !Array.isArray(existing.raw)
        ? (existing.raw as Record<string, unknown>)
        : {};

    let passportPhotoPath: string | undefined;
    let passportPhotoUrl: string | undefined;
    const oldPhotoPath =
      typeof oldRaw.passport_photo_path === "string" ? oldRaw.passport_photo_path : "";
    const photoDataUrl = details.passport_photo_data_url;
    const storageKey = existing?.id ?? `new-${Date.now()}`;

    if (photoDataUrl && photoDataUrl.startsWith("data:image/")) {
      const parsed = parseDataUrlImage(photoDataUrl);
      if (!parsed) return { error: "Invalid passport photo format" };
      const path = `${orgId}/paper/${storageKey}/passport-${Date.now()}.${parsed.extension}`;
      const upload = await supabase.storage
        .from("member-passports")
        .upload(path, parsed.bytes, { contentType: parsed.contentType, upsert: true });
      if (upload.error) return { error: upload.error.message };
      const { data: publicData } = supabase.storage.from("member-passports").getPublicUrl(path);
      passportPhotoPath = path;
      passportPhotoUrl = publicData.publicUrl;
      if (oldPhotoPath && oldPhotoPath !== path) {
        await supabase.storage.from("member-passports").remove([oldPhotoPath]);
      }
    } else if (oldPhotoPath) {
      passportPhotoPath = oldPhotoPath;
      const { data: publicData } = supabase.storage
        .from("member-passports")
        .getPublicUrl(oldPhotoPath);
      passportPhotoUrl = publicData.publicUrl;
    }

    let nextRaw: Record<string, unknown> = {
      ...oldRaw,
      ...detailsWithoutPhotoData,
      passport_photo_path: passportPhotoPath,
      passport_photo_url: passportPhotoUrl,
      full_name: fullName,
      gender: gender ?? "",
      birth_date: birthDate,
      church_elder_name,
      church_elder_user_id: churchElderUserId ?? "",
      jumuiya_chairperson,
      jumuiya_chairperson_user_id: jumuiyaChairUserId ?? "",
      household_id: household_id ?? "",
      join_date: join_date ?? "",
      email: email ?? "",
      address: address ?? "",
      notes: notes ?? "",
      pastoral_notes: pastoral_notes ?? "",
      phone: phone ?? "",
      offering_number: offeringNumber ?? "",
      pledge_1: String(oldRaw.pledge_1 ?? existing?.pledge_ahadi ?? "").trim(),
      pledge_2: String(oldRaw.pledge_2 ?? existing?.pledge_jengo ?? "").trim(),
      pledge_3: String(oldRaw.pledge_3 ?? existing?.pledge_dayosisi ?? "").trim(),
    };

    const ahadi = normalizePledgeAmount(formData.get("pledge_1"));
    if (!ahadi.ok) return { error: ahadi.error };
    const jengo = normalizePledgeAmount(formData.get("pledge_2"));
    if (!jengo.ok) return { error: jengo.error };
    const dayosisi = normalizePledgeAmount(formData.get("pledge_3"));
    if (!dayosisi.ok) return { error: dayosisi.error };
    const campaignTotal = Number(ahadi.value) + Number(jengo.value) + Number(dayosisi.value);
    // The uploaded list reads pledge_ahadi/jengo/dayosisi. Keep prior envelope
    // amounts when this form left pledges blank, and record entered 2027 amounts
    // both in pledges_by_year and in those columns.
    let pledgeAhadi = existing?.pledge_ahadi ?? null;
    let pledgeJengo = existing?.pledge_jengo ?? null;
    let pledgeDayosisi = existing?.pledge_dayosisi ?? null;
    if (campaignTotal > 0) {
      nextRaw = withSubmittedCampaignPledge(nextRaw, {
        ahadi: ahadi.value,
        jengo: jengo.value,
        dayosisi: dayosisi.value,
      });
      pledgeAhadi = Number(ahadi.value);
      pledgeJengo = Number(jengo.value);
      pledgeDayosisi = Number(dayosisi.value);
    }

    nextRaw.registration_source = "paper";

    const payload = {
      org_id: orgId,
      offering_number: offeringNumber,
      full_name: fullName,
      gender,
      phone,
      pledge_ahadi: pledgeAhadi,
      pledge_jengo: pledgeJengo,
      pledge_dayosisi: pledgeDayosisi,
      raw: JSON.parse(JSON.stringify(nextRaw)) as Record<string, unknown>,
    };

    const write = existing?.id
      ? await supabase.from("member_seeds").update(payload).eq("id", existing.id).select("id").single()
      : await supabase.from("member_seeds").insert(payload).select("id").single();

    if (write.error) {
      if (write.error.code === "23505") {
        return { error: `Offering number "${offeringNumber ?? ""}" is already on another uploaded member.` };
      }
      return { error: write.error.message };
    }

    const savedSeedId = String(write.data?.id ?? existing?.id ?? "");
    const memberDetails = {
      ...(JSON.parse(JSON.stringify(nextRaw)) as Record<string, unknown>),
      registration_source: "paper",
      paper_seed_id: savedSeedId,
      full_name: fullName,
    };
    const synced = await syncPaperMemberRecord(supabase, orgId, savedSeedId, {
      offeringNumber,
      phone,
      email,
      householdId: household_id,
      joinDate: join_date,
      address,
      notes,
      pastoralNotes: pastoral_notes,
      memberDetails,
    });
    if ("error" in synced) return synced;

    if (campaignTotal > 0 && !hasSubmittedPledgeYear(oldRaw, PLEDGE_CAMPAIGN_YEAR)) {
      const sessionUser = await getSessionUser();
      await notifyCampaignPledgeReceived({
        supabase,
        orgId,
        phone,
        offeringNumber,
        amounts: { ahadi: ahadi.value, jengo: jengo.value, dayosisi: dayosisi.value },
        createdBy: sessionUser?.id ?? null,
      });
    }

    revalidatePath("/dashboard/members/paper-entry");
    revalidatePath("/dashboard/members/paper-members");
    revalidatePath("/dashboard/members/pending-registrations");
    revalidatePath("/dashboard/members/unregistered-seeds");
    if (savedSeedId) revalidatePath(`/dashboard/members/unregistered-seeds/${savedSeedId}`);
    revalidatePath("/dashboard/members/pledges-2027");
    revalidatePath("/dashboard/members/cards");
    revalidatePath("/dashboard/members");
    return { ok: true as const, seedId: savedSeedId };
  } catch (e) {
    console.error("savePaperMemberRegistration", e);
    return { error: e instanceof Error ? e.message : "Unexpected server error" };
  }
}
