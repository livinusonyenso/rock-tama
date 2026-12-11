import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { lookupPurchase } from "@/app/admin/console-actions";
import { ConsoleLoading } from "@/components/admin/ConsoleLoading";
import { ConsoleShell } from "@/components/admin/ConsoleShell";
import { ApiError, card, input, money, OrderLink, PageTitle, when } from "@/components/admin/console-ui";
import { requireLiveAdmin } from "@/lib/server/admin-console";
import { commerceCall, type AdminOrder, type AdminOrderRow, type Paged } from "@/lib/server/commerce-api";

export const metadata: Metadata = { title: "Orders · Admin", robots: { index: false, follow: false } };

type Props = { searchParams: Promise<{ q?: string; status?: string; review?: string; page?: string }> };
const statuses: [string, string][] = [["", "All"], ["received", "Awaiting payment"], ["paid", "Paid"], ["awaiting_driver", "Awaiting driver"], ["driver_assigned", "Driver assigned"], ["out_for_delivery", "Out for delivery"], ["delivered", "Delivered"], ["cancelled", "Cancelled"]];

/** All orders with filters, and the purchase lookup by any ID (D-147). */
export default function AdminOrdersPage({ searchParams }: Props) {
  return <Suspense fallback={<ConsoleLoading current="/admin/orders" label="Loading orders" />}><Orders searchParams={searchParams} /></Suspense>;
}

async function Orders({ searchParams }: Props) {
  await connection(); // per request: never prerender an admin page (it would bake in the build's signed-out redirect)
  const admin = await requireLiveAdmin();
  const { q = "", status = "", review = "", page = "1" } = await searchParams;
  let rows: AdminOrderRow[] = [];
  let total = 0;
  let error: string | null = null;
  if (q) {
    const found = await commerceCall<{ match: "single" | "multiple" | "none"; order?: AdminOrder; orders?: AdminOrderRow[] }>(`/admin/lookup?q=${encodeURIComponent(q)}`);
    if (found.ok && found.data.match === "single" && found.data.order) redirect(`/admin/orders/${found.data.order.orderNumber}`);
    if (found.ok) { rows = found.data.orders ?? []; total = rows.length; } else error = found.error.message;
  } else {
    const query = new URLSearchParams({ page: String(Math.max(1, Number(page) || 1)), pageSize: "25" });
    if (statuses.some(([value]) => value && value === status)) query.set("status", status);
    if (review === "1") query.set("needsReview", "true");
    const listed = await commerceCall<Paged<AdminOrderRow>>(`/admin/orders?${query}`);
    if (listed.ok) { rows = listed.data.items; total = listed.data.total; } else error = listed.error.message;
  }
  const current = Math.max(1, Number(page) || 1);
  const pages = Math.max(1, Math.ceil(Number(total) / 25));
  const href = (changes: Record<string, string>) => `/admin/orders?${new URLSearchParams({ ...(status && { status }), ...(review && { review }), ...changes })}`;

  return (
    <ConsoleShell current="/admin/orders" adminName={admin.name}>
      <PageTitle note={q ? `Search results for “${q}”` : `${total} orders`}>Orders</PageTitle>
      <form action={lookupPurchase} role="search" aria-label="Find a purchase" className={`${card} mb-4 flex flex-wrap items-end gap-3`}>
        <label className="grid min-w-60 flex-1 gap-1 text-sm font-semibold">Order, receipt or payment number, customer email, phone or ID
          <input name="q" defaultValue={q} minLength={3} maxLength={120} className={input} />
        </label>
        <button className="min-h-11 rounded-button bg-forest-850 px-5 font-semibold text-on-dark focus-ring">Search</button>
      </form>
      {!q && (
        <nav aria-label="Filter orders" className="mb-4 flex flex-wrap gap-2 text-sm">
          {statuses.map(([value, label]) => <Link key={label} href={href({ status: value, page: "1" })} aria-current={status === value && !review ? "page" : undefined} className="rounded-full border border-line-card px-3 py-2 aria-[current=page]:bg-forest-850 aria-[current=page]:text-on-dark">{label}</Link>)}
          <Link href="/admin/orders?review=1" aria-current={review === "1" ? "page" : undefined} className="rounded-full border border-error/60 px-3 py-2 text-error aria-[current=page]:bg-error aria-[current=page]:text-white">Needs review</Link>
        </nav>
      )}
      {error ? <ApiError message={error} /> : rows.length === 0 ? <p className={card}>No orders found.</p> : (
        <div className={`${card} overflow-x-auto p-0`}>
          <table data-admin-orders className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-line-card bg-cream-200/60"><tr><th className="p-3">Order</th><th className="p-3">Customer</th><th className="p-3">Placed</th><th className="p-3">Status</th><th className="p-3">Payment</th><th className="p-3 text-right">Total</th></tr></thead>
            <tbody className="divide-y divide-line-card">
              {rows.map((o) => (
                <tr key={o.orderNumber} data-order-row={o.orderNumber}>
                  <td className="p-3"><OrderLink number={o.orderNumber} />{o.needsReview && <span className="ml-2 text-xs font-semibold text-error">review</span>}</td>
                  <td className="p-3">{o.customerName}<span className="block text-xs text-ink-700">{o.deliveryCity}, {o.deliveryState}</span></td>
                  <td className="p-3">{when(o.createdAt)}</td>
                  <td className="p-3">{o.statusLabel}</td>
                  <td className="p-3">{o.paymentStatus ?? "none"}</td>
                  <td className="p-3 text-right">{money(o.totalKobo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!q && pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
          {current > 1 && <Link href={href({ page: String(current - 1) })} className="min-h-11 content-center underline">Previous</Link>}
          <span>Page {current} of {pages}</span>
          {current < pages && <Link href={href({ page: String(current + 1) })} className="min-h-11 content-center underline">Next</Link>}
        </nav>
      )}
    </ConsoleShell>
  );
}
