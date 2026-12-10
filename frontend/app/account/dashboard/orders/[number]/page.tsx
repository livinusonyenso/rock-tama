import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { AccountUnavailable } from "@/components/account/AccountUnavailable";
import { DashboardPanel } from "@/components/account/DashboardPanel";
import styles from "@/components/account/dashboard.module.css";
import { OrderTracker } from "@/components/orders/OrderTracker";
import { ActionForm } from "@/components/ui/ActionForm";
import { routes } from "@/content/routes";
import { accountDashboardSession } from "@/lib/server/account-dashboard";
import { commerceCall, commerceEnabled, isOrderNumber, naira, type DistributorOrder } from "@/lib/server/commerce-api";
import { acceptOrder, rejectOrder, requestDriver } from "../../distributor-actions";

export const metadata: Metadata = { title: "Order", robots: { index: false, follow: false } };

/** One placeholder param builds the page frame; real orders render per request (see /orders/[number]). */
export function generateStaticParams() {
  return [{ number: "RT-ORD-00000000-AAAAAA" }];
}

type Props = { params: Promise<{ number: string }> };

/** A distributor's view of one of its orders (D-145). The API returns 404 for orders of other distributors. */
export default function DistributorOrderPage({ params }: Props) {
  return (
    <Suspense fallback={<p role="status">Loading order…</p>}>
      <OrderDetail params={params} />
    </Suspense>
  );
}

const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
const when = (iso: string | null | undefined) => (iso ? time.format(new Date(iso)) : "—");

async function OrderDetail({ params }: Props) {
  await connection();
  const session = await accountDashboardSession();
  if (!session) return <AccountUnavailable embedded />;
  if (session.kind !== "distributor" || !commerceEnabled() || !session.account.canAccessDistributorFeatures) redirect(routes.accountDashboard.path);
  const { number } = await params;
  if (!isOrderNumber(number)) notFound();
  const result = await commerceCall<{ order: DistributorOrder }>(`/distributor/orders/${number}`);
  if (!result.ok && result.status === 404) notFound();
  const path = `${routes.accountDashboardOrders.path}/${number}`;
  if (!result.ok) return <DashboardPanel path={path}><p role="alert" className={styles.notice}>{result.error.message}</p></DashboardPanel>;
  const order = result.data.order;
  const paid = order.payments.find((payment) => payment.status === "paid");
  const button = "focus-ring inline-flex min-h-11 items-center rounded-button px-5 text-sm font-semibold";

  return (
    <DashboardPanel path={path}>
      <article data-distributor-order={order.orderNumber} data-order-status={order.status} aria-labelledby="order-heading" className="grid gap-5">
        <Link href={routes.accountDashboardOrders.path} className="text-sm font-semibold text-gold-700 underline underline-offset-4">← All orders</Link>
        <header>
          <p className="font-mono text-sm text-ink-700">{order.orderNumber}</p>
          <h1 id="order-heading" className="font-serif text-3xl font-bold text-forest-heading">{order.statusLabel}</h1>
          <p className="text-sm text-ink-700">Placed {when(order.createdAt)} · Payment: {paid ? `verified ${when(paid.verified_at)} (${paid.provider === "bank_transfer" ? "bank transfer" : paid.provider})` : "not paid"}</p>
        </header>

        {(order.status === "paid" || order.status === "awaiting_driver" || order.status === "processing") && (
          <section aria-labelledby="actions-heading" className={`${styles.card} grid gap-4 p-5`}>
            <h2 id="actions-heading" className="font-serif text-xl font-bold text-forest-heading">Actions</h2>
            <div className="flex flex-wrap gap-3">
              {order.status === "paid" && <form action={acceptOrder.bind(null, order.orderNumber)}><button data-accept className={`${button} bg-forest-850 text-on-dark`}>Accept order</button></form>}
              {order.status === "awaiting_driver" && <form action={requestDriver.bind(null, order.orderNumber)}><button data-request-driver className={`${button} bg-forest-850 text-on-dark`}>Find a driver now</button></form>}
            </div>
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-error">Reject this order</summary>
              <ActionForm action={rejectOrder.bind(null, order.orderNumber)} submitLabel="Reject order" pendingLabel="Rejecting…" className="mt-3 grid gap-2">
                <label htmlFor="reject-reason" className="text-sm font-semibold">Reason (shown to the customer)</label>
                <textarea id="reject-reason" name="reason" required minLength={3} maxLength={300} rows={2} className="rounded-button border border-line-card bg-white p-2" />
                <p className="text-xs text-ink-700">Stock is returned and the paid amount is flagged for a manual refund by ROCK-TAMA.</p>
              </ActionForm>
            </details>
          </section>
        )}

        <div className="grid gap-5 lg:grid-cols-2">
          <section aria-labelledby="customer-heading" className={`${styles.card} p-5 text-sm`}>
            <h2 id="customer-heading" className="font-serif text-xl font-bold text-forest-heading">Customer and delivery</h2>
            <p className="mt-3 font-semibold">{order.customer.name}</p>
            <p><a href={`tel:${order.customer.phone}`} className="underline">{order.customer.phone}</a> · <span className="break-all">{order.customer.email}</span></p>
            <p className="mt-2">{order.delivery.address}, {order.delivery.city}, {order.delivery.state}</p>
            {order.delivery.notes && <p className="mt-1 text-ink-700">Notes: {order.delivery.notes}</p>}
            {order.driver && <p className="mt-3">Driver: <strong>{order.driver.name}</strong>{order.driver.vehicleType ? ` (${order.driver.vehicleType})` : ""}{order.driver.phone ? ` · ${order.driver.phone}` : ""}</p>}
          </section>
          <section aria-labelledby="items-heading" className={`${styles.card} p-5 text-sm`}>
            <h2 id="items-heading" className="font-serif text-xl font-bold text-forest-heading">Items</h2>
            <ul className="mt-3 divide-y divide-line-card">{order.items.map((item) => <li key={item.productId} className="flex justify-between gap-3 py-2"><span>{item.quantity} × {item.name} ({item.detail})</span><span>{naira(item.lineKobo)}</span></li>)}</ul>
            <p className="mt-2 flex justify-between border-t border-line-card pt-2"><span>Delivery</span><span>{naira(order.deliveryFeeKobo)}</span></p>
            <p className="flex justify-between font-semibold"><span>Total</span><span>{naira(order.totalKobo)}</span></p>
          </section>
        </div>

        <section aria-labelledby="progress-heading" className={`${styles.card} p-5`}>
          <h2 id="progress-heading" className="font-serif text-xl font-bold text-forest-heading">Progress</h2>
          <div className="mt-4"><OrderTracker order={order} /></div>
        </section>

        {order.deliveryProof && (
          <section aria-labelledby="proof-heading" className={`${styles.card} p-5 text-sm`}>
            <h2 id="proof-heading" className="font-serif text-xl font-bold text-forest-heading">Delivery record</h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt>Driver assigned</dt><dd>{when(order.deliveryProof.assignedAt)}</dd>
              <dt>Picked up</dt><dd>{when(order.deliveryProof.pickedUpAt)}</dd>
              <dt>Delivered (code confirmed)</dt><dd>{when(order.deliveryProof.deliveredAt)}</dd>
              <dt>Matching attempts</dt><dd>{order.deliveryProof.matchAttempts}</dd>
            </dl>
            {order.deliveryProof.photoUrl && <p className="mt-2"><a href={order.deliveryProof.photoUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-gold-700 underline">Delivery photo<span className="sr-only"> (opens in a new tab)</span></a></p>}
          </section>
        )}
      </article>
    </DashboardPanel>
  );
}
