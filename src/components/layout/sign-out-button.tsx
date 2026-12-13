"use client";

import { useFormStatus } from "react-dom";
import { readLastParishSlug } from "@/lib/auth/last-parish-slug";
import { ActionButton } from "@/components/ui/action-button";

function SignOutSubmit() {
  const { pending } = useFormStatus();
  return (
    <ActionButton
      type="submit"
      variant="outline"
      size="sm"
      loading={pending}
      loadingText="Signing out…"
    >
      Sign out
    </ActionButton>
  );
}

export function SignOutButton() {
  return (
    <form
      action="/auth/sign-out"
      method="post"
      onSubmit={(event) => {
        const input = event.currentTarget.elements.namedItem("parish");
        if (input instanceof HTMLInputElement) {
          input.value = readLastParishSlug() ?? "";
        }
      }}
    >
      <input type="hidden" name="parish" defaultValue="" />
      <SignOutSubmit />
    </form>
  );
}
