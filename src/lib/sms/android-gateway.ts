import { smsGatewayBaseUrl, type SmsResult } from "@/lib/sms/config";

function gatewayAuthHeader(): { ok: true; header: string } | { ok: false; error: string } {
  const token = process.env.SMS_GATEWAY_TOKEN?.trim();
  if (token) return { ok: true, header: `Bearer ${token}` };
  const user = process.env.SMS_GATEWAY_USERNAME?.trim();
  const pass = process.env.SMS_GATEWAY_PASSWORD ?? "";
  if (!user) {
    return { ok: false, error: "SMS gateway not configured (SMS_GATEWAY_USERNAME or SMS_GATEWAY_TOKEN)" };
  }
  return { ok: true, header: `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}` };
}

/**
 * Send via SMS Gateway for Android (cloud or private server).
 * Docs: https://docs.sms-gate.app/integration/api/
 */
export async function sendSmsViaAndroidGateway(params: {
  to: string;
  body: string;
}): Promise<SmsResult> {
  const auth = gatewayAuthHeader();
  if (!auth.ok) return { ok: false, error: auth.error };

  const base = smsGatewayBaseUrl();
  const deviceId = process.env.SMS_GATEWAY_DEVICE_ID?.trim();
  const payload: Record<string, unknown> = {
    textMessage: { text: params.body },
    phoneNumbers: [params.to],
  };
  if (deviceId) payload.deviceId = deviceId;

  try {
    const res = await fetch(`${base}/messages`, {
      method: "POST",
      headers: {
        Authorization: auth.header,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      state?: string;
      message?: string;
      error?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        error: json.message ?? json.error ?? `SMS gateway HTTP ${res.status}`,
      };
    }
    return { ok: true, providerId: json.id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "SMS gateway request failed" };
  }
}
