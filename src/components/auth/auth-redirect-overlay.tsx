"use client";

import { ProcessingOverlay } from "@/components/layout/processing-overlay";

/** Shown after successful sign-in while navigating to the dashboard. */
export function AuthRedirectOverlay({
  logoUrl,
  message = "Inaendelea…",
}: {
  logoUrl?: string | null;
  message?: string;
}) {
  return <ProcessingOverlay logoUrl={logoUrl} message={message} />;
}
