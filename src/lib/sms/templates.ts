import { envelopePledgeLabels } from "@/lib/offering/envelope-pledges";
import { PLEDGE_CAMPAIGN_YEAR, PLEDGE_HISTORY_YEAR, type PledgeAmounts } from "@/lib/members/annual-pledges";

export function smsMoney(value: string | number | null | undefined): string {
  const n = Number(String(value ?? "").replace(/,/g, "").trim());
  if (!Number.isFinite(n)) return "0";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.round(n));
}

export function smsPersonName(raw: string | null | undefined): string {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  return name || "ndugu";
}

export function buildCampaignPledgeReceivedSms(params: {
  name: string;
  offeringNumber: string;
  amounts: PledgeAmounts;
}): string {
  const labels = envelopePledgeLabels();
  const offering = params.offeringNumber.trim() || "haijapewa";
  return (
    `Shalom ${smsPersonName(params.name)}, Ahadi yako kwa Mwaka ${PLEDGE_CAMPAIGN_YEAR} ni ` +
    `${labels.ahadi} ${smsMoney(params.amounts.ahadi)}, ` +
    `${labels.building} ${smsMoney(params.amounts.jengo)} and ` +
    `${labels.fundFull} ${smsMoney(params.amounts.dayosisi)}, ` +
    `na namba yako ya Bahasha ni ${offering}.`
  );
}

export function buildCampaignInviteSms(name: string): string {
  return `Shalom ${smsPersonName(name)} karibu uweke ahadi yako kwa Bwana kwa Mwaka ${PLEDGE_CAMPAIGN_YEAR}.`;
}

export function buildHistoryBalanceSms(params: {
  name: string;
  pledged: { ahadi: number; jengo: number; dayosisi: number };
  paid: { ahadi: number; jengo: number; dayosisi: number };
}): string {
  const labels = envelopePledgeLabels();
  const bal = {
    ahadi: params.pledged.ahadi - params.paid.ahadi,
    jengo: params.pledged.jengo - params.paid.jengo,
    dayosisi: params.pledged.dayosisi - params.paid.dayosisi,
  };
  return (
    `Shalom ${smsPersonName(params.name)}, Ahadi yako kwa Mwaka ${PLEDGE_HISTORY_YEAR} ilikuwa: ` +
    `${labels.ahadi} ${smsMoney(params.pledged.ahadi)}, ${labels.building} ${smsMoney(params.pledged.jengo)}, ${labels.fundFull} ${smsMoney(params.pledged.dayosisi)}; ` +
    `umeshatoa ${labels.ahadi} ${smsMoney(params.paid.ahadi)}, ${labels.building} ${smsMoney(params.paid.jengo)}, ${labels.fundFull} ${smsMoney(params.paid.dayosisi)}; ` +
    `Kiasi kilichobaki ni ${labels.ahadi} ${smsMoney(bal.ahadi)}, ${labels.building} ${smsMoney(bal.jengo)}, ${labels.fundFull} ${smsMoney(bal.dayosisi)}; ` +
    `Mungu akubariki sana.`
  );
}
