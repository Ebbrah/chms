/**
 * WhatsApp Cloud API (Meta) — text messages and OTP delivery.
 *
 * Required env:
 * - META_WHATSAPP_ACCESS_TOKEN — permanent or system user token with whatsapp_business_messaging
 * - META_WHATSAPP_PHONE_NUMBER_ID — Phone Number ID for parish chat / broadcasts (Meta → API Setup)
 *
 * Optional:
 * - META_WHATSAPP_OTP_PHONE_NUMBER_ID — separate number for login OTP only (recommended when chat
 *   and OTP share a WABA). When unset, OTP uses META_WHATSAPP_PHONE_NUMBER_ID.
 * - META_WHATSAPP_API_VERSION (default v21.0)
 * - META_WHATSAPP_OTP_TEMPLATE_NAME + META_WHATSAPP_OTP_TEMPLATE_LANG (default en; use exact
 *   locale from Meta, e.g. en_US)
 *   When set, OTP uses an approved authentication template instead of free-form text.
 *   Copy-code auth templates require the OTP in body + button parameters (handled automatically).
 * - META_WHATSAPP_OTP_TEMPLATE_BUTTON — copy_code (default) or none if the template has no button.
 *
 * Parish messaging template (same phone as META_WHATSAPP_PHONE_NUMBER_ID):
 * - META_WHATSAPP_MESSAGING_TEMPLATE_NAME + META_WHATSAPP_MESSAGING_TEMPLATE_LANG (default en)
 * - META_WHATSAPP_MESSAGING_TEMPLATE_VAR1 — recipient_name (default): {{1}} = member name;
 *   message: {{1}} = free-form text from the app.
 * - META_WHATSAPP_MESSAGING_TEMPLATE_BODY_PARAM_COUNT — 1 (default); use 2+ for extra placeholders.
 * - META_WHATSAPP_MESSAGING_TEMPLATE_BUTTON — none (default) | url (dynamic URL suffix on button 0)
 * - META_WHATSAPP_MESSAGING_TEMPLATE_BUTTON_PATH — default URL suffix when button=url
 * - META_WHATSAPP_MESSAGING_TEMPLATE_BUTTON_INDEX — button index (default 0)
 * - META_WHATSAPP_MESSAGING_SEND_MODE — auto (default) | template | session
 */
import type { SmsResult } from "@/lib/sms/client";
import {
  buildMessagingTemplateComponents,
  messagingTemplateBodyParamCount,
  messagingTemplateLanguageCode,
  messagingTemplateName,
} from "@/lib/whatsapp/messaging-template";

export type WhatsappResult = SmsResult;

type WhatsappSendChannel = "messaging" | "otp";

type MetaConfig = {
  token: string;
  phoneNumberId: string;
  apiVersion: string;
};

function getCredentials(): { token: string; apiVersion: string } | { error: string } {
  const token = process.env.META_WHATSAPP_ACCESS_TOKEN?.trim();
  const apiVersion = process.env.META_WHATSAPP_API_VERSION?.trim() || "v21.0";

  if (!token) {
    return { error: "WhatsApp not configured (META_WHATSAPP_ACCESS_TOKEN)" };
  }
  return { token, apiVersion };
}

function phoneNumberIdForChannel(channel: WhatsappSendChannel): string | undefined {
  const messagingId = process.env.META_WHATSAPP_PHONE_NUMBER_ID?.trim();
  const otpId = process.env.META_WHATSAPP_OTP_PHONE_NUMBER_ID?.trim();
  if (channel === "otp") return otpId || messagingId;
  return messagingId;
}

function getMetaWhatsappConfig(channel: WhatsappSendChannel): MetaConfig | { error: string } {
  const creds = getCredentials();
  if ("error" in creds) return creds;

  const phoneNumberId = phoneNumberIdForChannel(channel);
  if (!phoneNumberId) {
    return {
      error:
        channel === "otp"
          ? "WhatsApp OTP not configured (META_WHATSAPP_OTP_PHONE_NUMBER_ID or META_WHATSAPP_PHONE_NUMBER_ID)"
          : "WhatsApp not configured (META_WHATSAPP_PHONE_NUMBER_ID)",
    };
  }
  return { token: creds.token, phoneNumberId, apiVersion: creds.apiVersion };
}

/** Meta expects the recipient without a leading +. */
export function toMetaWhatsappRecipient(e164: string): string {
  return e164.replace(/\D/g, "");
}

type MetaSendResponse = {
  messages?: { id: string }[];
  error?: {
    message?: string;
    error_user_msg?: string;
    error_data?: { details?: string };
  };
};

/** Components for Meta AUTHENTICATION templates (copy-code button). */
function authOtpTemplateComponents(code: string): Record<string, unknown>[] {
  const buttonMode =
    process.env.META_WHATSAPP_OTP_TEMPLATE_BUTTON?.trim().toLowerCase() || "copy_code";

  const components: Record<string, unknown>[] = [
    {
      type: "body",
      parameters: [{ type: "text", text: code }],
    },
  ];

  // Meta stores copy-code OTP buttons as URL buttons; the code must be sent twice. See:
  // https://developers.facebook.com/docs/whatsapp/business-management-api/authentication-templates/copy-code-button-authentication-templates
  if (buttonMode !== "none") {
    components.push({
      type: "button",
      sub_type: "url",
      index: "0",
      parameters: [{ type: "text", text: code }],
    });
  }

  return components;
}

export type WhatsappMessagingDelivery = "auto" | "template" | "session";

function defaultMessagingDelivery(): WhatsappMessagingDelivery {
  const raw = process.env.META_WHATSAPP_MESSAGING_SEND_MODE?.trim().toLowerCase();
  if (raw === "template" || raw === "session" || raw === "auto") return raw;
  return messagingTemplateName() ? "auto" : "session";
}

/** Meta rejects business-initiated free-form text outside the customer service window. */
export function isWhatsappSessionWindowError(error: string): boolean {
  const lower = error.toLowerCase();
  return (
    lower.includes("131047") ||
    lower.includes("24 hour") ||
    lower.includes("24-hour") ||
    lower.includes("re-engagement") ||
    lower.includes("reengagement") ||
    lower.includes("outside the allowed window") ||
    lower.includes("session has expired") ||
    lower.includes("message failed to send because more than 24 hours")
  );
}

export type WhatsappMessagingTemplateVars = {
  bodyVariables: string[];
  buttonUrlSuffix?: string | null;
};

function templateVarsFromLegacyBody(body: string): WhatsappMessagingTemplateVars {
  const count = messagingTemplateBodyParamCount();
  if (count <= 1) {
    return { bodyVariables: [body] };
  }
  // Multi-var template without explicit vars: put full text in {{1}}, leave rest empty.
  const vars = [body];
  while (vars.length < count) vars.push("");
  return { bodyVariables: vars };
}

async function sendWhatsappMessagingTemplate(params: {
  to: string;
  body: string;
  templateVars?: WhatsappMessagingTemplateVars;
}): Promise<WhatsappResult> {
  const templateName = messagingTemplateName();
  if (!templateName) {
    return {
      ok: false,
      error:
        "WhatsApp messaging template not configured (META_WHATSAPP_MESSAGING_TEMPLATE_NAME)",
    };
  }

  const vars = params.templateVars ?? templateVarsFromLegacyBody(params.body);

  return postWhatsappMessage("messaging", {
    to: params.to,
    type: "template",
    template: {
      name: templateName,
      language: { code: messagingTemplateLanguageCode() },
      components: buildMessagingTemplateComponents({
        bodyVariables: vars.bodyVariables,
        buttonUrlSuffix: vars.buttonUrlSuffix,
      }),
    },
  });
}

async function postWhatsappMessage(
  channel: WhatsappSendChannel,
  body: Record<string, unknown>,
): Promise<WhatsappResult> {
  const cfg = getMetaWhatsappConfig(channel);
  if ("error" in cfg) return { ok: false, error: cfg.error };

  const url = `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      ...body,
    }),
  });

  const json = (await res.json()) as MetaSendResponse;
  if (!res.ok) {
    const base =
      json.error?.error_user_msg ?? json.error?.message ?? res.statusText ?? "WhatsApp send failed";
    const details = json.error?.error_data?.details?.trim();
    const msg = details && !base.includes(details) ? `${base} (${details})` : base;
    return { ok: false, error: msg };
  }

  return { ok: true, providerId: json.messages?.[0]?.id };
}

/** Parish chat, broadcasts, and media — always the main (messaging) number. */
export async function postWhatsappMessagingPayload(
  body: Record<string, unknown>,
): Promise<WhatsappResult> {
  return postWhatsappMessage("messaging", body);
}

async function sendWhatsappSessionText(params: {
  to: string;
  body: string;
}): Promise<WhatsappResult> {
  return postWhatsappMessage("messaging", {
    to: params.to,
    type: "text",
    text: { preview_url: false, body: params.body },
  });
}

/**
 * Parish chat text — session messages and/or approved messaging template on the main number.
 */
export async function sendWhatsappTextMessage(params: {
  toE164: string;
  body: string;
  delivery?: WhatsappMessagingDelivery;
  templateVars?: WhatsappMessagingTemplateVars;
}): Promise<WhatsappResult> {
  const to = toMetaWhatsappRecipient(params.toE164);
  if (!to) return { ok: false, error: "Invalid phone number" };

  const mode = params.delivery ?? defaultMessagingDelivery();
  const hasTemplate = Boolean(messagingTemplateName());

  if (mode === "template") {
    if (!hasTemplate) {
      return sendWhatsappSessionText({ to, body: params.body });
    }
    return sendWhatsappMessagingTemplate({
      to,
      body: params.body,
      templateVars: params.templateVars,
    });
  }

  if (mode === "session" || !hasTemplate) {
    return sendWhatsappSessionText({ to, body: params.body });
  }

  // auto: session first, template when Meta requires re-engagement
  const sessionResult = await sendWhatsappSessionText({ to, body: params.body });
  if (sessionResult.ok) return sessionResult;
  if (!sessionResult.error || !isWhatsappSessionWindowError(sessionResult.error)) {
    return sessionResult;
  }

  const templateResult = await sendWhatsappMessagingTemplate({
    to,
    body: params.body,
    templateVars: params.templateVars,
  });
  if (templateResult.ok) return templateResult;

  return {
    ok: false,
    error: `${sessionResult.error}; template retry: ${templateResult.error}`,
  };
}

export async function sendWhatsappOtpMessage(params: {
  toE164: string;
  code: string;
  parishName?: string;
}): Promise<WhatsappResult> {
  const templateName = process.env.META_WHATSAPP_OTP_TEMPLATE_NAME?.trim();
  const templateLang = process.env.META_WHATSAPP_OTP_TEMPLATE_LANG?.trim() || "en";
  const to = toMetaWhatsappRecipient(params.toE164);
  if (!to) return { ok: false, error: "Invalid phone number" };

  if (templateName) {
    return postWhatsappMessage("otp", {
      to,
      type: "template",
      template: {
        name: templateName,
        language: { code: templateLang },
        components: authOtpTemplateComponents(params.code),
      },
    });
  }

  const body = params.parishName
    ? `${params.parishName}: your sign-in code is ${params.code}. It expires in 10 minutes.`
    : `Your ChMS sign-in code is ${params.code}. It expires in 10 minutes.`;

  return postWhatsappMessage("otp", {
    to,
    type: "text",
    text: { preview_url: false, body },
  });
}

export function isWhatsappConfigured(): boolean {
  return !("error" in getMetaWhatsappConfig("messaging"));
}

export function isWhatsappOtpConfigured(): boolean {
  return !("error" in getMetaWhatsappConfig("otp"));
}

export function isWhatsappMessagingTemplateConfigured(): boolean {
  return Boolean(messagingTemplateName());
}
