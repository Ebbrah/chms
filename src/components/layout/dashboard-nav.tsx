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
  canViewOfferingReportsNav,
  canManageTravelCertificates,
  hasRole,
  isSundayOfferingClerk,
} from "@/lib/auth/permissions";
import { isSingleParishDeployment } from "@/lib/deployment";
import { getChurchTimeZone } from "@/lib/offering/church-calendar";
import { WhatsappIcon } from "@/components/whatsapp/whatsapp-icon";
import {
  whatsappNavLinkActiveClassName,
  whatsappNavLinkClassName,
} from "@/components/whatsapp/whatsapp-brand";

const links: {
  href: string;
  label: string;
  visible: (r: AppRole[], isSunday: boolean) => boolean;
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
    visible: (r) => isSingleParishDeployment() && canEnterPaperMembers(r),
  },
  {
    href: "/dashboard/members/paper-members",
    label: "Paper members",
    visible: (r) => isSingleParishDeployment() && canEnterPaperMembers(r),
  },
  {
    href: "/dashboard/members/unregistered-seeds",
    label: "Uploaded but not registered",
    visible: (r) =>
      isSingleParishDeployment() && canEnterPaperMembers(r) && !canManageMembers(r),
  },
  {
    href: "/dashboard/members/pending-registrations",
    label: "Pending registrations",
    visible: (r) => canFinance(r),
  },
  {
    href: "/dashboard/members/pledges-2027",
    label: "2027 pledges",
    visible: (r) => canViewCampaignPledgesNav(r),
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
    visible: (r) => canViewJumuiyaReports(r),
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

function isActivePath(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DashboardNav({
  roles,
  horizontal,
}: {
  roles: AppRole[];
  horizontal?: boolean;
}) {
  const pathname = usePathname();
  const isSundayInChurchTz =
    new Intl.DateTimeFormat("en-US", {
      timeZone: getChurchTimeZone(),
      weekday: "long",
    }).format(new Date()) === "Sunday";

  return (
    <nav
      className={cn(
        "flex gap-1 p-2",
        horizontal ? "flex-row flex-nowrap" : "flex-col",
      )}
    >
      {links
        .filter((l) => l.visible(roles, isSundayInChurchTz))
        .map((l) => {
          const isWhatsapp = l.href === "/dashboard/settings/whatsapp";
          const active = isActivePath(pathname, l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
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
