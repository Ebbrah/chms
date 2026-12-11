/**
 * Approved parish messaging templates (Meta Cloud API).
 *
 * Default (Sadaka-style): {{1}} = recipient name (META_WHATSAPP_MESSAGING_TEMPLATE_VAR1=recipient_name).
 * Optional {{2}} etc. when META_WHATSAPP_MESSAGING_TEMPLATE_BODY_PARAM_COUNT=2+.
 * Set VAR1=message to fill {{1}} from the free-form message box instead.
 *
 * URL call-to-action buttons:
 * - Static URL in Meta → leave META_WHATSAPP_MESSAGING_TEMPLATE_BUTTON unset or "none".
 * - Dynamic suffix (https://example.com/{{1}}) → META_WHATSAPP_MESSAGING_TEMPLATE_BUTTON=url
 *   and optional META_WHATSAPP_MESSAGING_TEMPLATE_BUTTON_PATH as default suffix per send.
 */

export type MessagingTemplateUiHints = {
  configured: boolean;
  bodyParamCount: number;
  usesUrlButton: boolean;
  /** Template body includes {{1}} as member / recipient name (default). */
  usesRecipientName: boolean;
};

function messagingTemplateName(): string | undefined {
  return process.env.META_WHATSAPP_MESSAGING_TEMPLATE_NAME?.trim() || undefined;
}

export function messagingTemplateBodyParamCount(): number {
  const raw = process.env.META_WHATSAPP_MESSAGING_TEMPLATE_BODY_PARAM_COUNT?.trim();
  const n = raw ? Number.parseInt(raw, 10) : 1;
  if (!Number.isFinite(n) || n < 1 || n > 10) return 1;
  return n;
}

function messagingTemplateUsesUrlButton(): boolean {
  const mode = process.env.META_WHATSAPP_MESSAGING_TEMPLATE_BUTTON?.trim().toLowerCase();
  return mode === "url";
}

/** When false, {{1}} is the free-form message text from the app (legacy). */
export function messagingTemplateUsesRecipientName(): boolean {
  const source = process.env.META_WHATSAPP_MESSAGING_TEMPLATE_VAR1?.trim().toLowerCase();
  return source !== "message";
}

export function getMessagingTemplateUiHints(): MessagingTemplateUiHints {
  return {
    configured: Boolean(messagingTemplateName()),
    bodyParamCount: messagingTemplateBodyParamCount(),
    usesUrlButton: messagingTemplateUsesUrlButton(),
    usesRecipientName: messagingTemplateUsesRecipientName(),
  };
}

export function defaultMessagingButtonUrlSuffix(): string | undefined {
  const path = process.env.META_WHATSAPP_MESSAGING_TEMPLATE_BUTTON_PATH?.trim();
  return path || undefined;
}

export function buildMessagingTemplateComponents(params: {
  bodyVariables: string[];
  buttonUrlSuffix?: string | null;
}): Record<string, unknown>[] {
  const expected = messagingTemplateBodyParamCount();
  const vars = params.bodyVariables.slice(0, expected);
  while (vars.length < expected) {
    vars.push("");
  }

  const components: Record<string, unknown>[] = [
    {
      type: "body",
      parameters: vars.map((text) => ({ type: "text", text })),
    },
  ];

  if (messagingTemplateUsesUrlButton()) {
    const suffix =
      params.buttonUrlSuffix?.trim() ||
      defaultMessagingButtonUrlSuffix() ||
      "";
    const buttonIndex =
      process.env.META_WHATSAPP_MESSAGING_TEMPLATE_BUTTON_INDEX?.trim() || "0";
    components.push({
      type: "button",
      sub_type: "url",
      index: buttonIndex,
      parameters: [{ type: "text", text: suffix }],
    });
  }

  return components;
}

export function messagingTemplateLanguageCode(): string {
  return process.env.META_WHATSAPP_MESSAGING_TEMPLATE_LANG?.trim() || "en";
}

export { messagingTemplateName };
