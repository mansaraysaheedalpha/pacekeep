"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ListChecks, Users, Settings } from "lucide-react";
import { cn } from "@/lib/utils";

// Phone-first bottom tab bar. Mounted once in the root layout; the
// component itself decides whether to render based on the route, so we
// don't need a separate authed-layout wrapper. The four tabs match the
// v2 mental model:
//
//   Home       — current workspace landing (first-run team-CTA or
//                the current-plan screen for established workspaces)
//   My tasks   — cross-target list of work assigned to the viewer
//   Teams      — the team list; tap to drill into a team
//   Settings   — workspace settings (includes join codes, locale,
//                notifications, members, archived teams)
//
// Heights are tuned for a 44px minimum tap target with comfortable
// vertical padding; safe-area-inset is added so the bar clears the
// home indicator on iPhone X+.

const TABS = [
  { href: "/", label: "Home", icon: Home, match: (p: string) => p === "/" },
  {
    href: "/my-tasks",
    label: "My tasks",
    icon: ListChecks,
    match: (p: string) => p === "/my-tasks" || p.startsWith("/my-tasks/"),
  },
  {
    href: "/teams",
    label: "Teams",
    icon: Users,
    // Highlight Teams when the user is on the team list OR drilled into
    // a team detail page (which lives under /settings/teams/<id> for
    // historical reasons — surface continuity matters more than the URL).
    match: (p: string) =>
      p === "/teams" ||
      p.startsWith("/teams/") ||
      p.startsWith("/settings/teams/"),
  },
  {
    href: "/settings",
    label: "Settings",
    icon: Settings,
    // Exact /settings (and nested settings pages that aren't team detail).
    match: (p: string) =>
      (p === "/settings" || p.startsWith("/settings/")) &&
      !p.startsWith("/settings/teams/"),
  },
] as const;

// Routes that suppress the bottom nav entirely. Auth pages obviously,
// and full-screen modal-like pages (offline shell, target/plan detail
// where the back-arrow header is the primary nav).
function shouldHide(pathname: string): boolean {
  if (pathname.startsWith("/signin")) return true;
  if (pathname.startsWith("/signup")) return true;
  if (pathname.startsWith("/reset-password")) return true;
  if (pathname.startsWith("/offline")) return true;
  // Detail pages have their own back-arrow + kebab chrome and benefit
  // from extra vertical space; the bottom nav competes with their
  // sticky action bars on small screens.
  if (pathname.startsWith("/targets/")) return true;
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
        {TABS.map((tab) => {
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
