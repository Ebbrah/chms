"use client";

import { useEffect, useState } from "react";
import { PLEDGE_CAMPAIGN_BANNER, type PledgeAmounts } from "@/lib/members/annual-pledges";
import { PLEDGE_2027_SUBMITTED_EVENT, Pledge2027Dialog } from "./pledge-2027-dialog";

/** Hides as soon as this member saves a 2027 pledge, including from the home-page card. */
export function Pledge2027BannerClient({
  memberId,
  initial,
}: {
  memberId: string;
  initial: PledgeAmounts;
}) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const hide = () => setHidden(true);
    window.addEventListener(PLEDGE_2027_SUBMITTED_EVENT, hide);
    return () => window.removeEventListener(PLEDGE_2027_SUBMITTED_EVENT, hide);
  }, []);

  if (hidden) return null;

  return (
    <section
      aria-label="Mwito wa ahadi 2027"
      className="mb-4 flex flex-col gap-3 rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm font-medium text-foreground">{PLEDGE_CAMPAIGN_BANNER}</p>
      <Pledge2027Dialog memberId={memberId} initial={initial} submitted={false} />
    </section>
  );
}
