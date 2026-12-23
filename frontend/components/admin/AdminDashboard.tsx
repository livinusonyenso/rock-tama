import Image from "next/image";
import Link from "next/link";
import { ChannelDonut } from "@/components/admin/ChannelDonut";
import { SalesChart } from "@/components/admin/SalesChart";
import { ApiError, money, OrderLink, when } from "@/components/admin/console-ui";
import { count } from "@/components/admin/format";
import { Icon } from "@/components/icons/Icon";
import { adminChannels, adminProductImages } from "@/content/admin";
import { adminDashboard } from "@/lib/server/admin-console";
import { commerceCall, type AdminPayment, type FinanceSummary, type Logistics, type OrderStatus, type Paged } from "@/lib/server/commerce-api";
import type { IconName } from "@/types/content";

const card = "min-w-0 rounded-card border border-line-card bg-white/70 p-5 shadow-card";
const n = Number;
/** Change vs the previous period, one decimal; null when there is nothing to compare with (never invented). */
const change = (current: number, previous: number) => (previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null);
const dayLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const placed = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

const statusStyle = (status: OrderStatus) =>
  status === "delivered" ? "bg-forest-850 text-on-dark"
    : status === "cancelled" ? "bg-error/15 text-error"
      : ["driver_assigned", "picking_up", "out_for_delivery"].includes(status) ? "bg-forest-850/10 text-forest-850"
        : "bg-gold-500/20 text-gold-800";

type Kpi = { id: string; label: string; icon: IconName; value: string; suffix?: string; delta?: number | null; note: string; href?: string };

function KpiCard({ kpi }: { kpi: Kpi }) {
  const up = (kpi.delta ?? 0) >= 0;
  const body = (
    <>
      <p className="flex items-center gap-2 text-sm font-semibold text-ink-900"><Icon name={kpi.icon} className="size-7 text-gold-700" />{kpi.label}</p>
      <p className="mt-3 font-serif text-3xl font-bold whitespace-nowrap text-forest-850 lining-nums xl:text-2xl 2xl:text-3xl">{kpi.value}{kpi.suffix && <span className="ml-1 text-xl">{kpi.suffix}</span>}</p>
      {kpi.delta != null && (
        <p className={`mt-1 flex items-center gap-1 text-sm font-semibold ${up ? "text-forest-850" : "text-error"}`}><Icon name={up ? "trending-up" : "trending-down"} className="size-4" />{up ? "+" : ""}{kpi.delta}%<span className="sr-only">{up ? " increase" : " decrease"}</span></p>
      )}
      <p className="text-xs text-ink-700">{kpi.note}</p>
    </>
  );
  return <li data-kpi={kpi.id} className={card}>{kpi.href ? <Link href={kpi.href} className="block rounded-button focus-ring">{body}</Link> : body}</li>;
}

/**
 * Admin dashboard (D-128 design, live data D-148): the last 30 days from the order API, what needs a person, and
 * logistics. Test-gateway payments and cancelled orders are never counted as sales. Server Component.
 */
export async function AdminDashboard() {
  const [dashboard, finance, logistics, transfers] = await Promise.all([
    adminDashboard(),
    commerceCall<FinanceSummary>("/admin/finance/summary"),
    commerceCall<Logistics>("/admin/logistics"),
    commerceCall<Paged<AdminPayment>>("/admin/payments?provider=bank_transfer&status=pending&pageSize=10"),
  ]);
  if (!dashboard.ok) return <div data-admin-dashboard><h1 className="mb-4 font-serif text-3xl font-bold text-forest-850">Business Overview</h1><ApiError message={dashboard.error.message} /></div>;
  const d = dashboard.data;
  const comparison = `vs. previous ${d.days} days`;
  const sales = n(d.sales.kobo) / 100;
  const orders = n(d.orders.count);
  const delta = { sales: change(n(d.sales.kobo), n(d.sales.previousKobo)), orders: change(orders, n(d.orders.previous)) };
  const first = d.daily[0]?.date, last = d.daily.at(-1)?.date;
  const range = first && last ? `${dayLabel.format(new Date(first))} – ${dayLabel.format(new Date(last))}` : "";
  const kpis: Kpi[] = [
    { id: "sales", label: "Total Sales", icon: "coins", value: money(d.sales.kobo), delta: delta.sales, note: delta.sales === null ? `verified payments, last ${d.days} days` : comparison },
    { id: "orders", label: "Total Orders", icon: "shopping-cart", value: count(orders), delta: delta.orders, note: delta.orders === null ? `paid orders, last ${d.days} days` : comparison, href: "/admin/orders" },
    { id: "wholesale", label: "Wholesale Approvals", icon: "handshake", value: count(n(d.pending.distributors)), note: "distributors waiting for approval", href: "/admin/users?role=distributor" },
    { id: "inventory", label: "Inventory Stock", icon: "boxes", value: count(n(d.inventory.availableUnits)), suffix: "units", note: "available at distributors" },
    { id: "customers", label: "Customers", icon: "users", value: count(n(d.customers.total)), delta: change(n(d.customers.new), n(d.customers.previousNew)), note: `${count(n(d.customers.new))} new in ${d.days} days`, href: "/admin/users?role=customer" },
  ];
  const channels = d.channels.map((c) => ({ id: c.channel, label: adminChannels[c.channel].label, color: adminChannels[c.channel].color, orders: n(c.orders) }));
  const submitted = transfers.ok ? transfers.data.items.filter((p) => p.transfer_submitted_at) : [];
  const recon = finance.ok ? finance.data.reconciliation : null;
  const problems = recon ? n(recon.amountMismatches) + n(recon.progressedWithoutPayment) + n(recon.paidWithoutReceipt) : 0;

  return (
    <div data-admin-dashboard className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-3xl font-bold text-forest-850">Business Overview</h1>
        <p className="flex items-center gap-2 rounded-button border border-line-card bg-white/70 px-4 py-2 text-sm"><Icon name="calendar" className="size-5 text-forest-850" /><span className="font-semibold">Last {d.days} days</span>{range && <span className="text-ink-700">({range})</span>}</p>
      </div>

      {problems > 0 && (
        <p role="alert" data-reconciliation-alert className="flex items-center gap-2 rounded-button border border-error/50 bg-white px-4 py-3 text-sm text-error">
          <Icon name="triangle-alert" className="size-5 shrink-0" />{problems} reconciliation {problems === 1 ? "problem" : "problems"} between payments, orders and receipts. <Link href="/admin/finance" className="font-semibold underline">Open finance</Link>
        </p>
      )}

      <section aria-labelledby="money-heading">
        <h2 id="money-heading" className="sr-only">Key figures, last {d.days} days</h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">{kpis.map((k) => <KpiCard key={k.id} kpi={k} />)}</ul>
        <p className="mt-2 text-xs text-ink-700">Sales count verified payments only; test-gateway payments and cancelled orders are excluded.{finance.ok && n(finance.data.payments.testCollectedKobo) > 0 && ` Test gateway (no real money): ${money(finance.data.payments.testCollectedKobo)}.`}</p>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-labelledby="sales-heading" className={card}>
          <SalesChart labels={d.daily.map((day) => dayLabel.format(new Date(day.date)))} sales={d.daily.map((day) => n(day.salesKobo) / 100)} orders={d.daily.map((day) => n(day.orders))} change={delta} comparison={comparison} />
          {sales === 0 && <p className="mt-2 text-sm text-ink-700">No verified sales in this period yet.</p>}
        </section>
        <section aria-labelledby="channel-heading" className={card}>
          <h2 id="channel-heading" className="mb-4 font-serif text-2xl font-bold text-forest-850">Orders by Channel</h2>
          {channels.length === 0 ? <p className="text-sm text-ink-700">No paid orders in the last {d.days} days.</p> : <ChannelDonut channels={channels} />}
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-5">
          <section aria-labelledby="orders-heading" className={card}>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><h2 id="orders-heading" className="font-serif text-2xl font-bold text-forest-850">Recent Orders</h2><Link href="/admin/orders" className="inline-flex min-h-11 items-center text-sm font-semibold text-gold-700 underline">View all orders</Link></div>
            {d.recentOrders.length === 0 ? <p className="mt-3 text-sm text-ink-700">No orders yet.</p> : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-144 text-left text-sm">
                  <thead><tr className="bg-cream-200 text-ink-900"><th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap">Order No.</th><th scope="col" className="px-3 py-2 font-semibold">Customer</th><th scope="col" className="px-3 py-2 font-semibold">Placed</th><th scope="col" className="px-3 py-2 text-right font-semibold">Total</th><th scope="col" className="px-3 py-2 font-semibold">Status</th></tr></thead>
                  <tbody>
                    {d.recentOrders.map((o) => (
                      <tr key={o.orderNumber} data-order={o.orderNumber} className="border-b border-line-card last:border-0">
                        <td className="px-3 py-2.5 whitespace-nowrap"><OrderLink number={o.orderNumber} /></td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{o.customerName}<span className="block text-xs text-ink-700">{o.deliveryCity}, {o.deliveryState}</span></td>
                        <td className="px-3 py-2.5 whitespace-nowrap" title={when(o.createdAt)}>{placed.format(new Date(o.createdAt))}</td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap lining-nums">{money(o.totalKobo)}</td>
                        <td className="px-3 py-2.5"><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${statusStyle(o.status)}`}>{o.statusLabel}</span>{o.needsReview && <span className="block text-xs font-semibold text-error">Needs review</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <section aria-labelledby="transfers-heading" className={card}>
              <h2 id="transfers-heading" className="font-serif text-xl font-bold text-forest-850">Bank transfers to check ({submitted.length})</h2>
              {!transfers.ok ? <ApiError message={transfers.error.message} /> : submitted.length === 0 ? <p className="mt-2 text-sm text-ink-700">None waiting.</p> : (
                <ul className="mt-2 divide-y divide-line-card text-sm">{submitted.map((p) => <li key={p.reference} className="flex flex-wrap justify-between gap-2 py-2"><OrderLink number={p.order_number} /><span>{money(p.amount_kobo)} · sent {when(p.transfer_submitted_at)}</span></li>)}</ul>
              )}
            </section>
            <section aria-labelledby="review-heading" className={card}>
              <h2 id="review-heading" className="font-serif text-xl font-bold text-forest-850">Orders needing review ({n(d.attention.needsReview)})</h2>
              {n(d.attention.needsReview) === 0 ? <p className="mt-2 text-sm text-ink-700">Nothing flagged.</p> : <Link href="/admin/orders?review=1" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-gold-700 underline">Open the review list</Link>}
            </section>
          </div>

          <section aria-labelledby="actions-heading" className="relative isolate min-w-0 overflow-hidden rounded-card bg-forest-850 p-5 text-on-dark">
            <Image src="/images/herob/waterfall-bg.webp" alt="" aria-hidden="true" fill sizes="(min-width: 1280px) 60vw, 100vw" className="-z-20 object-cover object-[50%_80%] opacity-35" />
            <h2 id="actions-heading" className="font-serif text-2xl font-bold">Quick Actions</h2>
            <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              {([
                ["Find an order", "search", "/admin/orders"],
                ["Check transfers", "credit-card", "/admin/payments?provider=bank_transfer&status=pending"],
                ["Approve wholesalers", "handshake", "/admin/users?role=distributor&status=pending"],
                ["Prices & products", "package", "/admin/settings"],
              ] as const).map(([label, icon, href]) => (
                <li key={label}><Link href={href} className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-button border border-gold-500 bg-forest-950/40 p-3 text-center text-sm font-semibold transition-colors hover:bg-forest-950/70 focus-ring-dark"><Icon name={icon} className="size-7 text-gold-500" />{label}</Link></li>
              ))}
            </ul>
          </section>
        </div>

        <div className="grid min-w-0 content-start gap-5">
          <section aria-labelledby="stock-heading" className={card}>
            <h2 id="stock-heading" className="font-serif text-2xl font-bold text-forest-850">Low-Stock Alerts</h2>
            {d.lowStock.length === 0 ? <p className="mt-3 text-sm text-ink-700">No distributor is at or below its low-stock level.</p> : (
              <ul className="mt-3 divide-y divide-line-card">
                {d.lowStock.map((s) => (
                  <li key={s.businessName + s.productName + s.productDetail} data-low-stock className="flex items-center gap-3 py-2.5 text-sm"><Icon name="triangle-alert" className="size-5 shrink-0 text-error" /><span className="flex-1">{s.productName} <span className="text-ink-700">({s.productDetail})</span><span className="block text-xs text-ink-700">{s.businessName}</span></span><span className="rounded-full bg-error/10 px-2 py-0.5 font-semibold whitespace-nowrap text-error lining-nums">{count(n(s.units))} left<span className="sr-only"> (low stock, alert at {s.threshold})</span></span></li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="top-heading" className={card}>
            <h2 id="top-heading" className="font-serif text-2xl font-bold text-forest-850">Top-Selling Products</h2>
            {d.topProducts.length === 0 ? <p className="mt-3 text-sm text-ink-700">No paid orders in the last {d.days} days.</p> : (
              <ol className="mt-3 divide-y divide-line-card">
                {d.topProducts.map((p, i) => {
                  const image = adminProductImages[p.productId] ?? p.imagePath;
                  return (
                    <li key={p.productId} data-top-product={p.productId} className="flex items-center gap-3 py-3 text-sm">
                      <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gold-gradient font-bold text-forest-950">{i + 1}</span>
                      {image ? <Image src={image} alt="" width={56} height={56} className="size-14 shrink-0 object-contain" /> : <Icon name="package" className="size-14 shrink-0 p-3 text-forest-850" />}
                      <span className="flex-1"><span className="block font-semibold">{p.name}</span><span className="text-ink-700">{p.detail} · {count(n(p.units))} sold</span></span>
                      <span className="font-serif text-lg font-bold text-forest-850 lining-nums">{money(p.revenueKobo)}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
          {!logistics.ok ? <ApiError message={logistics.error.message} /> : (
            <section aria-labelledby="logistics-heading" className={card}>
              <h2 id="logistics-heading" className="font-serif text-2xl font-bold text-forest-850">Logistics Now</h2>
              <dl className="mt-3 grid grid-cols-3 gap-3 text-center">
                {([
                  ["Drivers available", logistics.data.drivers.filter((x) => x.availability === "available").length, false],
                  ["In delivery", logistics.data.active.length, false],
                  ["Waiting for a driver", logistics.data.queue.length, logistics.data.queue.length > 0],
                ] as const).map(([label, value, alert]) => (
                  <div key={label} className="rounded-button bg-cream-200/60 p-3"><dt className="text-xs text-ink-700">{label}</dt><dd className={`font-serif text-2xl font-bold ${alert ? "text-error" : "text-forest-850"}`}>{value}</dd></div>
                ))}
              </dl>
              <Link href="/admin/logistics" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-gold-700 underline">Open logistics</Link>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
