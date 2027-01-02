import { isSingleParishDeployment } from "@/lib/deployment";

const DEFAULT_PLATFORM_SENDER = "KKKT Ebenezer";
const DEFAULT_SINGLE_PARISH_SENDER = "KKKT Kijitonyama";

/**
 * Name printed at the start of every SMS.
 * A personal phone cannot register an alphanumeric GSM sender ID; bulk APIs can later.
 */
export function resolveSmsSenderName(orgDisplayName?: string | null): string {
  const fromEnv = process.env.SMS_SENDER_NAME?.trim();
  if (fromEnv) return fromEnv;
  if (isSingleParishDeployment()) return DEFAULT_SINGLE_PARISH_SENDER;
  const name = String(orgDisplayName ?? "").toLowerCase();
  if (name.includes("kijitonyama")) return DEFAULT_SINGLE_PARISH_SENDER;
  return DEFAULT_PLATFORM_SENDER;
}

export function defaultSmsSenderName(): string {
  return isSingleParishDeployment() ? DEFAULT_SINGLE_PARISH_SENDER : DEFAULT_PLATFORM_SENDER;
}
