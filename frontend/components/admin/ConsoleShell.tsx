import Link from "next/link";
import type { ReactNode } from "react";
import { LogoutButton } from "@/components/account/LogoutButton";
import { Logo } from "@/components/brand/Logo";
import { Icon } from "@/components/icons/Icon";
import type { IconName } from "@/types/content";

const nav: { href: string; label: string; icon: IconName }[] = [
  { href: "/admin", label: "Overview", icon: "house" },
  { href: "/admin/orders", label: "Orders", icon: "shopping-cart" },
  { href: "/admin/payments", label: "Payments", icon: "credit-card" },
  { href: "/admin/logistics", label: "Logistics", icon: "truck" },
  { href: "/admin/users", label: "Accounts", icon: "users" },
  { href: "/admin/finance", label: "Finance", icon: "chart-column" },
  { href: "/admin/settings", label: "Settings", icon: "settings" },
];

/**
 * Live admin console layout (D-147). Server Component; every link is a real page. Without `adminName` it is the
 * loading frame (ConsoleLoading): navigation only, a placeholder where the signed-in admin and sign-out go.
 */
export function ConsoleShell({ current, adminName, children }: { current: string; adminName?: string; children: ReactNode }) {
  const link = (item: (typeof nav)[number], compact = false) => {
    const active = item.href === current;
    return (
      <Link href={item.href} aria-current={active ? "page" : undefined}
        className={`flex ${compact ? "min-h-11 px-3" : "min-h-12 px-4"} items-center gap-3 rounded-button focus-ring-dark ${active ? "bg-gold-gradient font-semibold text-forest-950" : "text-on-dark/90 hover:bg-forest-850"}`}>
        <Icon name={item.icon} className="size-5 shrink-0" />{item.label}
      </Link>
    );
  };
  return (
    <div data-admin-console className="flex min-h-screen bg-ivory-50 text-ink-900">
      <aside aria-label="Admin navigation" className="hidden w-56 shrink-0 flex-col bg-forest-950 px-3 py-6 text-on-dark md:sticky md:top-0 md:flex md:h-screen lg:w-64">
        <Link href="/admin" aria-label="Rock Tama admin console" className="mx-auto focus-ring-dark"><Logo variant="footer" className="h-16" eager /></Link>
        <p className="mt-3 text-center text-xs font-semibold uppercase tracking-eyebrow text-gold-500">Admin console</p>
        <nav className="mt-6 flex-1"><ul className="space-y-1">{nav.map((item) => <li key={item.href}>{link(item)}</li>)}</ul></nav>
        <div className="border-t border-on-dark/20 px-2 pt-3 text-sm">
          {adminName ? <><p className="truncate text-on-dark/80">{adminName}</p><LogoutButton /></> : <span aria-hidden="true" className="block h-4 w-3/4 rounded bg-on-dark/15 motion-safe:animate-pulse" />}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <nav aria-label="Admin navigation (compact)" className="relative overflow-x-auto bg-forest-950 md:hidden">
          <ul className="flex gap-1 px-3 py-2 text-sm whitespace-nowrap">{nav.map((item) => <li key={item.href}>{link(item, true)}</li>)}</ul>
        </nav>
        <main id="main" className="flex-1 px-4 py-6 sm:px-8">{children}</main>
      </div>
    </div>
  );
}
