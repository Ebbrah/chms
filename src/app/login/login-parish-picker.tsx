"use client";

import { ParishJoinPicker } from "@/app/join/parish-join-picker";
import type { ParishJoinOptions } from "@/lib/platform/parish-join-options";

/**
 * Reuses join hierarchy picker; navigates to parish-scoped login instead of registration.
 */
export function LoginParishPicker({ options }: { options: ParishJoinOptions }) {
  return (
    <ParishJoinPicker
      options={options}
      continueLabel="Endelea kuingia"
      selectedActionLabel="Utakuingia kwa"
      buildTargetPath={(slug) => `/login?parish=${encodeURIComponent(slug)}`}
    />
  );
}
