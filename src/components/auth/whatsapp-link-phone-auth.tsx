"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  sendWhatsappLinkPhoneOtp,
  verifyWhatsappLinkPhoneOtp,
} from "@/lib/actions/whatsapp-link-phone";
import { Button } from "@/components/ui/button";
import { WhatsappButton } from "@/components/whatsapp/whatsapp-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Loader2 } from "lucide-react";
import { AuthRedirectOverlay } from "@/components/auth/auth-redirect-overlay";

type WhatsappLinkPhoneAuthProps = {
  parishSlug: string;
  parishLogoUrl?: string | null;
};

export function WhatsappLinkPhoneAuth({
  parishSlug,
  parishLogoUrl = null,
}: WhatsappLinkPhoneAuthProps) {
  const router = useRouter();
  const [step, setStep] = useState<"details" | "code">("details");
  const [offeringNumber, setOfferingNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  async function requestCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await sendWhatsappLinkPhoneOtp({ parishSlug, offeringNumber, phone });
    setLoading(false);
    if ("error" in res && res.error) {
      setError(res.error);
      return;
    }
    setStep("code");
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await verifyWhatsappLinkPhoneOtp({ parishSlug, offeringNumber, phone, code });
    if ("error" in res && res.error) {
      setLoading(false);
      setError(res.error);
      return;
    }
    setRedirecting(true);
    router.push("/dashboard");
    router.refresh();
  }

  if (redirecting) {
    return (
      <AuthRedirectOverlay
        logoUrl={parishLogoUrl}
        message="Inaingia kwenye dashibodi…"
      />
    );
  }

  return (
    <div className="grid gap-4">
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Hitilafu</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {step === "details" ? (
        <form onSubmit={(e) => void requestCode(e)} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="link-offering">Namba ya Bahasha</Label>
            <Input
              id="link-offering"
              name="offeringNumber"
              autoComplete="off"
              required
              value={offeringNumber}
              onChange={(e) => setOfferingNumber(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="link-wa-phone">Namba ya Simu (WhatsApp)</Label>
            <Input
              id="link-wa-phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0712 345 678"
            />
          </div>
          <div className="grid gap-2">
            <WhatsappButton type="submit" disabled={loading} aria-busy={loading} showIcon={!loading}>
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Inatuma…
                </>
              ) : (
                "Omba OTP"
              )}
            </WhatsappButton>
            <Button type="button" variant="outline" asChild>
              <Link href={`/login?parish=${encodeURIComponent(parishSlug)}`}>Back to Log in</Link>
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={(e) => void submitCode(e)} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="link-wa-code">Ingiza OTP</Label>
            <Input
              id="link-wa-code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </div>
          <div className="grid gap-2">
            <WhatsappButton type="submit" disabled={loading} aria-busy={loading} showIcon={!loading}>
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Inathibitisha…
                </>
              ) : (
                "Thibitisha na ingia"
              )}
            </WhatsappButton>
            <Button type="button" variant="outline" onClick={() => setStep("details")}>
              Badili/Weka namba Upya
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
