import type { createClient } from "@/lib/supabase/server";

const MAX_BYTES = 16 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

export type OutboundAttachment = {
  url: string;
  mimeType: string;
  fileName: string;
};

export async function uploadWhatsappOutboundAttachment(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  userId: string,
  file: File,
): Promise<{ ok: true; attachment: OutboundAttachment } | { ok: false; error: string }> {
  if (!file.size) return { ok: false, error: "Attachment file is empty." };
  if (file.size > MAX_BYTES) return { ok: false, error: "Attachment must be 16 MB or smaller." };

  const mimeType = file.type || "application/octet-stream";
  if (!ALLOWED_MIME.has(mimeType)) {
    return {
      ok: false,
      error: "Supported attachments: JPEG, PNG, WebP, GIF, or PDF.",
    };
  }

  const safeName = file.name.replace(/[^\w.\-()+ ]+/g, "_").slice(0, 120) || "attachment";
  const path = `${orgId}/${userId}/${Date.now()}-${safeName}`;

  const bytes = new Uint8Array(await file.arrayBuffer());
  const upload = await supabase.storage
    .from("whatsapp-outbound-media")
    .upload(path, bytes, { contentType: mimeType, upsert: false });

  if (upload.error) return { ok: false, error: upload.error.message };

  const { data } = supabase.storage.from("whatsapp-outbound-media").getPublicUrl(path);
  if (!data.publicUrl) return { ok: false, error: "Could not resolve attachment URL." };

  return {
    ok: true,
    attachment: { url: data.publicUrl, mimeType, fileName: safeName },
  };
}
