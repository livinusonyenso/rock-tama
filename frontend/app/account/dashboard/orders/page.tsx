import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountUnavailable } from "@/components/account/AccountUnavailable";
import { DashboardPanel } from "@/components/account/DashboardPanel";
import { DemoOrders } from "@/components/account/DemoDashboardPanels";
import { DistributorOrderRows } from "@/components/account/DistributorWorkspace";
import styles from "@/components/account/dashboard.module.css";
import { Icon } from "@/components/icons/Icon";
import { routes } from "@/content/routes";
import { accountDashboardSession } from "@/lib/server/account-dashboard";
import { commerceCall, commerceEnabled, naira, type DistributorOrderSummary, type OrderSummary, type Paged } from "@/lib/server/commerce-api";
import { orderHref } from "@/lib/navigation";

export const metadata: Metadata = { title: "Orders" };

type Props = { searchParams: Promise<{ status?: string; q?: string; page?: string }> };

/** Orders for every dashboard: the customer's history, a distributor's incoming orders (D-145), or demo samples. */
export default async function OrdersPage({ searchParams }: Props) {
  const session = await accountDashboardSession();
  if (!session) return <AccountUnavailable embedded />;
  const commerce = commerceEnabled();
  if (session.kind === "distributor" && !(commerce && session.account.canAccessDistributorFeatures)) redirect(routes.accountDashboard.path);

  return (
    <DashboardPanel path={routes.accountDashboardOrders.path}>
      {session.kind === "demo" ? <DemoOrders /> : session.kind === "distributor" ? (
        <Suspense fallback={<p role="status">Loading orders…</p>}><DistributorOrders searchParams={searchParams} /></Suspense>
      ) : commerce ? (
        <Suspense fallback={<p role="status">Loading orders…</p>}><CustomerOrders /></Suspense>
      ) : (
        <section id="my-orders" className={`${styles.card} p-5 sm:p-6`} aria-labelledby="orders-heading">
          <div className="flex items-center gap-3">
            <Icon name="package" className="size-6 shrink-0 text-gold-700" />
            <h1 id="orders-heading" className="font-serif text-2xl font-bold text-forest-heading">My orders</h1>
          </div>
          <p className="mt-3 leading-relaxed text-ink-700">Your orders and their delivery status will appear here soon.</p>
          <Link href={routes.shop.path} className={`${styles.primary} mt-5 w-fit`}>Shop now</Link>
        </section>
      )}
    </DashboardPanel>
  );
}

async function CustomerOrders() {
  const result = await commerceCall<Paged<OrderSummary>>("/orders?pageSize=50");
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Africa/Lagos" });
  return (
    <section id="my-orders" className={styles.card} aria-labelledby="orders-heading">
      <h1 id="orders-heading" className="border-b border-line-card p-5 font-serif text-2xl font-bold text-forest-heading">My orders</h1>
      {!result.ok ? <p role="alert" className="p-5">{result.error.message}</p> : result.data.items.length === 0 ? (
        <div className="p-5"><p className="text-ink-700">You have no orders yet.</p><Link href={routes.shop.path} className={`${styles.primary} mt-4 w-fit`}>Shop now</Link></div>
      ) : (
        <ul data-customer-orders className="divide-y divide-line-card">
          {result.data.items.map((order) => (
            <li key={order.orderNumber}>
              <Link href={orderHref(order.orderNumber)} className="focus-ring flex flex-wrap justify-between gap-2 p-4 hover:bg-cream-200">
                <span><span className="block font-mono text-sm font-semibold">{order.orderNumber}</span><span className="text-sm text-ink-500">{date.format(new Date(order.createdAt))}</span></span>
                <span className="text-right text-sm"><span className="block font-semibold">{naira(order.totalKobo)}</span>{order.statusLabel}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const filters: [string, string][] = [["", "All"], ["paid", "To accept"], ["awaiting_driver", "Awaiting driver"], ["out_for_delivery", "Out for delivery"], ["delivered", "Delivered"], ["cancelled", "Cancelled"]];

async function DistributorOrders({ searchParams }: Props) {
  const { status = "", q = "", page = "1" } = await searchParams;
  const query = new URLSearchParams({ pageSize: "25", page: /^\d{1,4}$/.test(page) ? page : "1" });
  if (filters.some(([value]) => value === status) && status) query.set("status", status);
  if (q.trim()) query.set("q", q.trim().slice(0, 60));
  const result = await commerceCall<Paged<DistributorOrderSummary>>(`/distributor/orders?${query}`);
  const pages = result.ok ? Math.max(1, Math.ceil(Number(result.data.total) / result.data.pageSize)) : 1;
  const current = result.ok ? result.data.page : 1;
  const link = (next: Record<string, string>) => `${routes.accountDashboardOrders.path}?${new URLSearchParams(Object.entries({ status, q, ...next }).filter(([, value]) => value))}`;
  return (
    <section aria-labelledby="orders-heading" className={styles.card}>
      <div className="grid gap-3 border-b border-line-card p-5">
        <h1 id="orders-heading" className="font-serif text-2xl font-bold text-forest-heading">Orders</h1>
        <nav aria-label="Filter orders" className="flex flex-wrap gap-2">
          {filters.map(([value, label]) => (
            <Link key={value || "all"} href={link({ status: value, page: "" })} aria-current={status === value ? "page" : undefined}
              className="focus-ring min-h-11 rounded-button border border-line-card px-3 py-2 text-sm aria-[current=page]:border-forest-850 aria-[current=page]:bg-forest-850 aria-[current=page]:text-on-dark">{label}</Link>
          ))}
        </nav>
        <form className="flex gap-2" role="search">
          {status && <input type="hidden" name="status" value={status} />}
          <label htmlFor="order-search" className="sr-only">Search by order number or customer</label>
          <input id="order-search" name="q" defaultValue={q} placeholder="Order number or customer" className="min-h-11 min-w-0 flex-1 rounded-button border border-line-card bg-white px-3" />
          <button className="focus-ring min-h-11 rounded-button border border-forest-850 px-4 text-sm font-semibold text-forest-850">Search</button>
        </form>
      </div>
      {result.ok ? <DistributorOrderRows orders={result.data.items} /> : <p role="alert" className="p-5">{result.error.message}</p>}
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between border-t border-line-card p-4 text-sm">
          {current > 1 ? <Link href={link({ page: String(current - 1) })} className="font-semibold text-gold-700 underline">Previous</Link> : <span />}
          <span>Page {current} of {pages}</span>
          {current < pages ? <Link href={link({ page: String(current + 1) })} className="font-semibold text-gold-700 underline">Next</Link> : <span />}
        </nav>
      )}
    </section>
  );
}
