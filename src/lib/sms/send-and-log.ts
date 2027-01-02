import type { SupabaseClient } from "@supabase/supabase-js";
import { sendSms } from "@/lib/sms/client";

export async function sendAndLogSms(params: {
  supabase: SupabaseClient;
  orgId: string;
  to: string;
  body: string;
  createdBy?: string | null;
  sendNow?: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: inserted, error: insErr } = await params.supabase
    .from("sms_messages")
    .insert({
      org_id: params.orgId,
      to_phone: params.to,
      body: params.body,
      status: "queued",
      created_by: params.createdBy ?? null,
    })
    .select("id")
    .single();
  if (insErr || !inserted) {
    return { ok: false, error: insErr?.message ?? "Could not log SMS" };
  }
  if (params.sendNow === false) return { ok: true };
  return dispatchLoggedSms(params.supabase, inserted.id);
}

export async function dispatchLoggedSms(
  supabase: SupabaseClient,
  messageId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: row, error } = await supabase
    .from("sms_messages")
    .select("id, to_phone, body, status")
    .eq("id", messageId)
    .maybeSingle();
  if (error || !row) return { ok: false, error: error?.message ?? "SMS row missing" };
  if (row.status === "sent") return { ok: true };

  const result = await sendSms({ to: String(row.to_phone), body: String(row.body) });
  if (!result.ok) {
    await supabase
      .from("sms_messages")
      .update({ status: "failed", error: result.error })
      .eq("id", messageId);
    return { ok: false, error: result.error };
  }
  await supabase
    .from("sms_messages")
    .update({
      status: "sent",
      provider_id: result.providerId ?? null,
      error: null,
      sent_at: new Date().toISOString(),
    })
    .eq("id", messageId);
  return { ok: true };
}

const QUEUE_BATCH = 25;

export async function dispatchQueuedSms(
  supabase: SupabaseClient,
  orgId: string,
  limit = QUEUE_BATCH,
): Promise<{ sent: number; failed: number }> {
  const { data } = await supabase
    .from("sms_messages")
    .select("id")
    .eq("org_id", orgId)
    .eq("status", "queued")
    .order("created_at", { ascending: true })
    .limit(limit);
  let sent = 0;
  let failed = 0;
  for (const row of data ?? []) {
    const res = await dispatchLoggedSms(supabase, String(row.id));
    if (res.ok) sent += 1;
    else failed += 1;
  }
  return { sent, failed };
}
