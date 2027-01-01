import { createClient } from "@/lib/supabase/server";
import { isWhatsappConfigured } from "@/lib/whatsapp/client";
import { getMessagingTemplateUiHints } from "@/lib/whatsapp/messaging-template";
import { WhatsappPageHeader } from "@/components/whatsapp/whatsapp-page-header";
import { WhatsappSection } from "./whatsapp-section";
import {
  WhatsappMessageLog,
  type WhatsappLogRow,
} from "./whatsapp-message-log";

export default async function WhatsappSettingsPage() {
  const supabase = await createClient();
  const { data: log } = await supabase
    .from("whatsapp_messages")
    .select(
      "id, to_phone, body, status, sent_at, created_at, broadcast_id, attachment_url, attachment_name",
    )
    .order("created_at", { ascending: false })
    .limit(500);

  const rows: WhatsappLogRow[] = (log ?? []).map((m) => ({
    id: String(m.id),
    to_phone: String(m.to_phone),
    body: String(m.body),
    status: String(m.status),
    sent_at: m.sent_at ? String(m.sent_at) : null,
    created_at: String(m.created_at),
    broadcast_id: m.broadcast_id ? String(m.broadcast_id) : null,
    attachment_url: m.attachment_url ? String(m.attachment_url) : null,
    attachment_name: m.attachment_name ? String(m.attachment_name) : null,
  }));

  return (
    <div className="space-y-6">
      <WhatsappPageHeader />
      <WhatsappSection
        configured={isWhatsappConfigured()}
        templateHints={getMessagingTemplateUiHints()}
      />
      <WhatsappMessageLog rows={rows} />
    </div>
  );
}
