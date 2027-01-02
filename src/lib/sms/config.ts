/**
 * SMS delivery: personal Android phone (SMSGate) until a bulk provider API is added.
 *
 * Env (Vercel production + Kijitonyama VM .env):
 * - SMS_PROVIDER — android-gateway | twilio | none (optional; inferred from credentials)
 * - SMS_GATEWAY_URL — default https://api.sms-gate.app/3rdparty/v1
 * - SMS_GATEWAY_USERNAME + SMS_GATEWAY_PASSWORD — Cloud SMSGate login from the Android app
 * - SMS_GATEWAY_TOKEN — optional JWT instead of username/password
 * - SMS_GATEWAY_DEVICE_ID — optional, when more than one phone is linked
 * - SMS_SENDER_NAME — optional override (otherwise KKKT Ebenezer / KKKT Kijitonyama)
 * - TWILIO_* — used when SMS_PROVIDER=twilio or when no gateway credentials exist
 */

export type SmsProvider = "android-gateway" | "twilio" | "none";

export type SmsResult =
  | { ok: true; providerId?: string }
  | { ok: false; error: string };

export function getSmsProvider(): SmsProvider {
  const explicit = (process.env.SMS_PROVIDER ?? "").trim().toLowerCase();
  if (explicit === "android-gateway" || explicit === "phone" || explicit === "smsgate") {
    return "android-gateway";
  }
  if (explicit === "twilio") return "twilio";
  if (explicit === "none") return "none";
  if (process.env.SMS_GATEWAY_TOKEN?.trim() || process.env.SMS_GATEWAY_USERNAME?.trim()) {
    return "android-gateway";
  }
  if (
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
    process.env.TWILIO_AUTH_TOKEN?.trim() &&
    process.env.TWILIO_FROM_NUMBER?.trim()
  ) {
    return "twilio";
  }
  return "none";
}

export function isSmsConfigured(): boolean {
  return getSmsProvider() !== "none";
}

export function smsGatewayBaseUrl(): string {
  return (process.env.SMS_GATEWAY_URL?.trim() || "https://api.sms-gate.app/3rdparty/v1").replace(
    /\/+$/,
    "",
  );
}

export function smsProviderLabel(provider = getSmsProvider()): string {
  if (provider === "android-gateway") return "Phone (SMSGate)";
  if (provider === "twilio") return "Twilio";
  return "Not configured";
}
