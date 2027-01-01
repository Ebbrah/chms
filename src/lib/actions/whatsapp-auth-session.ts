"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function establishSessionForUserId(userId: string) {
  const admin = createAdminClient();
  const { data: userRes, error: userErr } = await admin.auth.admin.getUserById(userId);
  if (userErr || !userRes.user?.email) {
    return { error: userErr?.message ?? "User not found" } as const;
  }

  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: userRes.user.email,
  });
  if (linkErr || !linkData.properties?.hashed_token) {
    return { error: linkErr?.message ?? "Could not start session" } as const;
  }

  const supabase = await createClient();
  const { error: verifyErr } = await supabase.auth.verifyOtp({
    type: "email",
    token_hash: linkData.properties.hashed_token,
  });
  if (verifyErr) return { error: verifyErr.message } as const;
  return { ok: true } as const;
}
