import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AccountUnavailable } from "@/components/account/AccountUnavailable";
import { DashboardPanel } from "@/components/account/DashboardPanel";
import styles from "@/components/account/dashboard.module.css";
import { LocationFields } from "@/components/driver/LocationFields";
import { ActionForm } from "@/components/ui/ActionForm";
import { routes } from "@/content/routes";
import { commerceCall, commerceEnabled, isOrderNumber, type DriverOrder } from "@/lib/server/commerce-api";
import { driverDashboardAccount } from "@/lib/server/driver-dashboard";
import { confirmDelivery, declineDelivery, departForDelivery, startPickup } from "../../driver-actions";

export const metadata: Metadata = { title: "Delivery", robots: { index: false, follow: false } };

/** One placeholder param builds the page frame; real deliveries render per request. */
export function generateStaticParams() {
  return [{ number: "RT-ORD-00000000-AAAAAA" }];
}

type Props = { params: Promise<{ number: string }> };

/** A driver's assigned delivery (D-146). The API returns 404 for orders not assigned to this driver. */
export default function DriverDeliveryPage({ params }: Props) {
  return (
    <Suspense fallback={<p role="status">Loading delivery…</p>}>
      <Delivery params={params} />
    </Suspense>
  );
}

const mapsLink = (query: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

async function Delivery({ params }: Props) {
  await connection();
  const account = await driverDashboardAccount();
  const { number } = await params;
  const path = `${routes.driverDeliveries.path}/${number}`;
  if (!account) return <DashboardPanel path={path}><AccountUnavailable embedded retryPath={path} /></DashboardPanel>;
  if (!commerceEnabled() || !isOrderNumber(number)) notFound();
  const result = await commerceCall<{ order: DriverOrder }>(`/driver/orders/${number}`);
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) return <DashboardPanel path={path}><p role="alert" className={styles.notice}>{result.error.message}</p></DashboardPanel>;
  const order = result.data.order;
  const pickup = `${order.distributor.pickupAddress}, ${order.distributor.pickupState}`;
  const dropoff = `${order.delivery.address}, ${order.delivery.city}, ${order.delivery.state}`;
  const units = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <DashboardPanel path={path}>
      <article data-driver-order={order.orderNumber} data-order-status={order.status} aria-labelledby="delivery-heading" className="grid gap-5">
        <Link href={routes.driverDeliveries.path} className="text-sm font-semibold text-gold-700 underline underline-offset-4">← My deliveries</Link>
        <header>
          <p className="font-mono text-sm text-ink-700">{order.orderNumber}</p>
          <h1 id="delivery-heading" className="font-serif text-3xl font-bold text-forest-heading">{order.statusLabel}</h1>
        </header>

        <section aria-labelledby="next-step" className={`${styles.card} grid gap-4 p-5`}>
          <h2 id="next-step" className="font-serif text-xl font-bold text-forest-heading">Next step</h2>
          {order.status === "driver_assigned" && (
            <>
              <p className="text-ink-700">Head to the pickup point and tap below when you start loading.</p>
              <ActionForm key="pickup" action={startPickup.bind(null, order.orderNumber)} submitLabel="Start pickup" pendingLabel="Updating…"><></></ActionForm>
            </>
          )}
          {order.status === "picking_up" && (
            <>
              <p className="text-ink-700">When the goods are loaded and checked, set off. The customer then sees their delivery code.</p>
              <ActionForm key="depart" action={departForDelivery.bind(null, order.orderNumber)} submitLabel="Loaded: start delivery" pendingLabel="Updating…"><></></ActionForm>
            </>
          )}
          {order.status === "out_for_delivery" && (
            <ActionForm key="deliver" action={confirmDelivery.bind(null, order.orderNumber)} submitLabel="Confirm delivery" pendingLabel="Checking code…" className="grid gap-3">
              <p className="text-ink-700">Ask the customer for the 6-digit delivery code shown on their order page. Delivery is complete only when the code matches.</p>
              <label className="grid max-w-xs gap-1 text-sm font-semibold">Delivery code
                <input name="otp" required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} className="min-h-11 rounded-button border border-line-card bg-white px-3 font-mono text-lg tracking-widest" />
              </label>
              <label className="grid gap-1 text-sm font-semibold">Photo link (optional, https)
                <input name="photoUrl" type="url" placeholder="https://" maxLength={500} className="min-h-11 rounded-button border border-line-card bg-white px-3 font-normal" />
              </label>
              <LocationFields purpose="recorded as proof of delivery" />
            </ActionForm>
          )}
          {order.status === "delivered" && <p data-delivered className="text-ink-700">Delivered. Thank you.</p>}
          {order.status === "cancelled" && <p className="text-ink-700">This order was cancelled{order.cancelReason ? `: ${order.cancelReason}` : "."}</p>}
          {(order.status === "driver_assigned" || order.status === "picking_up") && (
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-error">Can&apos;t take this delivery?</summary>
              <ActionForm action={declineDelivery.bind(null, order.orderNumber)} submitLabel="Decline delivery" pendingLabel="Declining…" className="mt-3 grid gap-2">
                <p className="text-sm text-ink-700">You will be set offline and the order is offered to another driver.</p>
              </ActionForm>
            </details>
          )}
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          <section aria-labelledby="pickup-heading" className={`${styles.card} p-5 text-sm`}>
            <h2 id="pickup-heading" className="font-serif text-xl font-bold text-forest-heading">Pickup</h2>
            <p className="mt-3 font-semibold">{order.distributor.businessName}</p>
            <p>{pickup}</p>
            <a href={mapsLink(pickup)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center font-semibold text-gold-700 underline">Open in maps<span className="sr-only"> (pickup, opens in a new tab)</span></a>
          </section>
          <section aria-labelledby="dropoff-heading" className={`${styles.card} p-5 text-sm`}>
            <h2 id="dropoff-heading" className="font-serif text-xl font-bold text-forest-heading">Drop-off</h2>
            <p className="mt-3 font-semibold">{order.customer.name}{order.customer.phone && <> · <a href={`tel:${order.customer.phone}`} className="underline">{order.customer.phone}</a></>}</p>
            <p>{dropoff}</p>
            {order.delivery.notes && <p className="mt-1 text-ink-700">Notes: {order.delivery.notes}</p>}
            <a href={mapsLink(dropoff)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center font-semibold text-gold-700 underline">Open in maps<span className="sr-only"> (drop-off, opens in a new tab)</span></a>
          </section>
        </div>

        <section aria-labelledby="load-heading" className={`${styles.card} p-5 text-sm`}>
          <h2 id="load-heading" className="font-serif text-xl font-bold text-forest-heading">Load ({units} {units === 1 ? "item" : "items"})</h2>
          <ul className="mt-3 divide-y divide-line-card">{order.items.map((item) => <li key={item.productId} className="py-2">{item.quantity} × {item.name} ({item.detail})</li>)}</ul>
          <p className="mt-2 text-ink-700">Payment was verified online before dispatch. Do not collect cash.</p>
        </section>
      </article>
    </DashboardPanel>
  );
}
