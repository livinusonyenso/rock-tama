import Link from "next/link";
import { lookupPurchase } from "@/app/admin/console-actions";
import { commerceCall, type AdminOrderRow, type AdminPayment, type FinanceSummary, type Logistics, type Paged } from "@/lib/server/commerce-api";
import { ApiError, card, input, money, OrderLink, PageTitle, Stat, when } from "./console-ui";

/** Live overview (D-147): the last 30 days of verified money, what needs a person, and logistics at a glance. */
export async function ConsoleOverview() {
  const [finance, logistics, review, transfers] = await Promise.all([
    commerceCall<FinanceSummary>("/admin/finance/summary"),
    commerceCall<Logistics>("/admin/logistics"),
    commerceCall<Paged<AdminOrderRow>>("/admin/orders?needsReview=true&pageSize=10"),
    commerceCall<Paged<AdminPayment>>("/admin/payments?provider=bank_transfer&status=pending&pageSize=10"),
  ]);
  const submitted = transfers.ok ? transfers.data.items.filter((payment) => payment.transfer_submitted_at) : [];
  const recon = finance.ok ? finance.data.reconciliation : null;
  const problems = recon ? Number(recon.amountMismatches) + Number(recon.progressedWithoutPayment) + Number(recon.paidWithoutReceipt) : 0;

  return (
    <div data-console-overview className="grid gap-6">
      <PageTitle note="Live data from the order API. Test-gateway payments are excluded from revenue.">Overview</PageTitle>

      <form action={lookupPurchase} role="search" aria-label="Find a purchase" className={`${card} flex flex-wrap items-end gap-3`}>
        <label className="grid min-w-60 flex-1 gap-1 text-sm font-semibold">Find a purchase
          <input name="q" required minLength={3} maxLength={120} placeholder="Order, receipt or payment number, customer email, phone or ID" className={input} />
        </label>
        <button className="min-h-11 rounded-button bg-forest-850 px-5 font-semibold text-on-dark focus-ring">Search</button>
      </form>

      {!finance.ok ? <ApiError message={finance.error.message} /> : (
        <section aria-labelledby="money-heading">
          <h2 id="money-heading" className="mb-3 font-serif text-2xl font-bold text-forest-850">Last 30 days</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Collected (verified)" value={money(finance.data.payments.collectedKobo)} />
            <Stat label="Product revenue" value={money(finance.data.revenue.productKobo)} />
            <Stat label="Commission" value={money(finance.data.revenue.commissionKobo)} />
            <Stat label="Reconciliation problems" value={problems} alert={problems > 0} />
          </div>
          {Number(finance.data.payments.testCollectedKobo) > 0 && <p className="mt-2 text-xs text-ink-700">Test gateway (no real money): {money(finance.data.payments.testCollectedKobo)}.</p>}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="transfers-heading" className={card}>
          <h2 id="transfers-heading" className="font-serif text-xl font-bold text-forest-850">Bank transfers to check ({submitted.length})</h2>
          {!transfers.ok ? <ApiError message={transfers.error.message} /> : submitted.length === 0 ? <p className="mt-2 text-sm text-ink-700">None waiting.</p> : (
            <ul className="mt-2 divide-y divide-line-card text-sm">{submitted.map((p) => <li key={p.reference} className="flex flex-wrap justify-between gap-2 py-2"><OrderLink number={p.order_number} /><span>{money(p.amount_kobo)} · sent {when(p.transfer_submitted_at)}</span></li>)}</ul>
          )}
        </section>
        <section aria-labelledby="review-heading" className={card}>
          <h2 id="review-heading" className="font-serif text-xl font-bold text-forest-850">Orders needing review ({review.ok ? review.data.total : "?"})</h2>
          {!review.ok ? <ApiError message={review.error.message} /> : review.data.items.length === 0 ? <p className="mt-2 text-sm text-ink-700">Nothing flagged.</p> : (
            <ul className="mt-2 divide-y divide-line-card text-sm">{review.data.items.map((o) => <li key={o.orderNumber} className="flex flex-wrap justify-between gap-2 py-2"><OrderLink number={o.orderNumber} /><span>{o.statusLabel} · {money(o.totalKobo)}</span></li>)}</ul>
          )}
        </section>
      </div>

      {!logistics.ok ? <ApiError message={logistics.error.message} /> : (
        <section aria-labelledby="logistics-heading">
          <h2 id="logistics-heading" className="mb-3 font-serif text-2xl font-bold text-forest-850">Logistics now</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Drivers available" value={logistics.data.drivers.filter((d) => d.availability === "available").length} />
            <Stat label="Deliveries in progress" value={logistics.data.active.length} />
            <Stat label="Orders waiting for a driver" value={logistics.data.queue.length} alert={logistics.data.queue.length > 0} />
          </div>
          <Link href="/admin/logistics" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-gold-700 underline">Open logistics</Link>
        </section>
      )}
    </div>
  );
}
