"use server";

import { createHash, randomInt } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizePhoneE164 } from "@/lib/auth/phone";
import {
  orgAllowsWhatsappAuth,
  readOrgAuthMode,
  type OrgAuthMode,
} from "@/lib/platform/org-auth-mode";
import { sendWhatsappOtpMessage } from "@/lib/whatsapp/client";
import { establishSessionForUserId } from "@/lib/actions/whatsapp-auth-session";
import { resolveOfferingLinkTarget } from "@/lib/auth/offering-link-target";
import { syntheticEmailForPhone } from "@/lib/auth/synthetic-auth-email";
import { offeringNumberLookupVariants } from "@/lib/offering/offering-number-variants";
import { resolveParishDisplayName } from "@/lib/platform/parish-branding";

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const PURPOSE = "link_whatsapp" as const;

type LinkChallengeMetadata = {
  link_kind: "user" | "seed";
  offering_number: string;
  user_id?: string;
  full_name?: string;
};

function hashOtp(code: string, phone: string, orgId: string): string {
  return createHash("sha256").update(`${code}:${phone}:${orgId}:${PURPOSE}`).digest("hex");
}

async function loadParishBySlug(slug: string) {
  const supabase = await createClient();
  const { data: rows, error } = await supabase.rpc("get_parish_public_by_slug", {
    _slug: slug,
  });
  if (error || !rows?.length) return { error: "Invalid or inactive parish link." } as const;
  const row = rows[0] as {
    id: string;
    display_name: string | null;
    auth_mode: OrgAuthMode;
  };
  return {
    orgId: row.id,
    parishName: resolveParishDisplayName(row.display_name, slug),
    authMode: row.auth_mode ?? readOrgAuthMode(null),
  } as const;
}

export async function sendWhatsappLinkPhoneOtp(input: {
  parishSlug: string;
  offeringNumber: string;
  phone: string;
}) {
  const parish = await loadParishBySlug(input.parishSlug);
  if ("error" in parish) return parish;

  if (!orgAllowsWhatsappAuth(parish.authMode)) {
    return { error: "This parish does not use WhatsApp sign-in." };
  }

  const offeringNumber = input.offeringNumber.trim();
  if (!offeringNumber) return { error: "Enter your offering number (namba ya bahasha)." };

  const phoneE164 = normalizePhoneE164(input.phone);
  if (!phoneE164) return { error: "Enter a valid WhatsApp phone number." };

  const admin = createAdminClient();

  const target = await resolveOfferingLinkTarget(admin, parish.orgId, offeringNumber);
  if (!target) {
    return {
      error:
        "Hakuna msharika au rekodi ya bahasha iliyo na namba hii. Wasiliana na ofisi ya usharika.",
    };
  }

  const { data: phoneTaken } = await admin.rpc("find_profile_id_by_phone_in_org", {
    _org_id: parish.orgId,
    _phone_e164: phoneE164,
  });
  if (phoneTaken) {
    if (target.kind === "user" && phoneTaken === target.userId) {
      // Re-linking same user to same number is fine.
    } else {
      return { error: "Namba hii ya WhatsApp tayari imetumika na msharika mwingine." };
    }
  }

  const metadata: LinkChallengeMetadata =
    target.kind === "user"
      ? {
          link_kind: "user",
          offering_number: target.offeringNumber,
          user_id: target.userId,
        }
      : {
          link_kind: "seed",
          offering_number: target.offeringNumber,
          full_name: target.fullName,
        };

  const code = String(randomInt(100000, 999999));
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

  const { error: insertErr } = await admin.from("auth_phone_otp_challenges").insert({
    org_id: parish.orgId,
    parish_slug: input.parishSlug.toLowerCase().trim(),
    phone_e164: phoneE164,
    code_hash: hashOtp(code, phoneE164, parish.orgId),
    purpose: PURPOSE,
    metadata,
    expires_at: expiresAt,
  });
  if (insertErr) return { error: insertErr.message };

  const sent = await sendWhatsappOtpMessage({
    toE164: phoneE164,
    code,
    parishName: parish.parishName,
  });
  if (!sent.ok) return { error: sent.error };

  return {
    ok: true,
    phoneE164,
    linkKind: target.kind,
  } as const;
}

export async function verifyWhatsappLinkPhoneOtp(input: {
  parishSlug: string;
  offeringNumber: string;
  phone: string;
  code: string;
}) {
  const parish = await loadParishBySlug(input.parishSlug);
  if ("error" in parish) return parish;

  const offeringNumber = input.offeringNumber.trim();
  const phoneE164 = normalizePhoneE164(input.phone);
  if (!phoneE164) return { error: "Enter a valid WhatsApp phone number." };

  const code = input.code.trim();
  if (!/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code from WhatsApp." };

  const admin = createAdminClient();
  const { data: challenge, error: chErr } = await admin
    .from("auth_phone_otp_challenges")
    .select("id, code_hash, expires_at, attempts, metadata")
    .eq("org_id", parish.orgId)
    .eq("phone_e164", phoneE164)
    .eq("purpose", PURPOSE)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (chErr || !challenge) return { error: "No active code. Request a new one." };

  if (new Date(challenge.expires_at).getTime() < Date.now()) {
    return { error: "Code expired. Request a new one." };
  }

  if ((challenge.attempts ?? 0) >= MAX_ATTEMPTS) {
    return { error: "Too many attempts. Request a new code." };
  }

  const meta = (challenge.metadata ?? {}) as LinkChallengeMetadata;
  const storedOffering = meta.offering_number?.trim() ?? "";
  const inputVariants = new Set(offeringNumberLookupVariants(offeringNumber));
  if (!storedOffering || !inputVariants.has(storedOffering)) {
    return { error: "Offering number does not match this verification." };
  }

  const expected = hashOtp(code, phoneE164, parish.orgId);
  const valid = expected === challenge.code_hash;

  await admin
    .from("auth_phone_otp_challenges")
    .update({ attempts: (challenge.attempts ?? 0) + 1 })
    .eq("id", challenge.id);

  if (!valid) return { error: "Incorrect code." };

  let userId: string | null = null;

  if (meta.link_kind === "seed") {
    const fullName = meta.full_name?.trim();
    if (!fullName) return { error: "Could not resolve member name from parish records." };

    const { data: existingId } = await admin.rpc("find_profile_id_by_phone_in_org", {
      _org_id: parish.orgId,
      _phone_e164: phoneE164,
    });
    if (existingId) {
      return { error: "Akaunti tayari ipo kwa namba hii. Ingia badala ya kusajili tena." };
    }

    const email = syntheticEmailForPhone(phoneE164);
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      phone: phoneE164,
      phone_confirm: true,
      user_metadata: {
        full_name: fullName,
        phone: phoneE164,
        parish_slug: input.parishSlug.toLowerCase().trim(),
        offering_number: meta.offering_number,
        auth_channel: "whatsapp",
      },
    });
    if (createErr) return { error: createErr.message };
    userId = created.user?.id ?? null;
    if (!userId) return { error: "Could not create account." };
  } else {
    userId = meta.user_id ?? null;
    if (!userId) return { error: "Could not resolve member account." };

    const { error: linkErr } = await admin.rpc("link_member_whatsapp_phone", {
      _org_id: parish.orgId,
      _user_id: userId,
      _phone_e164: phoneE164,
    });
    if (linkErr) return { error: linkErr.message };
  }

  const session = await establishSessionForUserId(userId);
  if ("error" in session) return session;

  return { ok: true, linkKind: meta.link_kind };
}
