import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Icon } from "@/components/icons/Icon";
import { Container } from "@/components/ui/Container";
import { PrintButton } from "@/components/orders/PrintButton";
import { commerceEnabled, naira, readReceipt } from "@/lib/server/commerce-api";
import { orderHref } from "@/lib/navigation";

/**
 * Cache Components needs one known param to build the page frame (static shell); real numbers render per
 * request. The content below waits for the request (connection()), so nothing order-specific is prerendered.
 */
export function generateStaticParams() {
  return [{ number: "RT-RCT-00000000-AAAAAA" }];
}

export const metadata: Metadata = { title: "Receipt", robots: { index: false, follow: false } };

type Props = { params: Promise<{ number: string }>; searchParams: Promise<{ t?: string; order?: string }> };

/**
 * Receipt (D-144): issued by the commerce API only after a verified payment. Readable by the customer's
 * account or with the share link's token; downloads reuse the same access. WhatsApp sharing sends the
 * formatted message with the secure link (WhatsApp cannot be relied on to attach files).
 */
export default function ReceiptPage(props: Props) {
  return (
    <main id="main" className="flex-1 bg-ivory-50 print:bg-white">
      <Container className="py-10 lg:py-14">
        <Suspense fallback={<p role="status">Loading receipt…</p>}>
          <ReceiptView {...props} />
        </Suspense>
      </Container>
    </main>
  );
}

async function ReceiptView({ params, searchParams }: Props) {
  await connection();
  if (!commerceEnabled()) notFound();
  const [{ number }, { t, order }] = await Promise.all([params, searchParams]);
  const result = await readReceipt(number, { t, order });
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) return <p role="alert" className="rounded-card border border-error/40 bg-white p-6">{result.error.message}</p>;
  const receipt = result.data.receipt;
  const access = new URLSearchParams(Object.entries({ t, order }).filter((entry): entry is [string, string] => Boolean(entry[1])));
  const query = access.size ? `?${access}` : "";
  const paidAt = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(receipt.paidAt));
  const action = "focus-ring inline-flex min-h-11 items-center gap-2 rounded-button border border-forest-850 px-4 py-2 text-sm font-semibold text-forest-850";

  return (
    <article data-receipt={receipt.receiptNumber} aria-labelledby="receipt-heading" className="mx-auto max-w-3xl overflow-hidden rounded-card border border-line-card bg-white shadow-card print:shadow-none">
      <header className="bg-forest-850 px-6 py-5 text-on-dark">
        <p className="text-sm uppercase tracking-eyebrow text-gold-500">{receipt.brand}</p>
        <h1 id="receipt-heading" className="mt-1 font-serif text-3xl font-bold">Payment receipt</h1>
        {receipt.test && <p data-test-receipt className="mt-3 inline-block rounded-button bg-gold-700 px-3 py-1 text-sm font-semibold">Test payment: no money was charged</p>}
      </header>
      <div className="grid gap-6 p-6">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="font-semibold">Receipt number</dt><dd className="font-mono">{receipt.receiptNumber}</dd>
          <dt className="font-semibold">Order number</dt><dd className="font-mono">{receipt.orderNumber}</dd>
          <dt className="font-semibold">Transaction reference</dt><dd className="font-mono break-all">{receipt.transactionReference}</dd>
          <dt className="font-semibold">Date paid</dt><dd><time dateTime={receipt.paidAt}>{paidAt} (WAT)</time></dd>
          <dt className="font-semibold">Payment method</dt><dd>{receipt.paymentMethod}</dd>
          <dt className="font-semibold">Status</dt><dd data-receipt-status className="font-semibold text-forest-850">{receipt.status}</dd>
        </dl>
        <div className="border-t border-line-card pt-4 text-sm">
          <p className="font-semibold">{receipt.customer.name}</p>
          <p className="break-all">{receipt.customer.email} · {receipt.customer.phone}</p>
          <p className="mt-1">Deliver to: {receipt.deliveryAddress}</p>
        </div>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Items paid for</caption>
          <thead><tr className="border-b border-line-card"><th scope="col" className="py-2">Item</th><th scope="col" className="py-2 text-right">Qty</th><th scope="col" className="py-2 text-right">Price</th><th scope="col" className="py-2 text-right">Amount</th></tr></thead>
          <tbody>
            {receipt.items.map((item) => (
              <tr key={`${item.name}-${item.detail}`} className="border-b border-line-card/60">
                <td className="py-2">{item.name} <span className="text-ink-500">({item.detail})</span></td>
                <td className="py-2 text-right">{item.quantity}</td><td className="py-2 text-right">{naira(item.unitPriceKobo)}</td><td className="py-2 text-right">{naira(item.lineKobo)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row" colSpan={3} className="pt-3 text-right font-normal">Subtotal</th><td className="pt-3 text-right">{naira(receipt.subtotalKobo)}</td></tr>
            <tr><th scope="row" colSpan={3} className="text-right font-normal">Delivery fee</th><td className="text-right">{naira(receipt.deliveryFeeKobo)}</td></tr>
            <tr><th scope="row" colSpan={3} className="pt-2 text-right font-serif text-xl">Total paid</th><td data-receipt-total className="pt-2 text-right font-serif text-xl font-bold">{naira(receipt.totalKobo)}</td></tr>
          </tfoot>
        </table>
        <div className="flex flex-wrap gap-3 border-t border-line-card pt-5 print:hidden">
          <a data-receipt-pdf href={`/receipts/${receipt.receiptNumber}/pdf${query}`} className={action}><Icon name="file-text" className="size-4" />Download PDF</a>
          <a data-receipt-png href={`/receipts/${receipt.receiptNumber}/png${query}`} className={action}><Icon name="image" className="size-4" />Download image</a>
          <a data-receipt-whatsapp href={receipt.whatsappShareUrl} target="_blank" rel="noopener" className={action}><Icon name="message-circle" className="size-4" />Share on WhatsApp<span className="sr-only"> (opens in a new tab)</span></a>
          <PrintButton className={action} />
        </div>
        <p className="text-xs text-ink-500 print:hidden">WhatsApp shares the receipt summary and a secure link to this page. Anyone with the link can view the receipt.</p>
        <Link href={orderHref(receipt.orderNumber)} className="text-sm font-semibold text-gold-700 underline underline-offset-4 print:hidden">Track this order</Link>
      </div>
    </article>
  );
}
