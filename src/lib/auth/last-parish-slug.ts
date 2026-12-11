/** Remember parish context across sign-out so WhatsApp login still works. */
const STORAGE_KEY = "chms_last_parish_slug";

export function readLastParishSlug(): string | null {
  if (typeof window === "undefined") return null;
  const slug = localStorage.getItem(STORAGE_KEY)?.trim().toLowerCase();
  return slug || null;
}

export function writeLastParishSlug(slug: string | undefined | null): void {
  if (typeof window === "undefined") return;
  const normalized = slug?.trim().toLowerCase();
  if (!normalized) return;
  localStorage.setItem(STORAGE_KEY, normalized);
}

export function loginPathForParish(slug: string | null | undefined): string {
  const s = slug?.trim().toLowerCase();
  return s ? `/login?parish=${encodeURIComponent(s)}` : "/login";
}
