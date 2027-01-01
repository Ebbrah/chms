import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { loginPathForParish, safeParishSlug } from "@/lib/auth/last-parish-slug";
import { getSingleParishJoinSlug } from "@/lib/deployment";

/**
 * WhatsApp login stores the session with a server-side verifyOtp. The browser
 * sign-out call then has to reach Supabase before it deletes those cookies, so
 * on the single-parish app the member stays signed in and /login bounces them
 * back to the dashboard. This route expires the cookies on a full navigation
 * and does not wait on the auth API.
 */
export async function POST(request: NextRequest) {
  const formData = await request.formData();
  const slug =
    safeParishSlug(String(formData.get("parish") ?? "")) ??
    safeParishSlug(getSingleParishJoinSlug());
  const redirectUrl = new URL(loginPathForParish(slug), request.url);
  const response = NextResponse.redirect(redirectUrl, 303);

  let sealCookies = false;
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          if (sealCookies) return;
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    },
  );

  // Revoke the refresh token when the auth API answers. Cookie removal below
  // still runs if that call is slow or unreachable from this server.
  await Promise.race([
    supabase.auth.signOut({ scope: "local" }).then(
      () => undefined,
      () => undefined,
    ),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);

  sealCookies = true;
  // Match @supabase/ssr defaults (path=/, SameSite=Lax, not HttpOnly, not Secure)
  // so the browser replaces the session cookie instead of keeping a second one.
  for (const cookie of request.cookies.getAll()) {
    if (!cookie.name.startsWith("sb-")) continue;
    response.cookies.set(cookie.name, "", {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
      sameSite: "lax",
      httpOnly: false,
      secure: false,
    });
  }

  return response;
}
