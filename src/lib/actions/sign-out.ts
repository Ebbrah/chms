"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { loginPathForParish, safeParishSlug } from "@/lib/auth/last-parish-slug";
import { getSingleParishJoinSlug } from "@/lib/deployment";
import { createClient } from "@/lib/supabase/server";

/**
 * WhatsApp login calls verifyOtp on the server, so the session lives in http
 * cookies the browser client cannot see. Client signOut then no-ops, /login
 * still has a user, and middleware sends the member straight back to the dashboard.
 * Clearing cookies here does not depend on the parish auth API answering.
 */
export async function signOutAction(formData: FormData) {
  const supabase = await createClient();
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Cookie sweep below still logs this browser out.
  }

  const cookieStore = await cookies();
  for (const cookie of cookieStore.getAll()) {
    if (!cookie.name.startsWith("sb-")) continue;
    cookieStore.set(cookie.name, "", {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  }

  revalidatePath("/", "layout");

  const slug = safeParishSlug(String(formData.get("parish") ?? "")) ?? safeParishSlug(getSingleParishJoinSlug());
  redirect(loginPathForParish(slug));
}
