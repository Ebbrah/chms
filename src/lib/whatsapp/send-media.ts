import type { WhatsappResult } from "@/lib/whatsapp/client";
import { postWhatsappMessagingPayload, toMetaWhatsappRecipient } from "@/lib/whatsapp/client";

/** Sends image or document via public HTTPS link (Meta Cloud API requirement). */
export async function sendWhatsappMediaMessage(params: {
  toE164: string;
  mediaUrl: string;
  mimeType: string;
  filename?: string;
  caption?: string;
}): Promise<WhatsappResult> {
  const to = toMetaWhatsappRecipient(params.toE164);
  if (!to) return { ok: false, error: "Invalid phone number" };

  const isImage = params.mimeType.startsWith("image/");
  if (isImage) {
    return postWhatsappMessagingPayload({
      to,
      type: "image",
      image: {
        link: params.mediaUrl,
        ...(params.caption ? { caption: params.caption } : {}),
      },
    });
  }

  return postWhatsappMessagingPayload({
    to,
    type: "document",
    document: {
      link: params.mediaUrl,
      ...(params.filename ? { filename: params.filename } : {}),
      ...(params.caption ? { caption: params.caption } : {}),
    },
  });
}
