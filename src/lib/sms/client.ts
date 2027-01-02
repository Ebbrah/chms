/**
 * Outbound SMS. Phone gateway first; Twilio (or another bulk API) when configured.
 */
import { getSmsProvider, type SmsResult } from "@/lib/sms/config";
import { sendSmsViaAndroidGateway } from "@/lib/sms/android-gateway";

export type { SmsResult };

export async function sendSmsViaTwilio(params: {
  to: string;
  body: string;
}): Promise<SmsResult> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) {
    return { ok: false, error: "SMS not configured (missing Twilio env vars)" };
  }

  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      body: new URLSearchParams({
        To: params.to,
        From: from,
        Body: params.body,
      }),
    },
  );

  const json = (await res.json()) as { sid?: string; message?: string };
  if (!res.ok) {
    return { ok: false, error: json.message ?? res.statusText };
  }
  return { ok: true, providerId: json.sid };
}

export async function sendSms(params: { to: string; body: string }): Promise<SmsResult> {
  const provider = getSmsProvider();
  if (provider === "android-gateway") return sendSmsViaAndroidGateway(params);
  if (provider === "twilio") return sendSmsViaTwilio(params);
  return { ok: false, error: "SMS not configured. Link a phone in Settings → SMS." };
}
