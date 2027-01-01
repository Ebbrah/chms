import Link from "next/link";
import { headers } from "next/headers";
import { Button } from "@/components/ui/button";
import { loadSignedInMemberContext } from "@/lib/members/registration-state";
import {
  PLEDGE_CAMPAIGN_BANNER,
  PLEDGE_CAMPAIGN_YEAR,
  asMemberDetails,
  hasSubmittedPledgeYear,
  isBeforePledgeCampaignYear,
  readDisplayedCampaignPledges,
} from "@/lib/members/annual-pledges";
import { Pledge2027BannerClient } from "./pledge-2027-banner-client";

/**
 * Invitation on every dashboard page until the member submits a 2027 pledge,
 * or until 1 Jan 2027 (Africa/Dar_es_Salaam), whichever comes first.
 * Amounts are stored on the member row; the home page shows the 2027 table.
 */
export async function Pledge2027Banner() {
  if (!isBeforePledgeCampaignYear()) return null;

  const pathname = (await headers()).get("x-pathname") ?? "";
  if (pathname === "/dashboard/complete-registration") return null;

  const ctx = await loadSignedInMemberContext();
  const memberId = ctx?.member?.id ? String(ctx.member.id) : null;
  const details = asMemberDetails(ctx?.member?.member_details);
  const needsRegistration = ctx?.registrationState?.kind === "needs_onboarding" && !memberId;

  if (memberId && hasSubmittedPledgeYear(details, PLEDGE_CAMPAIGN_YEAR)) return null;

  if (memberId) {
    return (
      <Pledge2027BannerClient
        memberId={memberId}
        initial={readDisplayedCampaignPledges(details)}
      />
    );
  }

  if (!needsRegistration) return null;

  return (
    <section
      aria-label="Mwito wa ahadi 2027"
      className="mb-4 flex flex-col gap-3 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm font-medium text-foreground">{PLEDGE_CAMPAIGN_BANNER}</p>
      <Button asChild size="sm" variant="outline">
        <Link href="/dashboard/complete-registration">Weka ahadi</Link>
      </Button>
    </section>
  );
}
