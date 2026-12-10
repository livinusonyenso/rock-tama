import { notFound } from "../http.mjs";
import { capabilityToken, receiptNumber, sameToken, sha256 } from "./ids.mjs";
import { naira } from "./pricing.mjs";

export const receiptToken = (secret, number) => capabilityToken(secret, "receipt", number);

/** Issues the receipt for a verified payment, once per order. Runs in the payment transaction. */
export async function issueReceipt(tx, { orderId, paymentId, secret }) {
  const existing = await tx.query("SELECT receipt_number FROM commerce.receipts WHERE order_id = $1", [orderId]);
  if (existing.rows[0]) return existing.rows[0].receipt_number;
  const number = receiptNumber();
  await tx.query(
    "INSERT INTO commerce.receipts (order_id, payment_id, receipt_number, access_token_hash) VALUES ($1, $2, $3, $4)",
    [orderId, paymentId, number, sha256(receiptToken(secret, number))],
  );
  return number;
}

export function receiptLink(siteUrl, secret, number) {
  return `${siteUrl}/receipts/${number}?t=${receiptToken(secret, number)}`;
}

/**
 * Receipt data for the PDF/PNG renderers and the WhatsApp share. Access: the shared link's token, or a session
 * that may see the order (checked by the caller and passed as `authorised`).
 */
export async function readReceipt(db, { number, token, authorised, secret, siteUrl, brand }) {
  const { rows: [row] } = await db.query(
    `SELECT r.receipt_number, r.issued_at, o.id AS order_id, o.order_number, o.customer_id, o.distributor_id, o.contact_name, o.contact_email,
            o.contact_phone, o.delivery_address, o.delivery_city, o.delivery_state, o.subtotal_kobo, o.delivery_fee_kobo, o.total_kobo,
            o.status, p.reference, p.provider, p.channel, p.verified_at
     FROM commerce.receipts AS r
     JOIN commerce.orders AS o ON o.id = r.order_id
     JOIN commerce.payments AS p ON p.id = r.payment_id
     WHERE r.receipt_number = $1`,
    [number],
  );
  if (!row) throw notFound("Receipt");
  const tokenOk = token != null && sameToken(receiptToken(secret, number), token);
  if (!tokenOk && !(await authorised(row))) throw notFound("Receipt");
  const { rows: items } = await db.query(
    "SELECT product_name, product_detail, quantity, unit_price_kobo, line_kobo FROM commerce.order_items WHERE order_id = $1 ORDER BY product_id",
    [row.order_id],
  );
  const link = receiptLink(siteUrl, secret, number);
  const test = row.provider === "test";
  const message = [
    `${brand} receipt ${row.receipt_number}${test ? " (TEST PAYMENT — no money was charged)" : ""}`,
    `Order ${row.order_number}`,
    ...items.map((item) => `${item.quantity} × ${item.product_name} (${item.product_detail}) — ${naira(item.line_kobo)}`),
    `Delivery: ${naira(row.delivery_fee_kobo)}`,
    `Total paid: ${naira(row.total_kobo)}`,
    `View or download: ${link}`,
  ].join("\n");
  return {
    brand,
    test,
    receiptNumber: row.receipt_number,
    orderNumber: row.order_number,
    transactionReference: row.reference,
    issuedAt: row.issued_at,
    paidAt: row.verified_at,
    status: "Paid",
    orderStatus: row.status,
    paymentMethod: row.provider === "bank_transfer" ? "Bank transfer" : test ? "Test gateway" : `Paystack${row.channel ? ` (${row.channel})` : ""}`,
    customer: { name: row.contact_name, email: row.contact_email, phone: row.contact_phone },
    deliveryAddress: `${row.delivery_address}, ${row.delivery_city}, ${row.delivery_state}`,
    items: items.map((item) => ({ name: item.product_name, detail: item.product_detail, quantity: item.quantity, unitPriceKobo: item.unit_price_kobo, lineKobo: item.line_kobo })),
    subtotalKobo: row.subtotal_kobo,
    deliveryFeeKobo: row.delivery_fee_kobo,
    totalKobo: row.total_kobo,
    shareUrl: link,
    whatsappShareUrl: `https://wa.me/?text=${encodeURIComponent(message)}`,
    shareMessage: message,
  };
}
