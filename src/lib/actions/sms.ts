"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyOrgId, getMyRoles, getSessionUser } from "@/lib/auth/session";
import { canFinance, canManageRoles } from "@/lib/auth/permissions";
import { normalizePhoneE164 } from "@/lib/auth/phone";
import { sendAndLogSms, dispatchQueuedSms } from "@/lib/sms/send-and-log";
import { queueParishPledgeBroadcast, type BroadcastKind } from "@/lib/sms/broadcast";

export async function updateSmsOptIn(optIn: boolean) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not signed in" };
  const { error } = await supabase
    .from("profiles")
    .update({ sms_opt_in: optIn })
    .eq("id", user.id);
  if (error) return { error: error.message };
  revalidatePath("/dashboard/settings/sms");
  return { ok: true };
}

export async function sendChurchSms(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not signed in" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", user.id)
    .single();
  if (!profile?.org_id) return { error: "No organization" };

  const toRaw = String(formData.get("to") || "").trim();
  const body = String(formData.get("body") || "").trim();
  if (!toRaw || !body) return { error: "Phone and message required" };
  const to = normalizePhoneE164(toRaw) ?? toRaw;

  const result = await sendAndLogSms({
    supabase,
    orgId: profile.org_id,
    to,
    body,
    createdBy: user.id,
    sendNow: true,
  });
  if (!result.ok) return { error: result.error };

  revalidatePath("/dashboard/settings/sms");
  return { ok: true };
}

export async function sendQueuedChurchSms() {
  const roles = await getMyRoles();
  if (!canFinance(roles) && !canManageRoles(roles)) return { error: "Unauthorized" };
  const orgId = await getMyOrgId();
  if (!orgId) return { error: "No organization" };
  const supabase = await createClient();
  const result = await dispatchQueuedSms(supabase, orgId);
  revalidatePath("/dashboard/settings/sms");
  return { ok: true as const, ...result };
}

export async function broadcastParishPledgeSms(kind: BroadcastKind) {
  const roles = await getMyRoles();
  if (!canFinance(roles) && !canManageRoles(roles)) return { error: "Unauthorized" };
  const orgId = await getMyOrgId();
  if (!orgId) return { error: "No organization" };
  const supabase = await createClient();
  const user = await getSessionUser();
  try {
    const result = await queueParishPledgeBroadcast({
      supabase,
      orgId,
      createdBy: user?.id ?? null,
      kind,
    });
    revalidatePath("/dashboard/settings/sms");
    return { ok: true as const, ...result };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not queue SMS." };
  }
}
