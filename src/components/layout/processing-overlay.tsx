"use client";

import { createContext, useContext } from "react";
import { cn } from "@/lib/utils";

const ParishLogoUrlContext = createContext<string | null>(null);

export function ParishLogoUrlProvider({
  logoUrl,
  children,
}: {
  logoUrl?: string | null;
  children: React.ReactNode;
}) {
  return (
    <ParishLogoUrlContext.Provider value={logoUrl?.trim() || null}>
      {children}
    </ParishLogoUrlContext.Provider>
  );
}

export function useParishLogoUrl() {
  return useContext(ParishLogoUrlContext);
}

/** Parish (or Luther rose) mark that rotates while a page or action is in progress. */
export function ProcessingLogo({
  logoUrl,
  className,
}: {
  logoUrl?: string | null;
  className?: string;
}) {
  const fromContext = useParishLogoUrl();
  const src = logoUrl?.trim() || fromContext || "/icons/luther-rose.png";

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      className={cn(
        "h-20 w-20 animate-spin rounded-full object-contain motion-reduce:animate-none",
        className,
      )}
      style={{ animationDuration: "2.5s" }}
    />
  );
}

/** Full-screen overlay used after login and while dashboard pages fetch data. */
export function ProcessingOverlay({
  logoUrl,
  message = "Inaendelea…",
}: {
  logoUrl?: string | null;
  message?: string;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-background/95 backdrop-blur-sm"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <ProcessingLogo logoUrl={logoUrl} />
      <p className="text-sm font-medium text-muted-foreground">{message}</p>
    </div>
  );
}

/** Route `loading.tsx` fallback — same rotating mark, laid out in the page slot. */
export function DashboardProcessingFallback({
  message = "Inaendelea…",
}: {
  message?: string;
}) {
  return (
    <div
      className="flex min-h-[50vh] flex-col items-center justify-center gap-4"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <ProcessingLogo />
      <p className="text-sm font-medium text-muted-foreground">{message}</p>
    </div>
  );
}
