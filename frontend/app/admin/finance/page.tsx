import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { generateSettlements, markSettlementPaid } from "@/app/admin/console-actions";
import { ConsoleLoading } from "@/components/admin/ConsoleLoading";
import { ConsoleShell } from "@/components/admin/ConsoleShell";
import { ApiError, card, input, money, PageTitle, Stat, when } from "@/components/admin/console-ui";
import { ActionForm } from "@/components/ui/ActionForm";
import { requireLiveAdmin } from "@/lib/server/admin-console";
import { commerceCall, type FinanceSummary, type Paged, type Settlement } from "@/lib/server/commerce-api";

export const metadata: Metadata = { title: "Finance · Admin", robots: { index: false, follow: false } };
type Props = { searchParams: Promise<{ from?: string; to?: string }> };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Verified revenue, reconciliation, CSV export and distributor settlements (records only; no money moves) (D-147). */
export default function AdminFinancePage({ searchParams }: Props) {
  return <Suspense fallback={<ConsoleLoading current="/admin/finance" label="Loading finance" />}><Finance searchParams={searchParams} /></Suspense>;
}

async function Finance({ searchParams }: Props) {
  await connection();
  const admin = await requireLiveAdmin();
  const { from = "", to = "" } = await searchParams;
  const range = new URLSearchParams({ ...(DATE.test(from) && { from }), ...(DATE.test(to) && { to }) });
  const [summary, settlements] = await Promise.all([
    commerceCall<FinanceSummary>(`/admin/finance/summary?${range}`),
    commerceCall<Paged<Settlement>>("/admin/settlements?pageSize=50"),
  ]);
  const period = summary.ok ? summary.data.period : { from, to };
  return (
    <ConsoleShell current="/admin/finance" adminName={admin.name}>
      <PageTitle note="Only payments verified by Paystack or matched to a bank statement count. Test-gateway payments are shown separately.">Finance</PageTitle>
      <form className={`${card} mb-5 flex flex-wrap items-end gap-3`} aria-label="Period">
        <label className="grid gap-1 text-sm font-semibold">From<input type="date" name="from" defaultValue={period.from} className={input} /></label>
        <label className="grid gap-1 text-sm font-semibold">To<input type="date" name="to" defaultValue={period.to} className={input} /></label>
        <button className="min-h-11 rounded-button bg-forest-850 px-5 font-semibold text-on-dark focus-ring">Show</button>
        <a data-finance-csv href={`/admin/finance/report?${new URLSearchParams({ from: period.from, to: period.to })}`} className="inline-flex min-h-11 items-center font-semibold text-gold-700 underline">Download payments CSV</a>
      </form>
      {!summary.ok ? <ApiError message={summary.error.message} /> : (
        <div className="grid gap-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Collected (verified)" value={money(summary.data.payments.collectedKobo)} />
            <Stat label="Product revenue" value={money(summary.data.revenue.productKobo)} />
            <Stat label="Delivery fees" value={money(summary.data.revenue.deliveryFeesKobo)} />
            <Stat label="Commission" value={money(summary.data.revenue.commissionKobo)} />
            <Stat label="Successful payments" value={summary.data.payments.successful} />
            <Stat label="Failed / invalid" value={`${summary.data.payments.failed} / ${summary.data.payments.invalid}`} alert={Number(summary.data.payments.invalid) > 0} />
            <Stat label="Pending" value={summary.data.payments.pending} />
            <Stat label="Test gateway (not money)" value={money(summary.data.payments.testCollectedKobo)} />
          </div>
          <section aria-labelledby="recon-heading" data-reconciliation className={card}>
            <h2 id="recon-heading" className="font-serif text-xl font-bold text-forest-850">Reconciliation (all time)</h2>
            <ul className="mt-2 grid gap-1 text-sm">
              <li>Paid amounts that differ from the order total: <strong>{summary.data.reconciliation.amountMismatches}</strong></li>
              <li>Orders that moved on without a verified payment: <strong>{summary.data.reconciliation.progressedWithoutPayment}</strong></li>
              <li>Verified payments without a receipt: <strong>{summary.data.reconciliation.paidWithoutReceipt}</strong></li>
            </ul>
          </section>
          <section aria-labelledby="dist-heading" className={`${card} overflow-x-auto`}>
            <h2 id="dist-heading" className="font-serif text-xl font-bold text-forest-850">By distributor</h2>
            {summary.data.byDistributor.length === 0 ? <p className="mt-2 text-sm">No verified sales in this period.</p> : (
              <table className="mt-2 w-full min-w-[30rem] text-left text-sm"><thead><tr><th className="py-1">Distributor</th><th>Orders</th><th>Gross</th><th>Commission</th></tr></thead>
                <tbody className="divide-y divide-line-card">{summary.data.byDistributor.map((d) => <tr key={d.distributorId}><td className="py-1.5">{d.businessName}</td><td>{d.orders}</td><td>{money(d.grossKobo)}</td><td>{money(d.commissionKobo)}</td></tr>)}</tbody></table>
            )}
          </section>
        </div>
      )}
      <section aria-labelledby="settlements-heading" className={`${card} mt-5 grid gap-4`}>
        <h2 id="settlements-heading" className="font-serif text-xl font-bold text-forest-850">Distributor settlements</h2>
        <p className="text-sm text-ink-700">Calculates what each distributor is owed for delivered, really-paid orders. These are records: pay the distributor from the bank, then record the bank reference here.</p>
        <ActionForm action={generateSettlements} submitLabel="Calculate settlements" className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm font-semibold">From<input type="date" name="from" required defaultValue={period.from} className={input} /></label>
          <label className="grid gap-1 text-sm font-semibold">To<input type="date" name="to" required defaultValue={period.to} className={input} /></label>
        </ActionForm>
        {!settlements.ok ? <ApiError message={settlements.error.message} /> : settlements.data.items.length === 0 ? <p className="text-sm">No settlements yet.</p> : (
          <ul data-settlements className="divide-y divide-line-card text-sm">
            {settlements.data.items.map((s) => (
              <li key={s.id} data-settlement={s.status} className="grid gap-2 py-3 lg:grid-cols-[1fr_auto]">
                <p><strong>{s.business_name}</strong> · {s.period_start.slice(0, 10)} to {s.period_end.slice(0, 10)} · {s.order_count} orders · net <strong>{money(s.net_kobo)}</strong> (gross {money(s.gross_kobo)}, commission {money(s.commission_kobo)}) · {s.status === "paid" ? `paid ${when(s.paid_at)}, ref ${s.paid_reference}` : "pending"}</p>
                {s.status === "pending" && (
                  <ActionForm action={markSettlementPaid.bind(null, s.id)} submitLabel="Record as paid" className="flex flex-wrap items-end gap-2">
                    <label className="grid gap-1 text-xs font-semibold">Bank reference<input name="reference" required minLength={3} maxLength={80} className={`${input} w-48`} /></label>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </ConsoleShell>
  );
}
