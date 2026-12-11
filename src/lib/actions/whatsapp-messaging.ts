"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { normalizePhoneE164 } from "@/lib/auth/phone";
import {
  sendWhatsappTextMessage,
  isWhatsappConfigured,
  isWhatsappMessagingTemplateConfigured,
  isWhatsappSessionWindowError,
  type WhatsappMessagingTemplateVars,
} from "@/lib/whatsapp/client";
import {
  getMessagingTemplateUiHints,
  messagingTemplateBodyParamCount,
  messagingTemplateUsesRecipientName,
} from "@/lib/whatsapp/messaging-template";
import { uploadWhatsappOutboundAttachment } from "@/lib/whatsapp/outbound-attachment";
import { sendWhatsappMediaMessage } from "@/lib/whatsapp/send-media";
import type { OutboundAttachment } from "@/lib/whatsapp/outbound-attachment";

const REVALIDATE_PATH = "/dashboard/settings/whatsapp";

const WHATSAPP_NAME_FALLBACK = "Mpendwa";

type ParishWhatsappRecipient = {
  phoneE164: string;
  displayName: string;
};

function memberDetailsFullName(memberDetails: unknown): string {
  if (!memberDetails || typeof memberDetails !== "object") return "";
  const name = (memberDetails as Record<string, unknown>).full_name;
  return typeof name === "string" ? name.trim() : "";
}

function buildTemplateVars(params: {
  displayName: string;
  deadline: string;
  freeformBody: string;
}): WhatsappMessagingTemplateVars | undefined {
  if (!isWhatsappMessagingTemplateConfigured()) return undefined;

  const count = messagingTemplateBodyParamCount();

  if (messagingTemplateUsesRecipientName()) {
    const name = params.displayName.trim() || WHATSAPP_NAME_FALLBACK;
    const vars = [name];
    if (count >= 2) vars.push(params.deadline.trim());
    while (vars.length < count) vars.push("");
    return { bodyVariables: vars.slice(0, count) };
  }

  const text = params.freeformBody.trim();
  if (!text) return undefined;
  const vars = [text];
  while (vars.length < count) vars.push("");
  return { bodyVariables: vars.slice(0, count) };
}

function templateLogBody(params: {
  displayName: string;
  deadline: string;
  freeformBody: string;
}): string {
  if (params.freeformBody.trim()) return params.freeformBody;

  if (messagingTemplateUsesRecipientName() && isWhatsappMessagingTemplateConfigured()) {
    const name = params.displayName.trim() || WHATSAPP_NAME_FALLBACK;
    const count = messagingTemplateBodyParamCount();
    if (count >= 2 && params.deadline.trim()) {
      return `[Template] ${name} — ${params.deadline.trim()}`;
    }
    return `[Template] ${name}`;
  }

  return "";
}

async function requireOrgSender() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not signed in" } as const;

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id")
    .eq("id", user.id)
    .single();
  if (!profile?.org_id) return { error: "No organization" } as const;

  if (!isWhatsappConfigured()) {
    return {
      error:
        "WhatsApp is not configured on the server (META_WHATSAPP_ACCESS_TOKEN, META_WHATSAPP_PHONE_NUMBER_ID).",
    } as const;
  }

  return { supabase, userId: user.id, orgId: profile.org_id } as const;
}

async function collectParishWhatsappRecipients(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
): Promise<ParishWhatsappRecipient[]> {
  const byPhone = new Map<string, string>();

  const [{ data: members }, { data: profiles }] = await Promise.all([
    supabase
      .from("members")
      .select("phone, member_details, user_id")
      .eq("org_id", orgId)
      .eq("status", "active"),
    supabase.from("profiles").select("phone, full_name, id").eq("org_id", orgId),
  ]);

  const profileNameByUserId = new Map<string, string>();
  for (const profile of profiles ?? []) {
    const uid = String(profile.id ?? "");
    const name = String(profile.full_name ?? "").trim();
    if (uid && name) profileNameByUserId.set(uid, name);
  }

  for (const member of members ?? []) {
    const phoneE164 = normalizePhoneE164(String(member.phone ?? ""));
    if (!phoneE164) continue;

    let displayName = memberDetailsFullName(member.member_details);
    if (!displayName && member.user_id) {
      displayName = profileNameByUserId.get(String(member.user_id)) ?? "";
    }
    if (!displayName) displayName = WHATSAPP_NAME_FALLBACK;
    byPhone.set(phoneE164, displayName);
  }

  for (const profile of profiles ?? []) {
    const phoneE164 = normalizePhoneE164(String(profile.phone ?? ""));
    if (!phoneE164) continue;

    const profileName = String(profile.full_name ?? "").trim() || WHATSAPP_NAME_FALLBACK;
    const existing = byPhone.get(phoneE164);
    if (!existing) {
      byPhone.set(phoneE164, profileName);
    } else if (existing === WHATSAPP_NAME_FALLBACK && profileName !== WHATSAPP_NAME_FALLBACK) {
      byPhone.set(phoneE164, profileName);
    }
  }

  return [...byPhone.entries()].map(([phoneE164, displayName]) => ({
    phoneE164,
    displayName,
  }));
}

async function logAndSendWhatsapp(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  orgId: string;
  userId: string;
  toE164: string;
  body: string;
  displayName: string;
  templateDeadline: string;
  broadcastId?: string | null;
  attachment?: OutboundAttachment | null;
}) {
  const logBody =
    templateLogBody({
      displayName: params.displayName,
      deadline: params.templateDeadline,
      freeformBody: params.body,
    }) ||
    (params.attachment ? `[Attachment: ${params.attachment.fileName}]` : "");

  const templateVars = buildTemplateVars({
    displayName: params.displayName,
    deadline: params.templateDeadline,
    freeformBody: params.body,
  });

  const { data: inserted, error: insErr } = await params.supabase
    .from("whatsapp_messages")
    .insert({
      org_id: params.orgId,
      to_phone: params.toE164,
      body: logBody,
      status: "queued",
      created_by: params.userId,
      broadcast_id: params.broadcastId ?? null,
      attachment_url: params.attachment?.url ?? null,
      attachment_mime: params.attachment?.mimeType ?? null,
      attachment_name: params.attachment?.fileName ?? null,
    })
    .select("id")
    .single();

  if (insErr || !inserted) {
    return { ok: false as const, error: insErr?.message ?? "Log failed" };
  }

  const useTemplateDelivery =
    isWhatsappMessagingTemplateConfigured() &&
    (params.broadcastId != null ||
      (messagingTemplateUsesRecipientName() && Boolean(templateVars)));

  const textDelivery = useTemplateDelivery ? ("template" as const) : undefined;

  let result = params.attachment
    ? await sendWhatsappMediaMessage({
        toE164: params.toE164,
        mediaUrl: params.attachment.url,
        mimeType: params.attachment.mimeType,
        filename: params.attachment.fileName,
        caption: params.body || undefined,
      })
    : await sendWhatsappTextMessage({
        toE164: params.toE164,
        body: params.body,
        delivery: textDelivery,
        templateVars,
      });

  const templateHasContent =
    templateVars?.bodyVariables.some((v) => v.trim()) ?? params.body.trim().length > 0;

  if (
    !result.ok &&
    params.attachment &&
    result.error &&
    isWhatsappSessionWindowError(result.error) &&
    isWhatsappMessagingTemplateConfigured() &&
    templateHasContent
  ) {
    result = await sendWhatsappTextMessage({
      toE164: params.toE164,
      body: params.body,
      delivery: textDelivery ?? "template",
      templateVars,
    });
  }

  if (!result.ok) {
    await params.supabase
      .from("whatsapp_messages")
      .update({ status: "failed", error: result.error })
      .eq("id", inserted.id);
    return { ok: false as const, error: result.error };
  }

  await params.supabase
    .from("whatsapp_messages")
    .update({
      status: "sent",
      provider_id: result.providerId ?? null,
      sent_at: new Date().toISOString(),
    })
    .eq("id", inserted.id);

  return { ok: true as const };
}

async function readOptionalAttachment(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  userId: string,
  formData: FormData,
): Promise<{ attachment: OutboundAttachment | null } | { error: string }> {
  const file = formData.get("attachment");
  if (!file || !(file instanceof File) || file.size === 0) {
    return { attachment: null };
  }
  const uploaded = await uploadWhatsappOutboundAttachment(supabase, orgId, userId, file);
  if (!uploaded.ok) return { error: uploaded.error };
  return { attachment: uploaded.attachment };
}

export async function sendParishWhatsapp(formData: FormData) {
  const ctx = await requireOrgSender();
  if ("error" in ctx) return ctx;

  const toRaw = String(formData.get("to") || "").trim();
  const body = String(formData.get("body") || "").trim();
  const templateDeadline = String(formData.get("template_deadline") || "").trim();
  const templateRecipientName = String(formData.get("template_recipient_name") || "").trim();
  const templateHints = getMessagingTemplateUiHints();
  const nameTemplate =
    templateHints.configured && templateHints.usesRecipientName;
  const extraTemplateVars =
    nameTemplate && templateHints.bodyParamCount > 1;

  const attachmentResult = await readOptionalAttachment(
    ctx.supabase,
    ctx.orgId,
    ctx.userId,
    formData,
  );
  if ("error" in attachmentResult) return { error: attachmentResult.error };

  if (!toRaw) return { error: "Phone number required" };
  if (nameTemplate && !body && !attachmentResult.attachment) {
    // {{1}} from name; empty message box is OK
  } else if (extraTemplateVars && !templateDeadline && !body && !attachmentResult.attachment) {
    return { error: "Extra template field (e.g. {{2}}) or a free-form message is required." };
  } else if (!nameTemplate && !body && !attachmentResult.attachment) {
    return { error: "Message or attachment required" };
  }

  const toE164 = normalizePhoneE164(toRaw);
  if (!toE164) return { error: "Enter a valid phone number." };

  const result = await logAndSendWhatsapp({
    supabase: ctx.supabase,
    orgId: ctx.orgId,
    userId: ctx.userId,
    toE164,
    body,
    displayName: templateRecipientName,
    templateDeadline,
    attachment: attachmentResult.attachment,
  });

  if (!result.ok) return { error: result.error };

  revalidatePath(REVALIDATE_PATH);
  return { ok: true };
}

export async function broadcastParishWhatsapp(formData: FormData) {
  const ctx = await requireOrgSender();
  if ("error" in ctx) return ctx;

  const body = String(formData.get("body") || "").trim();
  const templateDeadline = String(formData.get("template_deadline") || "").trim();
  const templateHints = getMessagingTemplateUiHints();
  const nameTemplate =
    templateHints.configured && templateHints.usesRecipientName;
  const extraTemplateVars =
    nameTemplate && templateHints.bodyParamCount > 1;

  const attachmentResult = await readOptionalAttachment(
    ctx.supabase,
    ctx.orgId,
    ctx.userId,
    formData,
  );
  if ("error" in attachmentResult) return { error: attachmentResult.error };

  if (nameTemplate && !body && !attachmentResult.attachment) {
    // broadcast with name-only template
  } else if (extraTemplateVars && !templateDeadline && !body && !attachmentResult.attachment) {
    return {
      error: "Fill the extra template field (e.g. {{2}}) or a free-form message.",
    };
  } else if (!nameTemplate && !body && !attachmentResult.attachment) {
    return { error: "Message or attachment required" };
  }
  if (body.length > 4096) return { error: "Message is too long for WhatsApp." };

  const recipients = await collectParishWhatsappRecipients(ctx.supabase, ctx.orgId);
  if (recipients.length === 0) {
    return { error: "No member phone numbers found. Add phones on member or profile records." };
  }

  const broadcastId = randomUUID();
  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const recipient of recipients) {
    const result = await logAndSendWhatsapp({
      supabase: ctx.supabase,
      orgId: ctx.orgId,
      userId: ctx.userId,
      toE164: recipient.phoneE164,
      body,
      displayName: recipient.displayName,
      templateDeadline,
      broadcastId,
      attachment: attachmentResult.attachment,
    });
    if (result.ok) sent += 1;
    else {
      failed += 1;
      if (errors.length < 5 && result.error) {
        errors.push(`${recipient.phoneE164}: ${result.error}`);
      }
    }
  }

  revalidatePath(REVALIDATE_PATH);
  return {
    ok: true,
    total: recipients.length,
    sent,
    failed,
    errors,
    broadcastId,
  };
}
