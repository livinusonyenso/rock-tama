import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Container } from "@/components/ui/Container";
import { currentAccount } from "@/lib/server/api";
import { commerceCall, commerceEnabled, naira, readOrder, rememberedOrderNumbers, type OrderSummary, type Paged } from "@/lib/server/commerce-api";
import { orderHref, resolveHref } from "@/lib/navigation";

export const metadata: Metadata = { title: "Your orders", robots: { index: false, follow: false } };

/** Order lookup (D-144): a signed-in account's own purchases (any role, D-154) plus orders placed as a guest in this browser. */
export default function OrdersPage() {
  return (
    <main id="main" className="flex-1 bg-ivory-50">
      <Container className="py-10 lg:py-14">
        <h1 className="font-serif text-4xl font-bold text-forest-heading sm:text-5xl">Your orders</h1>
        <Suspense fallback={<p role="status" className="mt-6">Loading your orders…</p>}>
          <OrderList />
        </Suspense>
      </Container>
    </main>
  );
}

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Africa/Lagos" });

async function OrderList() {
  // Read COMMERCE_API at request time: without this the build (where it is unset) prerenders a permanent 404.
  await connection();
  if (!commerceEnabled()) notFound();
  const account = await currentAccount();
  // D-159: pending drivers and distributors are signed in for their own purchases too (currentAccount() only
  // reports approved or pending accounts as signed in).
  const signedIn = account.state === "signed-in";
  const history = signedIn ? await commerceCall<Paged<OrderSummary>>("/orders?pageSize=50") : null;
  const guest = await Promise.all((await rememberedOrderNumbers()).map(readOrder));
  const rows = new Map<string, Pick<OrderSummary, "orderNumber" | "statusLabel" | "totalKobo" | "createdAt">>();
  for (const order of history?.ok ? history.data.items : []) rows.set(order.orderNumber, order);
  for (const result of guest) if (result.ok) rows.set(result.data.order.orderNumber, result.data.order);
  const orders = [...rows.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const shop = resolveHref("shop");
  const login = resolveHref("account");

  if (history && !history.ok && orders.length === 0) return <p role="alert" className="mt-6">{history.error.message}</p>;
  if (orders.length === 0) {
    return (
      <div className="mt-6 rounded-card border border-line-card bg-cream-200 p-6">
        <p>No orders found in this browser{signedIn ? " or on your account" : ""}.</p>
        <p className="mt-2 text-sm text-ink-700">Orders placed as a guest are remembered on the device you used for 30 days. {!signedIn && login && <>If you have an account, <Link href={login} className="font-semibold text-gold-700 underline">sign in</Link> to see your full history.</>}</p>
        {shop && <Link href={shop} className="focus-ring mt-4 inline-flex min-h-11 items-center rounded-button bg-forest-850 px-5 font-semibold text-on-dark">Shop now</Link>}
      </div>
    );
  }
  return (
    <ul data-order-list className="mt-6 divide-y divide-line-card rounded-card border border-line-card bg-white">
      {orders.map((order) => (
        <li key={order.orderNumber}>
          <Link href={orderHref(order.orderNumber)} className="focus-ring flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-cream-200">
            <span><span className="block font-mono font-semibold">{order.orderNumber}</span><span className="text-sm text-ink-500">{dateFormat.format(new Date(order.createdAt))}</span></span>
            <span className="text-right"><span className="block font-semibold">{naira(order.totalKobo)}</span><span className="text-sm text-ink-700">{order.statusLabel}</span></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
