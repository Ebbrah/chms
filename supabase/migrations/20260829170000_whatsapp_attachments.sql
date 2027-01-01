-- Optional outbound attachment metadata for WhatsApp messages.

ALTER TABLE public.whatsapp_messages
ADD COLUMN IF NOT EXISTS attachment_url text,
ADD COLUMN IF NOT EXISTS attachment_mime text,
ADD COLUMN IF NOT EXISTS attachment_name text;

INSERT INTO storage.buckets (id, name, public)
VALUES ('whatsapp-outbound-media', 'whatsapp-outbound-media', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS whatsapp_outbound_media_select ON storage.objects;
CREATE POLICY whatsapp_outbound_media_select ON storage.objects
FOR SELECT
USING (bucket_id = 'whatsapp-outbound-media');

DROP POLICY IF EXISTS whatsapp_outbound_media_insert ON storage.objects;
CREATE POLICY whatsapp_outbound_media_insert ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'whatsapp-outbound-media');

DROP POLICY IF EXISTS whatsapp_outbound_media_update ON storage.objects;
CREATE POLICY whatsapp_outbound_media_update ON storage.objects
FOR UPDATE
TO authenticated
USING (bucket_id = 'whatsapp-outbound-media')
WITH CHECK (bucket_id = 'whatsapp-outbound-media');

DROP POLICY IF EXISTS whatsapp_outbound_media_delete ON storage.objects;
CREATE POLICY whatsapp_outbound_media_delete ON storage.objects
FOR DELETE
TO authenticated
USING (bucket_id = 'whatsapp-outbound-media');
