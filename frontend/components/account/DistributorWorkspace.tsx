import Link from "next/link";
import { Icon } from "@/components/icons/Icon";
import { routes } from "@/content/routes";
import { commerceCall, naira, type DistributorDashboard, type DistributorOrderSummary } from "@/lib/server/commerce-api";
import styles from "./dashboard.module.css";

/** Order list rows shared by the distributor overview and orders page (D-145). Server Component. */
export function DistributorOrderRows({ orders }: { orders: DistributorOrderSummary[] }) {
  if (orders.length === 0) return <p className="p-5 text-sm text-ink-700">No orders yet.</p>;
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
  return (
    <ul data-distributor-orders className="divide-y divide-line-card">
      {orders.map((order) => (
        <li key={order.orderNumber}>
          <Link href={`${routes.accountDashboardOrders.path}/${order.orderNumber}`} className="focus-ring grid gap-1 p-4 hover:bg-cream-200 sm:grid-cols-[1fr_auto] sm:items-center">
            <span className="min-w-0">
              <span className="block font-mono text-sm font-semibold">{order.orderNumber}</span>
              <span className="block text-sm text-ink-700">{order.customerName} · {order.deliveryCity}, {order.deliveryState} · {date.format(new Date(order.createdAt))}</span>
            </span>
            <span className="text-sm sm:text-right">
              <span className="block font-semibold">{naira(order.totalKobo)}</span>
              <span data-status={order.status} className="text-ink-700">{order.statusLabel}{order.needsReview ? " · needs review" : ""}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Approved distributor's live figures from the commerce API (D-145). Server Component. */
export async function DistributorWorkspace() {
  const result = await commerceCall<DistributorDashboard>("/distributor/dashboard");
  if (!result.ok) return <p role="alert" className={`${styles.notice} mt-6`}>{result.error.message}</p>;
  const d = result.data;
  const count = (status: keyof DistributorDashboard["ordersByStatus"]) => Number(d.ordersByStatus[status] ?? 0);
  const toAccept = count("paid");
  const inProgress = count("processing") + count("awaiting_driver") + count("driver_assigned") + count("picking_up") + count("out_for_delivery");
  const low = d.inventory.filter((item) => item.low);
  const stats: [string, string][] = [
    ["Waiting for you to accept", String(toAccept)],
    ["In progress", String(inProgress)],
    ["Delivered", String(count("delivered"))],
    ["Sales this month", naira(Number(d.sales.revenueThisMonthKobo))],
    ["Sales to date", naira(Number(d.sales.revenueKobo))],
    ["Pending settlement", naira(Number(d.pendingSettlementKobo))],
  ];
  return (
    <div data-distributor-workspace className="mt-6 grid gap-6">
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map(([label, value]) => (
          <div key={label} className={styles.stat}><dt className="text-sm text-ink-700">{label}</dt><dd className="col-span-2 font-serif text-2xl font-bold text-forest-heading">{value}</dd></div>
        ))}
      </dl>
      {low.length > 0 && (
        <p data-low-stock role="status" className={styles.notice}>
          <Icon name="triangle-alert" className="size-5 shrink-0 text-gold-700" />
          <span>Low stock: {low.map((item) => `${item.name} (${item.detail}), ${item.free} free`).join("; ")}. <Link href={routes.accountDashboardStock.path} className="font-semibold text-gold-700 underline">Update stock</Link></span>
        </p>
      )}
      {d.inventory.length === 0 && (
        <p className={styles.notice}><Icon name="boxes" className="size-5 shrink-0 text-gold-700" /><span>You have no stock listed, so customers cannot order from you yet. <Link href={routes.accountDashboardStock.path} className="font-semibold text-gold-700 underline">Add stock</Link></span></p>
      )}
      <section aria-labelledby="recent-orders-heading" className={styles.card}>
        <div className="flex items-center justify-between gap-3 border-b border-line-card p-4">
          <h2 id="recent-orders-heading" className="font-serif text-xl font-bold text-forest-heading">Recent orders</h2>
          <Link href={routes.accountDashboardOrders.path} className="text-sm font-semibold text-gold-700 underline underline-offset-4">All orders</Link>
        </div>
        <DistributorOrderRows orders={d.recentOrders} />
      </section>
      <p className="text-sm text-ink-700">
        Deliveries completed: {Number(d.deliveryPerformance.delivered)}
        {d.deliveryPerformance.averageMinutesFromAssignment !== null && ` · average ${d.deliveryPerformance.averageMinutesFromAssignment} min from driver assignment`}
        {` · your own drivers: ${Number(d.ownDrivers)}`}
      </p>
    </div>
  );
}
