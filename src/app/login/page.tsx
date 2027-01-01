import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "./login-form";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { readOrgAuthMode, type OrgAuthMode } from "@/lib/platform/org-auth-mode";
import { getParishJoinOptions } from "@/lib/platform/parish-join-options";
import {
  getSingleParishJoinSlug,
  isSingleParishDeployment,
} from "@/lib/deployment";
import { resolveParishDisplayName } from "@/lib/platform/parish-branding";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ parish?: string }>;
}) {
  const { parish: parishSlugParam } = await searchParams;

  if (!parishSlugParam && isSingleParishDeployment()) {
    const slug = getSingleParishJoinSlug();
    if (slug) redirect(`/login?parish=${encodeURIComponent(slug)}`);
  }

  let authMode: OrgAuthMode = "email";
  let parishName: string | undefined;
  let parishLogoUrl: string | null = null;
  const parishSlug = parishSlugParam?.trim().toLowerCase();

  if (parishSlug) {
    const supabase = await createClient();
    const { data: rows } = await supabase.rpc("get_parish_public_by_slug", {
      _slug: parishSlug,
    });
    if (rows?.length) {
      const row = rows[0] as {
        display_name?: string | null;
        auth_mode?: OrgAuthMode;
        logo_url?: string | null;
      };
      parishName = resolveParishDisplayName(row.display_name, parishSlug);
      authMode = row.auth_mode ?? readOrgAuthMode(null);
      parishLogoUrl = row.logo_url ?? null;
    }
  }

  const joinOptions = !parishSlug ? await getParishJoinOptions() : null;
  const title = parishName ? `Karibu ${parishName} CHMS` : "Karibu CHMS";

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          {parishLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={parishLogoUrl}
              alt=""
              className="mx-auto mb-3 h-16 w-16 rounded-lg border object-cover"
            />
          ) : parishSlug ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src="/icons/luther-rose.png"
              alt=""
              className="mx-auto mb-3 h-16 w-16 object-contain"
            />
          ) : null}
          <CardTitle>{title}</CardTitle>
          {!parishSlug ? (
            <p className="text-sm text-muted-foreground">
              Ingia kwa barua pepe na nenosiri. Kwa WhatsApp OTP, chagua usharika wako baada ya
              kuchagua njia ya WhatsApp.
            </p>
          ) : null}
        </CardHeader>
        <CardContent>
          <Suspense
            fallback={
              <div className="text-sm text-muted-foreground" aria-live="polite">
                Inapakia…
              </div>
            }
          >
            <LoginForm
              parishSlug={parishSlug}
              parishName={parishName}
              parishLogoUrl={parishLogoUrl}
              authMode={authMode}
              joinOptions={joinOptions}
            />
          </Suspense>
        </CardContent>
        <CardFooter className="flex justify-center text-center text-sm text-muted-foreground">
          <p>
            Msharika mpya?{" "}
            <Link
              href={parishSlug ? `/join/${parishSlug}` : "/join"}
              className="underline underline-offset-4"
            >
              Jisajili sasa
            </Link>
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
