"use client";

/** Shown after successful sign-in while navigating to the dashboard. */
export function AuthRedirectOverlay({
  logoUrl,
  message = "Inaendelea…",
}: {
  logoUrl?: string | null;
  message?: string;
}) {
  const src = logoUrl?.trim() || "/icons/luther-rose.png";

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-background/95 backdrop-blur-sm"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        className="h-20 w-20 animate-spin rounded-full object-contain motion-reduce:animate-none"
        style={{ animationDuration: "2.5s" }}
      />
      <p className="text-sm font-medium text-muted-foreground">{message}</p>
    </div>
  );
}
