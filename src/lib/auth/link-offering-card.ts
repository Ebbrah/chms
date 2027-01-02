"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { asMemberDetails, readCampaignPledgeSubmission } from "@/lib/members/annual-pledges";
import { notifyCampaignPledgeReceived } from "@/lib/sms/pledge-received";
import { sendAndLogSms } from "@/lib/sms/send-and-log";
import { buildCampaignInviteSms } from "@/lib/sms/templates";
import { normalizePhoneE164 } from "@/lib/auth/phone";

type AdminClient = ReturnType<typeof createAdminClient>;

type MemberLinkRow = {
  id: string;
  user_id: string | null;
  offering_number: string | null;
};

/**
 * Auth signup must not receive offering_number in user metadata.
 * handle_new_user() links that number inside the auth insert, and a failure
 * there is reported as "Database error creating new user". Card linking runs
 * only after the auth user already exists.
 */
export async function linkOfferingCardToUser(input: {
  userId: string;
  orgId: string;
  offeringNumber: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
}): Promise<{ ok: true } | { error: string }> {
  const offno = input.offeringNumber.trim();
  if (!offno) return { ok: true };

  const admin = createAdminClient();
  const existing = await findMemberByOfferingNumber(admin, input.orgId, offno);

  if (existing?.user_id && existing.user_id !== input.userId) {
    return {
      error: "This offering number is already registered. Sign in instead.",
    };
  }

  if (existing?.id && !existing.user_id) {
    const claimed = await claimMember(admin, existing.id, input);
    if (claimed.error) return { error: claimed.error };
    await notifyNewMemberSms(admin, input);
    return { ok: true };
  }

  if (existing?.user_id === input.userId) return { ok: true };

  const seed = await findSeedByOfferingNumber(admin, input.orgId, offno);
  const seedRow = asRecord(seed);
  const raw = asRecord(seedRow?.raw);
  const { error } = await admin.from("members").insert({
    org_id: input.orgId,
    user_id: input.userId,
    email: input.email || null,
    phone: input.phone || textOrNull(seedRow, "phone"),
    offering_number: offno,
    status: "active",
    member_details: {
      ...raw,
      full_name: textOrNull(seedRow, "full_name") || input.fullName,
      gender: textOrNull(seedRow, "gender") ?? "",
      pledge_1: textOrNull(seedRow, "pledge_ahadi") ?? "",
      pledge_2: textOrNull(seedRow, "pledge_jengo") ?? "",
      pledge_3: textOrNull(seedRow, "pledge_dayosisi") ?? "",
      ...(seedRow?.id ? { paper_seed_id: String(seedRow.id) } : {}),
      registration_source: seedRow ? "paper" : "signup",
    },
  });

  if (!error) {
    await notifyNewMemberSms(admin, input);
    return { ok: true };
  }

  // A parallel insert or an existing card row can hit the offering-number unique index.
  if (error.code === "23505") {
    const again = await findMemberByOfferingNumber(admin, input.orgId, offno);
    if (again?.user_id && again.user_id !== input.userId) {
      return { error: "This offering number is already registered. Sign in instead." };
    }
    if (again?.id && !again.user_id) {
      const claimed = await claimMember(admin, again.id, input);
      if (claimed.error) return { error: claimed.error };
      await notifyNewMemberSms(admin, input);
      return { ok: true };
    }
    if (again?.user_id === input.userId) return { ok: true };
  }

  // The login already exists. Do not fail signup if the card row cannot be written.
  console.error("offering card link skipped", error.message);
  return { ok: true };
}

/** Email signup calls this after auth.signUp. Only a just-created user in that parish can be linked. */
export async function attachOfferingNumberToRecentUser(input: {
  userId: string;
  parishSlug: string;
  offeringNumber: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
}): Promise<{ ok: true } | { error: string }> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.getUserById(input.userId);
  if (error || !data.user) return { error: "Could not attach the offering number." };

  const createdAt = new Date(data.user.created_at).getTime();
  if (!Number.isFinite(createdAt) || Date.now() - createdAt > 20 * 60 * 1000) {
    return { error: "Could not attach the offering number." };
  }

  const slug = String(data.user.user_metadata?.parish_slug ?? "")
    .trim()
    .toLowerCase();
  if (!slug || slug !== input.parishSlug.trim().toLowerCase()) {
    return { error: "Could not attach the offering number." };
  }

  const { data: org, error: orgErr } = await admin
    .from("organizations")
    .select("id")
    .eq("slug", slug)
    .eq("status", "active")
    .maybeSingle();
  if (orgErr || !org?.id) return { error: "Could not attach the offering number." };

  return linkOfferingCardToUser({
    userId: input.userId,
    orgId: org.id,
    offeringNumber: input.offeringNumber,
    fullName: input.fullName,
    phone: input.phone,
    email: input.email,
  });
}

async function claimMember(
  admin: AdminClient,
  memberId: string,
  input: {
    userId: string;
    phone?: string | null;
    email?: string | null;
  },
): Promise<{ error?: string }> {
  const patch: { user_id: string; status: string; email?: string; phone?: string } = {
    user_id: input.userId,
    status: "active",
  };
  if (input.email) patch.email = input.email;
  if (input.phone) patch.phone = input.phone;

  const { error } = await admin
    .from("members")
    .update(patch)
    .eq("id", memberId)
    .is("user_id", null);
  if (error) return { error: error.message };
  return {};
}

async function findMemberByOfferingNumber(
  admin: AdminClient,
  orgId: string,
  offeringNumber: string,
): Promise<MemberLinkRow | null> {
  const needle = offeringNumber.trim().toLowerCase();
  const { data, error } = await admin
    .from("members")
    .select("id, user_id, offering_number")
    .eq("org_id", orgId)
    .ilike("offering_number", escapeIlikeExact(offeringNumber))
    .limit(8);
  if (error || !data?.length) return null;
  return (
    (data as MemberLinkRow[]).find(
      (row) => String(row.offering_number ?? "").trim().toLowerCase() === needle,
    ) ?? null
  );
}

async function findSeedByOfferingNumber(admin: AdminClient, orgId: string, offeringNumber: string) {
  const needle = offeringNumber.trim().toLowerCase();
  const { data, error } = await admin
    .from("member_seeds")
    .select("*")
    .eq("org_id", orgId)
    .ilike("offering_number", escapeIlikeExact(offeringNumber))
    .limit(8);
  if (error || !data?.length) return null;
  return (
    (data as Record<string, unknown>[]).find(
      (row) => String(row.offering_number ?? "").trim().toLowerCase() === needle,
    ) ?? null
  );
}

function escapeIlikeExact(value: string) {
  return value.trim().replace(/[%_\\]/g, "");
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

async function notifyNewMemberSms(
  admin: AdminClient,
  input: {
    userId: string;
    orgId: string;
    offeringNumber: string;
    fullName: string;
    phone?: string | null;
  },
) {
  try {
    const { data: member } = await admin
      .from("members")
      .select("phone, offering_number, member_details, user_id")
      .eq("org_id", input.orgId)
      .eq("user_id", input.userId)
      .maybeSingle();
    const details = asMemberDetails(member?.member_details);
    const submission = readCampaignPledgeSubmission(details);
    const phone =
      normalizePhoneE164(String(input.phone ?? "")) ??
      normalizePhoneE164(String(member?.phone ?? ""));
    if (!phone) return;
    if (submission) {
      await notifyCampaignPledgeReceived({
        supabase: admin,
        orgId: input.orgId,
        phone,
        userId: input.userId,
        name: input.fullName,
        details,
        offeringNumber: String(member?.offering_number ?? input.offeringNumber),
        amounts: submission.amounts,
        createdBy: input.userId,
      });
      return;
    }
    await sendAndLogSms({
      supabase: admin,
      orgId: input.orgId,
      to: phone,
      body: buildCampaignInviteSms(input.fullName),
      createdBy: input.userId,
      sendNow: true,
    });
  } catch (e) {
    console.warn("notifyNewMemberSms", e);
  }
}

function textOrNull(row: Record<string, unknown> | null, key: string): string | null {
  if (!row || row[key] == null) return null;
  const text = String(row[key]).trim();
  return text || null;
}
