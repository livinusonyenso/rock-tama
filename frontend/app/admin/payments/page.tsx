import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { ConsoleLoading } from "@/components/admin/ConsoleLoading";
import { ConsoleShell } from "@/components/admin/ConsoleShell";
import { ApiError, card, money, OrderLink, PageTitle, when } from "@/components/admin/console-ui";
import { requireLiveAdmin } from "@/lib/server/admin-console";
import { commerceCall, type AdminPayment, type Paged } from "@/lib/server/commerce-api";

export const metadata: Metadata = { title: "Payments · Admin", robots: { index: false, follow: false } };
type Props = { searchParams: Promise<{ status?: string; provider?: string }> };
const statusFilters = ["", "pending", "paid", "failed", "invalid"];
const providerFilters = ["", "paystack", "bank_transfer", "test"];

/** Every payment attempt; bank transfers waiting for a person are confirmed on the order page (D-147). */
export default function AdminPaymentsPage({ searchParams }: Props) {
  return <Suspense fallback={<ConsoleLoading current="/admin/payments" label="Loading payments" />}><Payments searchParams={searchParams} /></Suspense>;
}

async function Payments({ searchParams }: Props) {
  await connection(); // per request: never prerender an admin page (it would bake in the build's signed-out redirect)
  const admin = await requireLiveAdmin();
  const { status = "", provider = "" } = await searchParams;
  const query = new URLSearchParams({ pageSize: "50" });
  if (statusFilters.includes(status) && status) query.set("status", status);
  if (providerFilters.includes(provider) && provider) query.set("provider", provider);
  const result = await commerceCall<Paged<AdminPayment>>(`/admin/payments?${query}`);
  const filter = (key: "status" | "provider", value: string, label: string) => {
    const next = new URLSearchParams({ ...(status && { status }), ...(provider && { provider }), [key]: value });
    if (!value) next.delete(key);
    const active = (key === "status" ? status : provider) === value;
    return <Link key={key + value} href={`/admin/payments?${next}`} aria-current={active ? "page" : undefined} className="rounded-full border border-line-card px-3 py-2 aria-[current=page]:bg-forest-850 aria-[current=page]:text-on-dark">{label}</Link>;
  };
  return (
    <ConsoleShell current="/admin/payments" adminName={admin.name}>
      <PageTitle note="Card payments are verified with Paystack by the API; bank transfers need a person to match the bank statement.">Payments</PageTitle>
      <nav aria-label="Filter payments" className="mb-4 flex flex-wrap gap-2 text-sm">
        {statusFilters.map((s) => filter("status", s, s || "All statuses"))}
        <span aria-hidden="true" className="px-1 text-ink-500">|</span>
        {providerFilters.map((p) => filter("provider", p, p ? (p === "bank_transfer" ? "Bank transfer" : p === "test" ? "Test gateway" : "Paystack") : "All methods"))}
      </nav>
      {!result.ok ? <ApiError message={result.error.message} /> : result.data.items.length === 0 ? <p className={card}>No payments.</p> : (
        <div className={`${card} overflow-x-auto p-0`}>
          <table data-admin-payments className="w-full min-w-[48rem] text-left text-sm">
            <thead className="border-b border-line-card bg-cream-200/60"><tr><th className="p-3">Reference</th><th className="p-3">Order</th><th className="p-3">Method</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">When</th></tr></thead>
            <tbody className="divide-y divide-line-card">
              {result.data.items.map((p) => (
                <tr key={p.reference} data-payment-row={p.status}>
                  <td className="p-3 font-mono">{p.reference}</td>
                  <td className="p-3"><OrderLink number={p.order_number} /><span className="block text-xs text-ink-700">{p.contact_name}</span></td>
                  <td className="p-3">{p.provider === "test" ? "Test gateway" : p.provider === "bank_transfer" ? "Bank transfer" : "Paystack"}</td>
                  <td className="p-3">{money(p.amount_kobo)}</td>
                  <td className="p-3">{p.status}{p.provider === "bank_transfer" && p.status === "pending" && p.transfer_submitted_at && <strong className="block text-xs text-gold-800">to check</strong>}{p.failure_reason && <span className="block text-xs text-ink-700">{p.failure_reason}</span>}</td>
                  <td className="p-3">{when(p.verified_at ?? p.transfer_submitted_at ?? p.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ConsoleShell>
  );
}
