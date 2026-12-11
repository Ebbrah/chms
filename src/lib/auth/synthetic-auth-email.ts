/** Supabase auth email for phone-only WhatsApp accounts. */
export function syntheticEmailForPhone(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, "");
  return `wa+${digits}@auth.chms.local`;
}
