import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { WhatsappLinkPhoneAuth } from "@/components/auth/whatsapp-link-phone-auth";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { readOrgAuthMode, type OrgAuthMode } from "@/lib/platform/org-auth-mode";
import { orgAllowsWhatsappAuth } from "@/lib/platform/org-auth-mode";

type ParishPublic = {
  display_name: string | null;
  logo_url: string | null;
  auth_mode?: OrgAuthMode;
};

export default async function SasishaWhatsappPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const supabase = await createClient();

  const { data: rows, error } = await supabase.rpc("get_parish_public_by_slug", {
    _slug: slug,
  });

  if (error || !rows?.length) notFound();

  const parish = rows[0] as ParishPublic;
  const authMode = parish.auth_mode ?? readOrgAuthMode(null);

  if (!orgAllowsWhatsappAuth(authMode)) {
    notFound();
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Sasisha namba ya WhatsApp</CardTitle>
        </CardHeader>
        <CardContent>
          <WhatsappLinkPhoneAuth parishSlug={slug} parishLogoUrl={parish.logo_url} />
        </CardContent>
        <CardFooter className="flex justify-center text-sm text-muted-foreground">
          <Link href={`/join/${slug}`} className="underline underline-offset-4">
            Wewe ni msharika mpya? Jisajili hapa
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}
