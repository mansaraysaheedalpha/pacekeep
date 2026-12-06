"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Briefcase,
  Home,
  Sun,
  ListChecks,
  Megaphone,
  HelpCircle,
  Settings,
} from "lucide-react";
import { cn } from "@/lib/utils";

// Phone-first bottom tab bar. Mounted once in the root layout; the
// component itself decides whether to render based on the route, so we
// don't need a separate authed-layout wrapper. The tab set depends on
// which tool the user is in (see tabsFor below):
//
//   Projects & Targets — Today · Projects · My tasks · Progress · Settings
//   Sales CRM and Marketing share a tab set with Today and Settings.
//
// "Today" returns to the Today screen at "/" (which also holds the tool
// cards), where the bar is hidden.
//
// Heights are tuned for a 44px minimum tap target with comfortable
// vertical padding; safe-area-inset is added so the bar clears the
// home indicator on iPhone X+.

type Tab = {
  href: string;
  label: string;
  icon: typeof Home;
  match: (p: string) => boolean;
};

// The first tab returns to Today and the tool picker.
const TOOLS_TAB: Tab = {
  href: "/",
  label: "Today",
  icon: Sun,
  match: (p) => p === "/",
};

const SETTINGS_TAB: Tab = {
  href: "/settings",
  label: "Settings",
  icon: Settings,
  // Exact /settings and nested settings pages, except team detail
  // (which belongs to the projects home conceptually).
  match: (p) =>
    (p === "/settings" || p.startsWith("/settings/")) &&
    !p.startsWith("/settings/teams/"),
};

// The onboarding Guide: in both tab sets so help is one tap away.
const GUIDE_TAB: Tab = {
  href: "/guide",
  label: "Guide",
  icon: HelpCircle,
  match: (p) => p === "/guide",
};

const PROJECT_TABS: Tab[] = [
  TOOLS_TAB,
  {
    href: "/projects",
    label: "Projects",
    icon: Home,
    // Highlight when on the projects home OR drilled into a team's
    // detail page, since team-detail is reached from the team list.
    match: (p) => p === "/projects" || p.startsWith("/settings/teams/"),
  },
  {
    href: "/my-tasks",
    label: "My tasks",
    icon: ListChecks,
    match: (p) => p === "/my-tasks" || p.startsWith("/my-tasks/"),
  },
  {
    href: "/progress",
    label: "Progress",
    icon: BarChart3,
    match: (p) => p === "/progress" || p.startsWith("/progress/"),
  },
  GUIDE_TAB,
  SETTINGS_TAB,
];

const SALES_TABS: Tab[] = [
  TOOLS_TAB,
  {
    href: "/crm",
    label: "Pipeline",
    icon: Briefcase,
    match: (p) => p === "/crm",
  },
  {
    href: "/marketing",
    label: "Marketing",
    icon: Megaphone,
    match: (p) => p === "/marketing" || p.startsWith("/marketing/"),
  },
  GUIDE_TAB,
  SETTINGS_TAB,
];

function tabsFor(pathname: string): Tab[] {
  return pathname === "/crm" || pathname.startsWith("/crm/") ||
    pathname === "/marketing" || pathname.startsWith("/marketing/")
    ? SALES_TABS
    : PROJECT_TABS;
}

// Routes that suppress the bottom nav entirely. Auth pages obviously,
// and full-screen modal-like pages (offline shell, target/plan detail
// where the back-arrow header is the primary nav).
function shouldHide(pathname: string): boolean {
  // The Today screen has its own header and the tool cards; no tab bar.
  if (pathname === "/") return true;
  if (pathname.startsWith("/signin")) return true;
  if (pathname.startsWith("/signup")) return true;
  if (pathname.startsWith("/reset-password")) return true;
  if (pathname.startsWith("/offline")) return true;
  // The Guide is a full-screen chat with its own back button.
  if (pathname === "/guide") return true;
  if (pathname.startsWith("/p/")) return true;
  // Detail pages have their own back-arrow + kebab chrome and benefit
  // from extra vertical space; the bottom nav competes with their
  // sticky action bars on small screens.
  if (pathname.startsWith("/targets/")) return true;
  if (pathname.startsWith("/tasks/")) return true;
  if (pathname.startsWith("/crm/")) return true;
  if (pathname.startsWith("/plans/") && pathname !== "/plans") return true;
  return false;
}

export function BottomNav() {
  const pathname = usePathname() ?? "/";
  const hidden = shouldHide(pathname);

  // Toggle a root-level data attribute so the global `main { padding-bottom }`
  // rule (in globals.css) reserves space for the bar only on routes where
  // it actually renders. Cleanup runs when the user navigates to a hidden
  // route so the attribute disappears.
  useEffect(() => {
    if (hidden) {
      delete document.documentElement.dataset.bottomNav;
      return;
    }
    document.documentElement.dataset.bottomNav = "true";
    return () => {
      delete document.documentElement.dataset.bottomNav;
    };
  }, [hidden]);

  if (hidden) return null;

  return (
    <nav
      aria-label="Primary"
      // Fixed (not sticky) because individual screens use min-h-screen on
      // their <main> — a sticky tab bar gets pushed past the viewport.
      // Each authed screen adds `pb-[var(--bottom-nav-h)]` (or the bare
      // `pb-20` shorthand) so its scroll content clears the bar.
      className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <ul className="mx-auto flex max-w-screen-sm items-stretch">
        {tabsFor(pathname).map((tab) => {
          const Icon = tab.icon;
          const active = tab.match(pathname);
          return (
            <li key={tab.href} className="flex-1">
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-14 flex-col items-center justify-center gap-0.5 text-xs",
                  active
                    ? "text-[#2E7D45] font-semibold"
                    : "text-gray-500 hover:text-gray-700",
                )}
              >
                <Icon
                  className={cn("h-5 w-5", active ? "" : "text-gray-400")}
                  aria-hidden
                />
                <span>{tab.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
