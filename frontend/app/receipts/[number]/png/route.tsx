import { ImageResponse } from "next/og";
import { naira, readReceipt } from "@/lib/server/commerce-api";

type Context = { params: Promise<{ number: string }> };

/**
 * Receipt as a PNG image (D-144), drawn with Next.js's built-in image renderer (no extra dependency).
 * Same access as the receipt page: the account's session or the share token.
 */
export async function GET(request: Request, { params }: Context) {
  const { number } = await params;
  const query = new URL(request.url).searchParams;
  const result = await readReceipt(number, { t: query.get("t"), order: query.get("order") });
  if (!result.ok) return new Response(result.status === 404 ? "Receipt not found." : "Receipts are unavailable right now.", { status: result.status === 404 ? 404 : 503, headers: { "cache-control": "no-store" } });
  const r = result.data.receipt;
  // The built-in image font has no ₦ glyph; spell the currency as on the PDF.
  const money = (kobo: number) => naira(kobo).replace("₦", "NGN ");
  const paid = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(r.paidAt));
  const row = (label: string, value: string, key?: number) => (
    <div key={key} style={{ display: "flex", justifyContent: "space-between", fontSize: 22, padding: "4px 0" }}><span style={{ color: "#5e5b53" }}>{label}</span><span>{value}</span></div>
  );
  const height = 760 + r.items.length * 44;
  const image = new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#ffffff", color: "#111814", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", background: "#0a3125", color: "#f7f8f5", padding: "32px 48px" }}>
          <span style={{ fontSize: 20, letterSpacing: 4, color: "#e0ad5f" }}>{r.brand.toUpperCase()}</span>
          <span style={{ fontSize: 44, fontWeight: 700, marginTop: 6 }}>Payment receipt</span>
          {r.test && <span style={{ marginTop: 10, fontSize: 20, background: "#885d1b", padding: "4px 12px", alignSelf: "flex-start" }}>TEST PAYMENT: no money was charged</span>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", padding: "28px 48px" }}>
          {row("Receipt number", r.receiptNumber)}
          {row("Order number", r.orderNumber)}
          {row("Transaction reference", r.transactionReference)}
          {row("Date paid", `${paid} (WAT)`)}
          {row("Payment method", r.paymentMethod)}
          {row("Status", r.status)}
          <div style={{ display: "flex", flexDirection: "column", borderTop: "2px solid #eadfcf", marginTop: 16, paddingTop: 16, fontSize: 22 }}>
            <span style={{ fontWeight: 700 }}>{r.customer.name}</span>
            <span>{r.customer.phone}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", borderTop: "2px solid #eadfcf", marginTop: 16, paddingTop: 12 }}>
            {r.items.map((item, index) => row(`${item.quantity} × ${item.name} (${item.detail})`, money(item.lineKobo), index))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", borderTop: "2px solid #eadfcf", marginTop: 12, paddingTop: 12 }}>
            {row("Subtotal", money(r.subtotalKobo))}
            {row("Delivery fee", money(r.deliveryFeeKobo))}
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 32, fontWeight: 700, paddingTop: 10 }}><span>Total paid</span><span>{money(r.totalKobo)}</span></div>
          </div>
        </div>
      </div>
    ),
    { width: 900, height },
  );
  const body = await image.arrayBuffer();
  return new Response(body, {
    headers: {
      "content-type": "image/png",
      "content-disposition": `attachment; filename="${r.receiptNumber}.png"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
