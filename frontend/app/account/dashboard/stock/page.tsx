import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountUnavailable } from "@/components/account/AccountUnavailable";
import { DashboardPanel } from "@/components/account/DashboardPanel";
import styles from "@/components/account/dashboard.module.css";
import { ActionForm } from "@/components/ui/ActionForm";
import { routes } from "@/content/routes";
import { accountDashboardSession } from "@/lib/server/account-dashboard";
import { commerceCall, commerceEnabled, naira, type StockRow } from "@/lib/server/commerce-api";
import { updateStock } from "../distributor-actions";

export const metadata: Metadata = { title: "Stock" };

/**
 * Distributor stock (D-145). Prices are set by ROCK-TAMA (catalogue); distributors manage quantity on hand,
 * low-stock alert level, minimum order quantity and availability. Units held by unpaid orders are shown as
 * reserved; the API refuses to set on-hand below them.
 */
export default async function StockPage() {
  const session = await accountDashboardSession();
  if (!session) return <AccountUnavailable embedded />;
  if (session.kind !== "distributor" || !commerceEnabled() || !session.account.canAccessDistributorFeatures) redirect(routes.accountDashboard.path);
  return (
    <DashboardPanel path={routes.accountDashboardStock.path}>
      <section aria-labelledby="stock-heading" className="grid gap-4">
        <h1 id="stock-heading" className="font-serif text-3xl font-bold text-forest-heading">Stock</h1>
        <p className="text-sm text-ink-700">Customers in your coverage area can order only what is listed, available and not already reserved. Prices are set by ROCK-TAMA.</p>
        <Suspense fallback={<p role="status">Loading stock…</p>}><StockList /></Suspense>
      </section>
    </DashboardPanel>
  );
}

async function StockList() {
  const result = await commerceCall<{ stock: StockRow[] }>("/distributor/stock");
  if (!result.ok) return <p role="alert" className={styles.notice}>{result.error.message}</p>;
  const input = "min-h-11 w-full rounded-button border border-line-card bg-white px-3";
  return (
    <ul className="grid gap-4">
      {result.data.stock.map((row) => {
        const free = row.onHand - row.reserved;
        return (
          <li key={row.productId} data-stock={row.productId} className={`${styles.card} p-5`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-serif text-xl font-bold text-forest-heading">{row.name} <span className="font-sans text-base font-normal text-ink-700">({row.detail})</span></h2>
              <p className="text-sm text-ink-700">{row.priceKobo === null ? "Not priced" : naira(row.priceKobo)} · {row.listed ? `${free} free, ${row.reserved} reserved` : "not listed yet"}
                {row.listed && free <= row.lowStockThreshold && <strong className="ml-2 text-error">Low stock</strong>}</p>
            </div>
            <ActionForm action={updateStock.bind(null, row.productId)} submitLabel="Save" className="mt-4 grid gap-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="grid gap-1 text-sm font-semibold">On hand<input name="onHand" type="number" min={row.reserved} max={1000000} step={1} required defaultValue={row.onHand} className={input} /></label>
                <label className="grid gap-1 text-sm font-semibold">Low-stock alert at<input name="lowStockThreshold" type="number" min={0} step={1} defaultValue={row.lowStockThreshold} className={input} /></label>
                <label className="grid gap-1 text-sm font-semibold">Minimum order quantity<input name="minOrderQty" type="number" min={1} step={1} defaultValue={row.minOrderQty} className={input} /></label>
              </div>
              <label className="flex items-center gap-2 text-sm"><input name="available" type="checkbox" defaultChecked={row.listed ? row.available : true} className="size-4 accent-forest-850" />Available to order</label>
            </ActionForm>
          </li>
        );
      })}
    </ul>
  );
}
