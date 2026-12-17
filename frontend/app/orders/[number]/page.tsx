import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AutoRefresh } from "@/components/orders/AutoRefresh";
import { OrderTracker } from "@/components/orders/OrderTracker";
import { PaymentPanel } from "@/components/orders/PaymentPanel";
import { ClearBasket } from "@/components/shop/ClearBasket";
import { Container } from "@/components/ui/Container";
import { commerceEnabled, naira, readOrder, type CustomerOrder } from "@/lib/server/commerce-api";
import { receiptHref, resolveHref } from "@/lib/navigation";
import { cancelUnpaidOrder, completeTestPayment, recheckPayment, startPayment, submitTransfer } from "./actions";

/**
 * Cache Components needs one known param to build the page frame (static shell); real numbers render per
 * request. The content below waits for the request (connection()), so nothing order-specific is prerendered.
 */
export function generateStaticParams() {
  return [{ number: "RT-ORD-00000000-AAAAAA" }];
}

export const metadata: Metadata = { title: "Your order", robots: { index: false, follow: false } };

type Props = { params: Promise<{ number: string }> };

/** Order tracking and payment (D-144). Reads the order from the commerce API as its customer or guest. */
export default function OrderPage({ params }: Props) {
  return (
    <main id="main" className="flex-1 bg-ivory-50">
      <Container size="wide" className="py-10 lg:py-14">
        <Suspense fallback={<p role="status">Loading your order…</p>}>
          <OrderView params={params} />
        </Suspense>
      </Container>
    </main>
  );
}

const finished = new Set(["delivered", "cancelled"]);

async function OrderView({ params }: Props) {
  await connection();
  if (!commerceEnabled()) notFound();
  const { number } = await params;
  const result = await readOrder(number);
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) {
    return <p role="alert" className="rounded-card border border-error/40 bg-white p-6">{result.error.message}</p>;
  }
  const order = result.data.order;
  const latest = order.payments.at(-1) ?? null;
  const pending = latest?.status === "pending" ? { reference: latest.reference, provider: latest.provider, transferSubmitted: latest.transfer_submitted_at !== null } : null;
  const shopHref = resolveHref("shop");

  return (
    <article aria-labelledby="order-heading" data-order={order.orderNumber} data-order-status={order.status} className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
      {!finished.has(order.status) && <AutoRefresh />}
      {order.status !== "received" && order.status !== "cancelled" && <ClearBasket />}
      <div className="grid gap-6">
        <header>
          <p className="text-sm font-semibold uppercase tracking-eyebrow text-gold-700">Order {order.orderNumber}</p>
          <h1 id="order-heading" className="mt-2 font-serif text-4xl font-bold text-forest-heading sm:text-5xl">{order.statusLabel}</h1>
          <p className="mt-2 text-ink-700" aria-live="polite">{statusMessage(order)}</p>
        </header>

        {order.status === "received" && (
          <section aria-labelledby="payment-heading" className="rounded-card border border-line-card bg-cream-200 p-5 sm:p-6">
            <h2 id="payment-heading" className="font-serif text-2xl font-bold text-forest-heading">Payment</h2>
            {order.reservationExpiresAt && <p className="mt-1 text-sm text-ink-700">Your items are reserved until <time dateTime={order.reservationExpiresAt}>{lagosTime(order.reservationExpiresAt)}</time>.</p>}
            <div className="mt-4">
              <PaymentPanel
                totalLabel={naira(order.totalKobo)}
                pending={pending}
                lastFailure={latest && ["failed", "invalid", "rejected"].includes(latest.status) ? latest.failure_reason ?? latest.status : null}
                start={startPayment.bind(null, order.orderNumber)}
                transfer={submitTransfer.bind(null, order.orderNumber)}
                testComplete={completeTestPayment.bind(null, order.orderNumber)}
                recheck={recheckPayment.bind(null, order.orderNumber)}
                cancel={cancelUnpaidOrder.bind(null, order.orderNumber)}
              />
            </div>
          </section>
        )}

        {order.deliveryCode && (
          <section data-delivery-code aria-labelledby="code-heading" className="rounded-card bg-forest-850 p-5 text-on-dark">
            <h2 id="code-heading" className="font-semibold">Your delivery code</h2>
            <p className="mt-2 font-mono text-4xl tracking-[0.3em]">{order.deliveryCode}</p>
            <p className="mt-2 text-sm text-on-dark-muted">Give this code to the driver only when your water has been handed over. Never share it by phone or message.</p>
          </section>
        )}

        <section aria-labelledby="progress-heading" className="rounded-card border border-line-card bg-white p-5 sm:p-6">
          <h2 id="progress-heading" className="font-serif text-2xl font-bold text-forest-heading">Progress</h2>
          <div className="mt-4"><OrderTracker order={order} /></div>
          {order.driver && (
            <p data-driver className="mt-5 border-t border-line-card pt-4 text-sm">
              Driver: <strong>{order.driver.name}</strong>{order.driver.vehicleType ? ` (${order.driver.vehicleType})` : ""}
              {order.driver.phone && <> · <a href={`tel:${order.driver.phone}`} className="font-semibold text-gold-700 underline">Call {order.driver.phone}</a></>}
            </p>
          )}
        </section>
      </div>

      <aside aria-labelledby="summary-heading" className="rounded-card border border-line-card bg-cream-200 p-5 sm:p-6">
        <h2 id="summary-heading" className="font-serif text-2xl font-bold text-forest-heading">Summary</h2>
        <ul className="mt-4 divide-y divide-line-card text-sm">
          {order.items.map((item) => (
            <li key={item.productId} className="flex justify-between gap-3 py-2"><span>{item.quantity} × {item.name} ({item.detail})</span><span className="shrink-0">{naira(item.lineKobo)}</span></li>
          ))}
        </ul>
        <dl className="mt-3 grid gap-1 border-t border-line-card pt-3 text-sm">
          <div className="flex justify-between"><dt>Subtotal</dt><dd>{naira(order.subtotalKobo)}</dd></div>
          <div className="flex justify-between"><dt>Delivery</dt><dd>{naira(order.deliveryFeeKobo)}</dd></div>
          <div className="flex justify-between border-t border-line-card pt-2 font-serif text-xl font-bold"><dt>Total</dt><dd data-order-total>{naira(order.totalKobo)}</dd></div>
        </dl>
        <p className="mt-4 text-sm text-ink-700"><span className="font-semibold">Deliver to:</span> {order.delivery.address}, {order.delivery.city}, {order.delivery.state}</p>
        <p className="mt-1 text-sm text-ink-700"><span className="font-semibold">Supplied by:</span> {order.distributor.businessName}</p>
        {order.receiptNumber && (
          <Link data-receipt-link href={receiptHref(order.receiptNumber, { order: order.orderNumber })} className="focus-ring mt-5 inline-flex min-h-11 items-center rounded-button bg-forest-850 px-5 font-semibold text-on-dark">View receipt</Link>
        )}
        {shopHref && <p className="mt-4"><Link href={shopHref} className="text-sm font-semibold text-gold-700 underline underline-offset-4">Continue shopping</Link></p>}
      </aside>
    </article>
  );
}

const lagos = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
const lagosTime = (iso: string) => lagos.format(new Date(iso));

function statusMessage(order: CustomerOrder) {
  switch (order.status) {
    case "received": return "Pay to confirm your order. Nothing is confirmed until the payment is verified.";
    case "paid": case "processing": return "Payment confirmed. Your distributor is preparing the order.";
    case "awaiting_driver": return "Your order is ready and we are finding a driver.";
    case "driver_assigned": return "A driver has been assigned to your order.";
    case "picking_up": return "The driver is collecting your order.";
    case "out_for_delivery": return "Your order is on its way.";
    case "delivered": return "Delivered. Thank you for choosing ROCK-TAMA.";
    case "cancelled": return order.cancelReason ?? "This order was cancelled.";
  }
}
