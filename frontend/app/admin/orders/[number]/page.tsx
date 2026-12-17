import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import {
  advanceOutsideDriver, cancelOrder, completeOutsideDriver, rejectTransfer, rematchOrder, releaseOutsideDriver, resetDeliveryCode, resolveReview, verifyTransfer,
} from "@/app/admin/console-actions";
import { AdminLoading } from "@/components/admin/AdminLoading";
import { AdminShell } from "@/components/admin/AdminShell";
import { DriverPicker } from "@/components/admin/DriverPicker";
import { ApiError, card, input, money, PageTitle, when } from "@/components/admin/console-ui";
import { OrderTracker } from "@/components/orders/OrderTracker";
import { ActionForm } from "@/components/ui/ActionForm";
import { requireLiveAdmin } from "@/lib/server/admin-console";
import { commerceCall, isOrderNumber, type AdminOrder, type DriverOptions } from "@/lib/server/commerce-api";
import { receiptHref } from "@/lib/navigation";

export const metadata: Metadata = { title: "Order · Admin", robots: { index: false, follow: false } };

export function generateStaticParams() {
  return [{ number: "RT-ORD-00000000-AAAAAA" }];
}

type Props = { params: Promise<{ number: string }> };

/** Everything about one order for support and finance, with the admin actions the API allows (D-147). */
export default function AdminOrderPage({ params }: Props) {
  return <Suspense fallback={<AdminLoading current="/admin/orders" label="Loading order" />}><Detail params={params} /></Suspense>;
}

const CANCELLABLE = ["received", "paid", "processing", "awaiting_driver", "driver_assigned"];

async function Detail({ params }: Props) {
  await connection();
  const admin = await requireLiveAdmin();
  const { number } = await params;
  if (!isOrderNumber(number)) notFound();
  const result = await commerceCall<{ order: AdminOrder }>(`/admin/orders/${number}`);
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) return <AdminShell current="/admin/orders" adminName={admin.name}><ApiError message={result.error.message} /></AdminShell>;
  const o = result.data.order;
  const driverOptions = o.status === "awaiting_driver" ? await commerceCall<DriverOptions>(`/admin/orders/${number}/drivers`) : null;
  const transfers = o.payments.filter((p) => p.provider === "bank_transfer" && p.status === "pending");

  return (
    <AdminShell current="/admin/orders" adminName={admin.name}>
      <article data-admin-order={o.orderNumber} data-order-status={o.status} className="grid gap-5">
        <Link href="/admin/orders" className="text-sm font-semibold text-gold-700 underline underline-offset-4">← Orders</Link>
        <PageTitle note={<>Placed {when(o.createdAt)} · {o.distributor.businessName} ({o.distributor.pickupState}){o.receiptNumber && <> · Receipt <Link href={receiptHref(o.receiptNumber, {})} className="underline">{o.receiptNumber}</Link></>}</>}>
          <span className="block font-mono text-base text-ink-700">{o.orderNumber}</span>{o.statusLabel}
        </PageTitle>
        {o.needsReview && (
          <section aria-labelledby="review-heading" className={`${card} border-error/60`}>
            <h2 id="review-heading" className="font-serif text-xl font-bold text-error">Needs review</h2>
            <p className="mt-1 text-sm text-ink-700">Flagged by the system (for example a payment that does not match, or a paid order that was cancelled and needs a refund).</p>
            <ActionForm action={resolveReview.bind(null, o.orderNumber)} submitLabel="Mark reviewed" className="mt-3 grid gap-2">
              <label className="grid gap-1 text-sm font-semibold">What was done<input name="note" required minLength={3} maxLength={300} className={input} /></label>
            </ActionForm>
          </section>
        )}

        {transfers.map((p) => (
          <section key={p.reference} data-transfer-review={p.reference} aria-label={`Bank transfer ${p.reference}`} className={`${card} border-gold-700`}>
            <h2 className="font-serif text-xl font-bold text-forest-850">Bank transfer to check</h2>
            <p className="mt-1 text-sm">Reference <span className="font-mono">{p.reference}</span> · expected <strong>{money(o.totalKobo)}</strong> · {p.transfer_submitted_at ? `customer says sent ${when(p.transfer_submitted_at)}` : "not reported as sent yet"}</p>
            <p className="mt-1 text-xs text-ink-700">Check the bank statement. The order is marked paid only if the amount you enter equals the order total.</p>
            <div className="mt-3 grid gap-4 lg:grid-cols-2">
              <ActionForm action={verifyTransfer.bind(null, p.reference, o.orderNumber)} submitLabel="Confirm received" pendingLabel="Checking…" className="grid gap-2">
                <label className="grid gap-1 text-sm font-semibold">Amount on the statement (₦)<input name="amount" required inputMode="decimal" className={input} /></label>
                <label className="grid gap-1 text-sm font-semibold">Bank transaction reference<input name="bankReference" required minLength={3} maxLength={80} className={input} /></label>
              </ActionForm>
              <ActionForm action={rejectTransfer.bind(null, p.reference, o.orderNumber)} submitLabel="Not received" pendingLabel="Saving…" className="grid content-start gap-2">
                <label className="grid gap-1 text-sm font-semibold">Reason (shown to the customer)<input name="reason" required minLength={3} maxLength={300} className={input} /></label>
              </ActionForm>
            </div>
          </section>
        ))}

        <section aria-labelledby="actions-heading" className={card}>
          <h2 id="actions-heading" className="font-serif text-xl font-bold text-forest-850">Delivery and order actions</h2>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            {o.status === "awaiting_driver" && <ActionForm key="rematch" action={rematchOrder.bind(null, o.orderNumber)} submitLabel="Run driver matching now"><></></ActionForm>}
            {driverOptions && (driverOptions.ok ? driverOptions.data.order.canAssign && <DriverPicker options={driverOptions.data} /> : <ApiError message={driverOptions.error.message} />)}
            {o.driver?.outside && <OutsideDriverSteps orderNumber={o.orderNumber} status={o.status} name={o.driver.name} phone={o.driver.phone} />}
            {(o.status === "driver_assigned" || o.status === "picking_up" || o.status === "out_for_delivery") && (
              <ActionForm key="reset" action={resetDeliveryCode.bind(null, o.orderNumber)} submitLabel="Issue a new delivery code"><p className="text-sm text-ink-700">{o.deliveryCodeLocked ? "The code is locked after too many wrong attempts." : "Use if the customer lost the code or it may be compromised."}</p></ActionForm>
            )}
            {CANCELLABLE.includes(o.status) && (
              <details className="lg:col-span-2">
                <summary className="cursor-pointer text-sm font-semibold text-error">Cancel this order</summary>
                <ActionForm key="cancel" action={cancelOrder.bind(null, o.orderNumber)} submitLabel="Cancel order" pendingLabel="Cancelling…" className="mt-3 grid gap-2">
                  <label className="grid gap-1 text-sm font-semibold">Reason (shown to the customer)<input name="reason" required minLength={3} maxLength={300} className={input} /></label>
                  <p className="text-xs text-ink-700">Stock is released. If it was paid, the order is flagged for a manual refund: no money is moved automatically.</p>
                </ActionForm>
              </details>
            )}
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          <section aria-labelledby="customer-heading" className={`${card} text-sm`}>
            <h2 id="customer-heading" className="font-serif text-xl font-bold text-forest-850">Customer</h2>
            <p className="mt-2 font-semibold">{o.customer.name}{o.customer.id ? <span className="ml-2 font-mono text-xs text-ink-700">{o.customer.id}</span> : <span className="ml-2 text-xs text-ink-700">(guest)</span>}</p>
            <p>{o.customer.phone} · <span className="break-all">{o.customer.email}</span></p>
            <p className="mt-2">{o.delivery.address}, {o.delivery.city}, {o.delivery.state}</p>
            {o.driver && <p className="mt-2">Driver: <strong>{o.driver.name}</strong>{o.driver.phone ? ` · ${o.driver.phone}` : ""}{o.driver.outside ? " (outside driver)" : ""}</p>}
          </section>
          <section aria-labelledby="money-heading" className={`${card} text-sm`}>
            <h2 id="money-heading" className="font-serif text-xl font-bold text-forest-850">Items and money</h2>
            <ul className="mt-2 divide-y divide-line-card">{o.items.map((i) => <li key={i.productId} className="flex justify-between gap-3 py-1.5"><span>{i.quantity} × {i.name} ({i.detail})</span><span>{money(i.lineKobo)}</span></li>)}</ul>
            <p className="flex justify-between border-t border-line-card pt-1.5"><span>Delivery</span><span>{money(o.deliveryFeeKobo)}</span></p>
            <p className="flex justify-between font-semibold"><span>Total</span><span data-admin-total>{money(o.totalKobo)}</span></p>
            <p className="flex justify-between text-ink-700"><span>Commission</span><span>{money(o.commissionKobo)}</span></p>
          </section>
        </div>

        <section aria-labelledby="payments-heading" className={`${card} overflow-x-auto text-sm`}>
          <h2 id="payments-heading" className="font-serif text-xl font-bold text-forest-850">Payments</h2>
          {o.payments.length === 0 ? <p className="mt-2">No payment attempts.</p> : (
            <table className="mt-2 w-full min-w-[36rem] text-left">
              <thead><tr><th className="py-1">Reference</th><th>Method</th><th>Amount</th><th>Status</th><th>Verified</th></tr></thead>
              <tbody className="divide-y divide-line-card">{o.payments.map((p) => <tr key={p.reference} data-payment={p.status}><td className="py-1.5 font-mono">{p.reference}</td><td>{p.provider === "test" ? "test gateway" : p.provider.replace("_", " ")}</td><td>{money(p.amount_kobo)}</td><td>{p.status}{p.failure_reason ? ` (${p.failure_reason})` : ""}</td><td>{when(p.verified_at)}</td></tr>)}</tbody>
            </table>
          )}
        </section>

        <section aria-labelledby="progress-heading" className={card}>
          <h2 id="progress-heading" className="font-serif text-xl font-bold text-forest-850">Progress</h2>
          <div className="mt-3"><OrderTracker order={o} /></div>
        </section>

        <section aria-labelledby="audit-heading" className={`${card} text-sm`}>
          <h2 id="audit-heading" className="font-serif text-xl font-bold text-forest-850">Audit trail</h2>
          {o.audit.length === 0 ? <p className="mt-2">No admin or system changes recorded.</p> : (
            <ol className="mt-2 divide-y divide-line-card">{o.audit.map((a, i) => <li key={i} className="py-1.5"><span className="font-semibold">{a.action}</span> · {when(a.created_at)}</li>)}</ol>
          )}
        </section>
      </article>
    </AdminShell>
  );
}

/**
 * D-154: an outside driver has no account, so the admin records each step they report by phone. Delivery still
 * needs the customer's code, read back by the driver; release is possible only before pickup.
 */
function OutsideDriverSteps({ orderNumber, status, name, phone }: { orderNumber: string; status: string; name: string; phone: string | null }) {
  if (!["driver_assigned", "picking_up", "out_for_delivery"].includes(status)) return null;
  return (
    <section aria-labelledby="outside-heading" data-outside-steps={status} className="grid gap-3 rounded-card border border-gold-700/50 p-4 lg:col-span-2">
      <h3 id="outside-heading" className="font-serif text-lg font-bold text-forest-850">Outside driver: {name}</h3>
      <p className="text-sm text-ink-700">{phone ? <>Call {phone} for updates, then record them here.</> : "Record the driver’s updates here."}</p>
      {status === "driver_assigned" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ActionForm action={advanceOutsideDriver.bind(null, orderNumber, "picking_up")} submitLabel="Driver is picking up" pendingLabel="Saving…"><></></ActionForm>
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-error">Driver can’t do it: release</summary>
            <ActionForm action={releaseOutsideDriver.bind(null, orderNumber)} submitLabel="Release driver" pendingLabel="Releasing…" className="mt-2 grid gap-2">
              <label className="grid gap-1 text-sm font-semibold">Reason<input name="note" required minLength={3} maxLength={300} className={input} /></label>
            </ActionForm>
          </details>
        </div>
      )}
      {status === "picking_up" && <ActionForm action={advanceOutsideDriver.bind(null, orderNumber, "out_for_delivery")} submitLabel="Driver is on the way" pendingLabel="Saving…"><></></ActionForm>}
      {status === "out_for_delivery" && (
        <ActionForm action={completeOutsideDriver.bind(null, orderNumber)} submitLabel="Mark delivered" pendingLabel="Checking…" className="grid max-w-sm gap-2">
          <label className="grid gap-1 text-sm font-semibold">Customer’s delivery code (the driver reads it to you)<input name="otp" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" className={input} /></label>
        </ActionForm>
      )}
    </section>
  );
}
