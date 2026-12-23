import { Suspense, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { lookupPurchase } from "@/app/admin/console-actions";
import { LogoutButton } from "@/components/account/LogoutButton";
import { Logo } from "@/components/brand/Logo";
import { Icon } from "@/components/icons/Icon";
import { adminCopy, adminNav, type AdminBadge, type AdminNavItem } from "@/content/admin";
import { adminDashboard } from "@/lib/server/admin-console";

type Props = {
  /** The page's href, e.g. "/admin/orders" or "/admin/users?role=driver" (marks the sidebar item as current). */
  current: string;
  /** Signed-in admin. Absent only in the loading frame (AdminLoading), which shows placeholders instead. */
  adminName?: string;
  children: ReactNode;
};

const path = (href: string) => href.split("?")[0];
const isCurrent = (item: AdminNavItem, current: string) => path(item.href) === path(current);

/** Live count of items waiting for a person (D-148). Streams in; the sidebar never waits for it. */
async function Badge({ kind }: { kind: AdminBadge }) {
  const result = await adminDashboard();
  if (!result.ok) return null;
  const { attention, pending } = result.data;
  const value = kind === "orders" ? Number(attention.needsReview) + Number(attention.transfersToCheck) : Number(pending.distributors) + Number(pending.drivers);
  if (!value) return null;
  return <span data-nav-badge={kind} className="rounded-full bg-gold-500 px-2 text-xs font-bold text-forest-950 lining-nums">{value}<span className="sr-only"> waiting</span></span>;
}

/** Orders needing review plus bank transfers to check, as the header bell (links to the review list). */
async function Attention() {
  const result = await adminDashboard();
  const value = result.ok ? Number(result.data.attention.needsReview) + Number(result.data.attention.transfersToCheck) : 0;
  return (
    <Link href="/admin/orders?review=1" title="Orders needing attention" className="relative flex size-11 items-center justify-center rounded-button text-forest-850 focus-ring">
      <Icon name="bell" className="size-6" />
      {value > 0 && <span aria-hidden="true" className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-gold-700 text-[0.7rem] font-bold text-white">{value > 9 ? "9+" : value}</span>}
      <span className="sr-only">{value} orders needing attention</span>
    </Link>
  );
}

/**
 * Admin layout (D-128 design, live data D-148): forest sidebar with the waterfall artwork, header with greeting,
 * purchase search, attention bell, account and sign-out. Server Component; every link is a real console page.
 */
export function AdminShell({ current, adminName, children }: Props) {
  const initials = adminName ? adminName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() : "";
  return (
    <div data-admin-console className="flex min-h-screen bg-ivory-50 text-ink-900">
      <aside aria-label="Admin navigation" className="isolate hidden w-56 shrink-0 flex-col overflow-hidden bg-forest-950 text-on-dark md:sticky md:top-0 md:flex md:h-screen lg:w-64">
        {/* Own absolute layer: next/image `fill` needs a relative/absolute parent, and the sidebar itself is sticky (D-129). */}
        <div aria-hidden="true" className="absolute inset-0 -z-10">
          <Image src="/images/herob/waterfall-bg.webp" alt="" fill loading="eager" sizes="256px" className="object-cover object-[70%_100%] opacity-90" />
          <div className="absolute inset-0 bg-linear-to-b from-forest-950 from-55% via-forest-950/80 to-forest-950/10" />
        </div>
        <div className="flex flex-col items-center px-6 pt-6 pb-4">
          <Link href="/admin" aria-label="Rock Tama admin dashboard" className="focus-ring-dark"><Logo variant="footer" className="h-16 lg:h-20" eager /></Link>
          <p className="mt-3 flex w-full items-center gap-3 text-xs font-semibold uppercase tracking-eyebrow text-gold-500"><span aria-hidden="true" className="h-px flex-1 bg-gold-500/70" />{adminCopy.portal}<span aria-hidden="true" className="h-px flex-1 bg-gold-500/70" /></p>
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          <ul className="space-y-1">
            {adminNav.map((item) => {
              const active = isCurrent(item, current);
              return (
                <li key={item.href}>
                  <Link href={item.href} aria-current={active && current === item.href ? "page" : undefined}
                    className={`flex min-h-12 items-center gap-3 rounded-button px-4 focus-ring-dark ${active ? "bg-gold-gradient font-semibold text-forest-950 shadow-card" : "text-on-dark/90 transition-colors hover:bg-forest-850/80"}`}>
                    <Icon name={item.icon} className="size-6 shrink-0" />
                    <span className="flex-1">{item.label}</span>
                    {item.badge && adminName && <Suspense fallback={null}><Badge kind={item.badge} /></Suspense>}
                  </Link>
                  {item.children && (
                    <ul className="mt-1 ml-7 space-y-0.5 border-l border-gold-500/40 pl-3 text-sm">
                      {item.children.map((child) => (
                        <li key={child.href}>
                          <Link href={child.href} aria-current={current === child.href ? "page" : undefined}
                            className="flex min-h-10 items-center rounded-button px-3 text-on-dark/85 transition-colors hover:bg-forest-850/80 focus-ring-dark aria-[current=page]:bg-forest-850 aria-[current=page]:font-semibold aria-[current=page]:text-gold-500">
                            {child.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative isolate overflow-hidden border-b border-line-card bg-cream-200/60">
          <Image src="/images/origin/origin-landscape.webp" alt="" aria-hidden="true" fill loading="eager" sizes="(min-width: 768px) 75vw, 100vw" className="-z-20 object-cover object-[70%_40%]" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-ivory-50 from-45% via-ivory-50/85 to-ivory-50/20" />
          <div className="flex flex-wrap items-start justify-between gap-4 px-4 py-5 sm:px-8">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-eyebrow text-gold-700 sm:text-sm">{adminCopy.welcome}</p>
              <p className="font-serif text-3xl font-bold text-forest-850 sm:text-4xl">
                {adminName ?? <span aria-hidden="true" className="inline-block h-9 w-56 rounded bg-cream-200 align-middle motion-safe:animate-pulse" />}
              </p>
              <p className="mt-1 max-w-xl font-serif text-base italic text-ink-700 sm:text-lg">{adminCopy.subtitle}</p>
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap sm:gap-3">
              <form action={lookupPurchase} role="search" aria-label="Find a purchase" className="order-last flex min-w-0 basis-full items-center rounded-button border border-forest-850/30 bg-ivory-50/90 sm:order-none sm:w-72 sm:flex-none sm:basis-auto">
                <label htmlFor="admin-search" className="sr-only">{adminCopy.search}</label>
                <input id="admin-search" name="q" required minLength={3} maxLength={120} placeholder="Order, receipt or payment ref" className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-sm" />
                <button type="submit" className="flex size-11 shrink-0 cursor-pointer items-center justify-center text-forest-850 focus-ring"><Icon name="search" className="size-5" /><span className="sr-only">Search</span></button>
              </form>
              {adminName ? (
                <>
                  <Suspense fallback={<span className="size-11" />}><Attention /></Suspense>
                  <span title={adminName} data-admin-account className="flex size-11 shrink-0 items-center justify-center rounded-full bg-forest-850 font-semibold text-on-dark">{initials || "RT"}<span className="sr-only">Signed in as {adminName}</span></span>
                  <LogoutButton wrapperClassName="shrink-0" className="flex min-h-11 cursor-pointer items-center gap-2 rounded-button border border-forest-850/30 bg-ivory-50/80 px-3 text-sm font-semibold text-forest-850 focus-ring disabled:opacity-70" />
                </>
              ) : <span aria-hidden="true" className="size-11 shrink-0 rounded-full bg-cream-200 motion-safe:animate-pulse" />}
            </div>
          </div>
        </header>
        {/* Phones (below md): the sidebar is hidden, so the same navigation as a scrollable strip. */}
        <nav aria-label="Admin navigation (compact)" className="relative overflow-x-auto border-b border-line-card bg-forest-950 md:hidden">
          <ul className="flex gap-1 px-3 py-2 text-sm whitespace-nowrap text-on-dark">
            {adminNav.flatMap((item) => [{ ...item, child: false }, ...(item.children ?? []).map((c) => ({ ...c, icon: item.icon, badge: undefined, child: true }))]).map((item) => {
              const active = item.child ? current === item.href : isCurrent(item as AdminNavItem, current) && !adminNav.some((n) => n.children?.some((c) => c.href === current));
              return (
                <li key={item.href}>
                  <Link href={item.href} aria-current={active ? "page" : undefined}
                    className={`flex min-h-11 items-center gap-2 rounded-button px-3 focus-ring-dark ${active ? "bg-gold-gradient font-semibold text-forest-950" : "text-on-dark/85"}`}>
                    {!item.child && <Icon name={item.icon} className="size-5" />}{item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <main id="main" className="flex-1 px-4 py-6 sm:px-8">{children}</main>
      </div>
    </div>
  );
}
