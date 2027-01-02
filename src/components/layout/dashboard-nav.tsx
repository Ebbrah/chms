"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { AppRole } from "@/lib/auth/roles";
import {
  canEnterPaperMembers,
  canFinance,
  canManageMembers,
  canManageOfferings,
  canManageCommitteeBudget,
  canManageRoles,
  canViewJumuiyaReports,
  canViewCampaignPledgesNav,
  canViewChairPledgesNav,
  canViewOfferingReportsNav,
  canManageTravelCertificates,
  hasRole,
  isAdmin,
  isSundayOfferingClerk,
} from "@/lib/auth/permissions";
import { isSingleParishDeployment } from "@/lib/deployment";
import { getChurchTimeZone } from "@/lib/offering/church-calendar";
import { WhatsappIcon } from "@/components/whatsapp/whatsapp-icon";
import {
  whatsappNavLinkActiveClassName,
  whatsappNavLinkClassName,
} from "@/components/whatsapp/whatsapp-brand";
import { useNavProgress } from "@/components/layout/navigation-progress";

const links: {
  href: string;
  label: string;
  visible: (r: AppRole[], isSunday: boolean, singleParish: boolean) => boolean;
}[] = [
  { href: "/dashboard", label: "Home", visible: () => true },
  {
    href: "/dashboard/members",
    label: "Members",
    visible: (r) => canManageMembers(r),
  },
  {
    href: "/dashboard/members/paper-entry",
    label: "Paper registration",
    // Sub Admin is single-parish only. Keep their links even if layout forgot to
    // pass singleParish (that is what hid this menu after the free-numbers copy).
    visible: (r, _isSunday, singleParish) =>
      canEnterPaperMembers(r) && (singleParish || hasRole(r, "sub_admin")),
  },
  {
    href: "/dashboard/members/paper-members",
    label: "Paper members",
    visible: (r, _isSunday, singleParish) =>
      canEnterPaperMembers(r) && (singleParish || hasRole(r, "sub_admin")),
  },
  {
    href: "/dashboard/members/unregistered-seeds",
    label: "Uploaded but not registered",
    // Sub Admin does not get the Members screen. Show this list from the role
    // itself so a client bundle built without single-parish mode still exposes it.
    visible: (r) => canEnterPaperMembers(r) && !canManageMembers(r),
  },
  {
    href: "/dashboard/members/pending-registrations",
    label: "Pending registrations",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/members/free-offering-numbers",
    label: "Free offering numbers",
    visible: (r, _isSunday, singleParish) => singleParish && isAdmin(r),
  },
  {
    href: "/dashboard/members/pledges-2027",
    label: "2027 pledges",
    // Parish-wide campaign list — keep on both the cloud (multi-parish) app
    // and the on-prem parish. Do not gate on singleParish.
    visible: (r) => canViewCampaignPledgesNav(r),
  },
  {
    href: "/dashboard/pledges/chairs",
    label: "Chair pledges (Viti)",
    visible: (r, _isSunday, singleParish) => !singleParish && canViewChairPledgesNav(r),
  },
  {
    href: "/dashboard/offerings",
    label: "Offerings",
    visible: (r, isSunday) => {
      if (isSundayOfferingClerk(r) && !isSunday) return false;
      return canManageOfferings(r);
    },
  },
  {
    href: "/dashboard/my-offerings",
    label: "My offerings",
    visible: () => true,
  },
  {
    href: "/dashboard/my-profile",
    label: "My profile report",
    visible: () => true,
  },
  {
    href: "/dashboard/change-password",
    label: "Change password",
    visible: () => true,
  },
  {
    href: "/dashboard/travel-certificates",
    label: "Travel certificates",
    visible: (r) => canManageTravelCertificates(r) || hasRole(r, "member"),
  },
  {
    href: "/dashboard/offerings/reports",
    label: "Offering reports",
    visible: (r) => canViewOfferingReportsNav(r),
  },
  {
    href: "/dashboard/finance/accounts",
    label: "Accounts",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/finance/fiscal-years",
    label: "Fiscal years",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/finance/budget",
    label: "Budget",
    visible: (r) => canManageCommitteeBudget(r),
  },
  {
    href: "/dashboard/finance/ledger",
    label: "Ledger",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/finance/trial-balance",
    label: "Trial balance",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/finance/income-statement",
    label: "Income statement",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/finance/balance-sheet",
    label: "Balance sheet",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/finance/cash-flow",
    label: "Cash flow",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/finance/cashbook",
    label: "Cashbook",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/finance/bank-reconciliation",
    label: "Bank reconciliation",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/finance/payroll",
    label: "Payroll",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/reports",
    label: "Reports",
    visible: (r) => canViewJumuiyaReports(r) || canViewCampaignPledgesNav(r),
  },
  {
    href: "/dashboard/settings/roles",
    label: "Roles",
    visible: (r) => canManageRoles(r),
  },
  {
    href: "/dashboard/settings/authentication",
    label: "Authentication",
    visible: (r) => canManageRoles(r),
  },
  {
    href: "/dashboard/settings/committees",
    label: "Committees",
    visible: (r) => canManageRoles(r),
  },
  {
    href: "/dashboard/settings/jumuiya",
    label: "Jumuiya",
    visible: (r) => canManageRoles(r),
  },
  {
    href: "/dashboard/settings/sms",
    label: "SMS",
    visible: (r) => canManageRoles(r) || canFinance(r),
  },
  {
    href: "/dashboard/settings/whatsapp",
    label: "WhatsApp",
    visible: (r) => canManageRoles(r) || canFinance(r),
  },
];

function isActivePath(pathname: string, href: string, allHrefs: string[]) {
  if (href === "/dashboard") return pathname === href;
  if (pathname === href) return true;
  if (!pathname.startsWith(`${href}/`)) return false;
  // Prefer the more specific nav item (e.g. 2027 pledges over Members).
  return !allHrefs.some(
    (other) =>
      other !== href &&
      other.startsWith(`${href}/`) &&
      (pathname === other || pathname.startsWith(`${other}/`)),
  );
}

export function DashboardNav({
  roles,
  horizontal,
  singleParish,
}: {
  roles: AppRole[];
  horizontal?: boolean;
  /**
   * Runtime flag from the server layout (DEPLOYMENT_MODE on the VM).
   * Do not default this to false: a partial file copy that updates nav but not
   * layout would hide Paper registration on the single-parish app.
   */
  singleParish?: boolean;
}) {
  const pathname = usePathname();
  const { startNavigation } = useNavProgress();
  const isSundayInChurchTz =
    new Intl.DateTimeFormat("en-US", {
      timeZone: getChurchTimeZone(),
      weekday: "long",
    }).format(new Date()) === "Sunday";
  const isSingleParish = singleParish ?? isSingleParishDeployment();
  const visibleLinks = links.filter((l) =>
    l.visible(roles, isSundayInChurchTz, isSingleParish),
  );
  const visibleHrefs = visibleLinks.map((l) => l.href);

  return (
    <nav
      className={cn(
        "flex gap-1 p-2",
        horizontal ? "flex-row flex-nowrap" : "flex-col",
      )}
    >
      {visibleLinks.map((l) => {
        const isWhatsapp = l.href === "/dashboard/settings/whatsapp";
        const active = isActivePath(pathname, l.href, visibleHrefs);
        return (
          <Link
            key={l.href}
            href={l.href}
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey ||
                event.button !== 0
              ) {
                return;
              }
              if (pathname === l.href) return;
              startNavigation(l.href);
            }}
            className={cn(
              "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              horizontal && "shrink-0 whitespace-nowrap",
              isWhatsapp
                ? cn(
                    whatsappNavLinkClassName,
                    active && whatsappNavLinkActiveClassName,
                  )
                : cn(
                    "hover:bg-accent hover:text-accent-foreground",
                    active && "bg-accent text-accent-foreground",
                  ),
            )}
          >
            {isWhatsapp ? <WhatsappIcon size={16} title="" /> : null}
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
