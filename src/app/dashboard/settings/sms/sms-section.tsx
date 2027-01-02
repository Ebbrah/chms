"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { broadcastParishPledgeSms, sendChurchSms, sendQueuedChurchSms, updateSmsOptIn } from "@/lib/actions/sms";
import { SubmitButton } from "@/components/ui/action-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function SmsSection({
  smsOptIn,
  configured,
  providerLabel,
  senderName,
  queuedCount,
}: {
  smsOptIn: boolean;
  configured: boolean;
  providerLabel: string;
  senderName: string;
  queuedCount: number;
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [optIn, setOptIn] = useState(smsOptIn);
  const [submitting, setSubmitting] = useState(false);
  const [flushing, setFlushing] = useState(false);
  const [broadcasting, setBroadcasting] = useState<"campaign-2027" | "history-2026" | null>(null);

  async function onToggle(checked: boolean) {
    setOptIn(checked);
    const res = await updateSmsOptIn(checked);
    if ("error" in res && res.error) setMsg(res.error);
    else setMsg(checked ? "Opted in to SMS." : "Opted out.");
    router.refresh();
  }

  async function onSend(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setMsg(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    setSubmitting(true);
    try {
      const res = await sendChurchSms(fd);
      if ("error" in res && res.error) setMsg(res.error);
      else {
        setMsg("Sent. Check the log below. Keep the gateway phone online.");
        form.reset();
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function onBroadcast(kind: "campaign-2027" | "history-2026") {
    if (broadcasting || flushing) return;
    setBroadcasting(kind);
    setMsg(null);
    try {
      const res = await broadcastParishPledgeSms(kind);
      if ("error" in res && res.error) setMsg(res.error);
      else if ("ok" in res) {
        setMsg(
          `Queued ${res.queued} SMS, sent ${res.sent} now, ${res.failed} failed. ` +
            `If more remain queued, press Send queued SMS.`,
        );
      }
      router.refresh();
    } finally {
      setBroadcasting(null);
    }
  }

  async function onFlushQueue() {
    if (flushing) return;
    setFlushing(true);
    setMsg(null);
    try {
      const res = await sendQueuedChurchSms();
      if ("error" in res && res.error) setMsg(res.error);
      else if ("ok" in res) setMsg(`Queued SMS: ${res.sent} sent, ${res.failed} failed.`);
      router.refresh();
    } finally {
      setFlushing(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className={configured ? "lg:col-span-2" : "border-amber-500/40 lg:col-span-2"}>
        <CardHeader>
          <CardTitle className="text-base">Phone bulk SMS (until a provider API)</CardTitle>
          <CardDescription>
            Status: {providerLabel}. Messages start with <span className="font-medium">{senderName}</span>.
            Recipients still see your real phone number as the SMS sender until a licensed bulk API
            registers a sender ID.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <ol className="list-decimal space-y-2 pl-5">
            <li>
              On the Android phone that will send SMS, install the official SMSGate APK from{" "}
              <a
                className="underline"
                href="https://github.com/capcom6/android-sms-gateway/releases"
                target="_blank"
                rel="noreferrer"
              >
                GitHub releases
              </a>{" "}
              (<code>app-release.apk</code>, not the insecure build). Allow installs from unknown sources if
              Android asks.
            </li>
            <li>
              Open SMSGate, grant SMS permission, turn on Cloud Server, then sign up. Copy the username and
              password the app shows.
            </li>
            <li>
              Keep the app running, grant SMS permission, and leave mobile data on. Airtime is charged on
              that SIM.
            </li>
            <li>
              Put those credentials on the server (Vercel for Ebenezer, the VM <code>.env</code> for
              Kijitonyama) as <code>SMS_PROVIDER=android-gateway</code>,{" "}
              <code>SMS_GATEWAY_USERNAME</code>, <code>SMS_GATEWAY_PASSWORD</code>, and{" "}
              <code>SMS_SENDER_NAME={senderName}</code>. Redeploy / restart the app.
            </li>
            <li>Send a test SMS from this page to your own number, then submit a 2027 pledge.</li>
          </ol>
          {!configured ? (
            <p className="text-amber-700 dark:text-amber-400">
              Gateway credentials are not on this deployment yet. Pledges still save; SMS will stay queued
              or fail until the env vars are set.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Your preference</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center gap-3">
          <Checkbox
            id="opt"
            checked={optIn}
            onCheckedChange={(v) => void onToggle(v === true)}
          />
          <Label htmlFor="opt">SMS opt-in</Label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Send a test message</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onSend(e)} className="grid gap-3">
            {msg ? <p className="text-sm text-muted-foreground">{msg}</p> : null}
            <div className="grid gap-2">
              <Label htmlFor="to">Phone (e.g. +255712345678)</Label>
              <Input id="to" name="to" placeholder="+255712345678" required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="body">Message</Label>
              <Input
                id="body"
                name="body"
                defaultValue={`${senderName}: Jaribio la SMS.`}
                required
              />
            </div>
            <SubmitButton loading={submitting} loadingText="Sending…" disabled={!configured}>
              Send
            </SubmitButton>
          </form>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Send to all members</CardTitle>
          <CardDescription>
            Each member with a phone number gets one SMS. Envelope names follow this parish (Ahadi / Jengo /
            Maendeleo ya Dayosisi, or Uwakili / Mfuko wa Elimu). The first 20 go out immediately; press Send
            queued SMS for the rest. Keep the gateway phone online.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            disabled={!configured || broadcasting !== null || flushing}
            onClick={() => void onBroadcast("campaign-2027")}
          >
            {broadcasting === "campaign-2027" ? "Inaendelea…" : "Send 2027 pledge SMS to all"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!configured || broadcasting !== null || flushing}
            onClick={() => void onBroadcast("history-2026")}
          >
            {broadcasting === "history-2026" ? "Inaendelea…" : "Send 2026 pledged / paid / balance SMS"}
          </Button>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Queued receipts</CardTitle>
          <CardDescription>
            Large Excel fills queue extra SMS so the request does not time out. {queuedCount} waiting.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            type="button"
            variant="secondary"
            disabled={flushing || queuedCount === 0 || !configured}
            onClick={() => void onFlushQueue()}
          >
            {flushing ? "Inaendelea…" : "Send queued SMS"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
