"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { broadcastParishWhatsapp, sendParishWhatsapp } from "@/lib/actions/whatsapp-messaging";
import { SubmitButton } from "@/components/ui/action-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { whatsappButtonClassName } from "@/components/whatsapp/whatsapp-brand";
import { WhatsappIcon } from "@/components/whatsapp/whatsapp-icon";
import type { MessagingTemplateUiHints } from "@/lib/whatsapp/messaging-template";

export function WhatsappSection({
  configured,
  templateHints,
}: {
  configured: boolean;
  templateHints: MessagingTemplateUiHints;
}) {
  const nameTemplate =
    templateHints.configured && templateHints.usesRecipientName;
  const extraTemplateVars =
    nameTemplate && templateHints.bodyParamCount > 1;
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [singleSubmitting, setSingleSubmitting] = useState(false);
  const [broadcastSubmitting, setBroadcastSubmitting] = useState(false);

  async function onSendSingle(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (singleSubmitting) return;
    setMsg(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    setSingleSubmitting(true);
    try {
      const res = await sendParishWhatsapp(fd);
      if ("error" in res && res.error) setMsg(res.error);
      else {
        setMsg("Message sent.");
        form.reset();
        router.refresh();
      }
    } finally {
      setSingleSubmitting(false);
    }
  }

  async function onBroadcast(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (broadcastSubmitting) return;
    setMsg(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBroadcastSubmitting(true);
    try {
      const res = await broadcastParishWhatsapp(fd);
      if ("error" in res && res.error) setMsg(res.error);
      else if ("ok" in res && res.ok) {
        const detail =
          res.failed > 0 && res.errors?.length
            ? ` Errors: ${res.errors.join("; ")}`
            : "";
        setMsg(
          `Broadcast finished: ${res.sent} sent, ${res.failed} failed (${res.total} recipients).${detail}`,
        );
        form.reset();
        router.refresh();
      }
    } finally {
      setBroadcastSubmitting(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {!configured ? (
        <Card className="border-amber-500/40 lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <WhatsappIcon size={20} className="text-[#128C7E]" title="" />
              Meta WhatsApp not configured
            </CardTitle>
            <CardDescription>
              Set <code className="rounded bg-muted px-1">META_WHATSAPP_ACCESS_TOKEN</code> and{" "}
              <code className="rounded bg-muted px-1">META_WHATSAPP_PHONE_NUMBER_ID</code> (chat /
              broadcasts). For a dedicated OTP line, add{" "}
              <code className="rounded bg-muted px-1">META_WHATSAPP_OTP_PHONE_NUMBER_ID</code> and an
              approved auth template via{" "}
              <code className="rounded bg-muted px-1">META_WHATSAPP_OTP_TEMPLATE_NAME</code>.
              For parish broadcasts outside the 24h chat window, add a messaging template on the
              same line as{" "}
              <code className="rounded bg-muted px-1">META_WHATSAPP_PHONE_NUMBER_ID</code> via{" "}
              <code className="rounded bg-muted px-1">META_WHATSAPP_MESSAGING_TEMPLATE_NAME</code>.
              Sadaka-style templates use{" "}
              <code className="rounded bg-muted px-1">{`{{1}}`}</code> as the member name (default).
              Optional{" "}
              <code className="rounded bg-muted px-1">META_WHATSAPP_MESSAGING_SEND_MODE</code>:{" "}
              <code className="rounded bg-muted px-1">auto</code> (session then template),{" "}
              <code className="rounded bg-muted px-1">template</code>, or{" "}
              <code className="rounded bg-muted px-1">session</code>.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card className="border-[#25D366]/25 shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-[#075E54] dark:text-[#DCF8C6]">
            <WhatsappIcon size={18} className="text-[#25D366]" title="" />
            Send to one number
          </CardTitle>
          <CardDescription>E.164 format, e.g. +255712345678</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onSendSingle(e)} className="grid gap-3">
            <div className="grid gap-2">
              <Label htmlFor="wa-to">Phone</Label>
              <Input id="wa-to" name="to" placeholder="+255712345678" required disabled={!configured} />
            </div>
            {nameTemplate ? (
              <div className="grid gap-2">
                <Label htmlFor="wa-template-name-single">Recipient name ({`{{1}}`})</Label>
                <Input
                  id="wa-template-name-single"
                  name="template_recipient_name"
                  placeholder="e.g. Yohana"
                  disabled={!configured}
                />
                <p className="text-xs text-muted-foreground">
                  Fills &quot;Shalom {"{{1}}"}&quot; in your approved template. Leave blank to use
                  &quot;Mpendwa&quot;.
                </p>
              </div>
            ) : null}
            {extraTemplateVars ? (
              <div className="grid gap-2">
                <Label htmlFor="wa-template-deadline-single">Template field ({`{{2}}`})</Label>
                <Input
                  id="wa-template-deadline-single"
                  name="template_deadline"
                  placeholder="Optional second placeholder"
                  disabled={!configured}
                />
              </div>
            ) : null}
            <div className="grid gap-2">
              <Label htmlFor="wa-body-single">
                {nameTemplate ? "Free-form message (optional)" : "Message"}
              </Label>
              <Textarea
                id="wa-body-single"
                name="body"
                rows={4}
                disabled={!configured}
                placeholder={
                  nameTemplate
                    ? "Leave empty to send the Meta template only; use this for 24h session chat"
                    : "Optional if you attach a file"
                }
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="wa-attachment-single">Attachment (optional)</Label>
              <Input
                id="wa-attachment-single"
                name="attachment"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                disabled={!configured}
              />
              <p className="text-xs text-muted-foreground">JPEG, PNG, WebP, GIF, or PDF — max 16 MB.</p>
            </div>
            <SubmitButton
              loading={singleSubmitting}
              loadingText="Sending…"
              disabled={!configured}
              className={whatsappButtonClassName}
            >
              <WhatsappIcon size={18} title="" />
              Send WhatsApp
            </SubmitButton>
          </form>
        </CardContent>
      </Card>

      <Card className="border-[#25D366]/25 shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-[#075E54] dark:text-[#DCF8C6]">
            <WhatsappIcon size={18} className="text-[#25D366]" title="" />
            Broadcast to parish
          </CardTitle>
          {nameTemplate ? (
            <CardDescription>
              Each member gets {"{{1}}"} from their profile or member name. Broadcasts use your
              approved Meta template; leave the message box empty unless you need session chat.
            </CardDescription>
          ) : null}
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onBroadcast(e)} className="grid gap-3">
            {extraTemplateVars ? (
              <div className="grid gap-2">
                <Label htmlFor="wa-template-deadline-broadcast">Shared template field ({`{{2}}`})</Label>
                <Input
                  id="wa-template-deadline-broadcast"
                  name="template_deadline"
                  placeholder="Same value for every recipient"
                  disabled={!configured}
                />
              </div>
            ) : null}
            <div className="grid gap-2">
              <Label htmlFor="wa-body-broadcast">
                {nameTemplate ? "Free-form message (optional)" : "Message"}
              </Label>
              <Textarea
                id="wa-body-broadcast"
                name="body"
                rows={5}
                disabled={!configured}
                placeholder={
                  nameTemplate
                    ? "Leave empty — Sadaka template text lives in Meta"
                    : "Announcement for all members… (optional if you attach a file)"
                }
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="wa-attachment-broadcast">Attachment (optional)</Label>
              <Input
                id="wa-attachment-broadcast"
                name="attachment"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                disabled={!configured}
              />
              <p className="text-xs text-muted-foreground">Same file is sent to every recipient.</p>
            </div>
            <SubmitButton
              loading={broadcastSubmitting}
              loadingText="Sending to all…"
              disabled={!configured}
              className={whatsappButtonClassName}
            >
              <WhatsappIcon size={18} title="" />
              Send to all members
            </SubmitButton>
          </form>
        </CardContent>
      </Card>

      {msg ? (
        <p className="text-sm text-muted-foreground lg:col-span-2">{msg}</p>
      ) : null}
    </div>
  );
}
