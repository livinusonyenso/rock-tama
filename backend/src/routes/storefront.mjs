import express from "express";
import { HttpError, json, notFound, paged, pagination, route } from "../http.mjs";
import { object, onlyKeys, oneOf, state, text } from "../validate.mjs";
import { ORDER_NUMBER, PAYMENT_REFERENCE, RECEIPT_NUMBER, sameToken } from "../commerce/ids.mjs";
import { cancelOrder, createOrder, listColumns, listRow, lockOrder, orderToken, orderView, quote } from "../commerce/orders.mjs";
import { applyVerification, startPayment, submitTransfer, verifyWithProvider } from "../commerce/payments.mjs";
import { readReceipt } from "../commerce/receipts.mjs";
import { withTransaction } from "../commerce/db.mjs";

/**
 * Public storefront API: catalogue, quotes, guest or signed-in checkout, payment, tracking and receipts.
 * Guests reach their order with the X-Order-Token returned when the order was created.
 */
export function storefrontRouter({ db, guards, context }) {
  const router = express.Router();
  const { optionalSession, requireSession, requireAccount, limit } = guards;

  async function orderFor(request, response, number) {
    if (!ORDER_NUMBER.test(number)) throw notFound("Order");
    const { rows: [order] } = await db.query("SELECT id, customer_id FROM commerce.orders WHERE order_number = $1", [number]);
    if (!order) throw notFound("Order");
    const user = response.locals.user;
    if (user && order.customer_id === user.id) return order;
    const token = request.get("x-order-token");
    if (token && sameToken(orderToken(context.secret, order.id), token)) return order;
    throw notFound("Order");
  }

  async function paymentFor(request, response, reference) {
    if (!PAYMENT_REFERENCE.test(reference)) throw notFound("Payment");
    const { rows: [row] } = await db.query(
      "SELECT p.provider, p.status, o.order_number FROM commerce.payments AS p JOIN commerce.orders AS o ON o.id = p.order_id WHERE p.reference = $1",
      [reference],
    );
    if (!row) throw notFound("Payment");
    await orderFor(request, response, row.order_number);
    return row;
  }

  router.get("/catalog/products", route(async (_request, response) => {
    const { rows } = await db.query(
      `SELECT id, name, detail, category, size_ml, bottles_per_unit, price_kobo, image_path FROM commerce.products
       WHERE active AND price_kobo IS NOT NULL ORDER BY size_ml, bottles_per_unit, id`,
    );
    response.json({ products: rows.map((row) => ({ id: row.id, name: row.name, detail: row.detail, category: row.category, sizeMl: row.size_ml, bottlesPerUnit: row.bottles_per_unit, priceKobo: row.price_kobo, imagePath: row.image_path })) });
  }));

  router.get("/catalog/distributors", route(async (request, response) => {
    const deliveryState = state(request.query.state, "state");
    const { rows } = await db.query(
      `SELECT d.user_id, d.business_name, d.pickup_state FROM commerce.distributors AS d
       JOIN auth.users AS u ON u.id = d.user_id AND u.status = 'approved'
       WHERE d.accepts_orders AND (lower(d.pickup_state) = lower($1) OR EXISTS (SELECT 1 FROM unnest(d.coverage_states) AS c WHERE lower(c) = lower($1)))
       ORDER BY d.business_name`,
      [deliveryState],
    );
    response.json({ distributors: rows.map((row) => ({ id: row.user_id, businessName: row.business_name, pickupState: row.pickup_state })) });
  }));

  router.post("/checkout/quote", ...json(), route(async (request, response) => {
    response.json({ quote: await quote(db, object(request.body)) });
  }));

  router.post("/orders", limit("order_ip", 30, 3600), optionalSession, ...json(), route(async (request, response) => {
    const result = await createOrder(db, { user: response.locals.user, body: request.body, idempotencyKey: request.get("idempotency-key"), secret: context.secret });
    const { rows: [order] } = await db.query("SELECT id FROM commerce.orders WHERE order_number = $1", [result.orderNumber]);
    response.status(result.replayed ? 200 : 201).json({ order: await orderView(db, order.id, "customer"), accessToken: result.accessToken });
  }));

  // Any signed-in account's own purchases (D-154): admins, drivers and distributors can buy too, pending ones included (D-159).
  router.get("/orders", requireSession, requireAccount("customer", "distributor", "driver", "admin"), route(async (request, response) => {
    const page = pagination(request.query);
    const { rows } = await db.query(
      `SELECT ${listColumns}, count(*) OVER () AS total FROM commerce.orders AS o WHERE o.customer_id = $1 ORDER BY o.created_at DESC LIMIT $2 OFFSET $3`,
      [response.locals.user.id, page.limit, page.offset],
    );
    response.json(paged(rows.map(listRow), rows[0]?.total ?? 0, page));
  }));

  router.get("/orders/:number", optionalSession, route(async (request, response) => {
    const order = await orderFor(request, response, request.params.number);
    response.json({ order: await orderView(db, order.id, "customer") });
  }));

  router.post("/orders/:number/cancel", optionalSession, route(async (request, response) => {
    const { id } = await orderFor(request, response, request.params.number);
    const actor = response.locals.user ? { id: response.locals.user.id, role: "customer" } : { id: null, role: "guest" };
    await withTransaction(db, async (tx) => {
      const order = await lockOrder(tx, "id", id);
      if (order.status !== "received") throw new HttpError(409, "not_cancellable", "Paid orders can only be cancelled by support.");
      await cancelOrder(tx, order, actor, "cancelled by customer");
    });
    response.json({ order: await orderView(db, id, "customer") });
  }));

  router.post("/orders/:number/payments", limit("payment_ip", 60, 3600), optionalSession, ...json(), route(async (request, response) => {
    await orderFor(request, response, request.params.number);
    const body = onlyKeys(object(request.body), ["method"]);
    const method = oneOf(body.method, "method", ["card", "bank_transfer"]);
    const payment = await startPayment(db, {
      orderNumber: request.params.number, method, gateway: context.gateway(),
      callbackUrl: `${context.siteUrl}/checkout/complete?order=${encodeURIComponent(request.params.number)}`,
    });
    response.status(201).json({ payment });
  }));

  router.post("/payments/:reference/verify", optionalSession, route(async (request, response) => {
    await paymentFor(request, response, request.params.reference);
    response.json({ payment: await verifyWithProvider(db, { reference: request.params.reference, gateway: context.gateway(), secret: context.secret }) });
  }));

  router.post("/payments/:reference/transfer", optionalSession, ...json(), route(async (request, response) => {
    await paymentFor(request, response, request.params.reference);
    const body = onlyKeys(object(request.body), ["narration"]);
    response.json({ payment: await submitTransfer(db, { reference: request.params.reference, narration: text(body.narration, "narration", { min: 3, max: 140 }) }) });
  }));

  // Sandbox only: a person chooses the outcome on the labelled test page. Never available with Paystack or in production.
  router.post("/payments/:reference/test-complete", optionalSession, ...json(), route(async (request, response) => {
    const payment = await paymentFor(request, response, request.params.reference);
    if (context.gateway().kind !== "test" || payment.provider !== "test") throw notFound("Payment");
    const outcome = oneOf(onlyKeys(object(request.body), ["outcome"]).outcome, "outcome", ["success", "failed"]);
    const { rows: [row] } = await db.query("SELECT amount_kobo FROM commerce.payments WHERE reference = $1", [request.params.reference]);
    const result = { status: outcome, amountKobo: row.amount_kobo, currency: "NGN", channel: "test", reason: "declined on the test page" };
    response.json({ payment: await applyVerification(db, { reference: request.params.reference, result, actor: { id: null, role: "provider" }, secret: context.secret }) });
  }));

  router.get("/receipts/:number", optionalSession, route(async (request, response) => {
    if (!RECEIPT_NUMBER.test(request.params.number)) throw notFound("Receipt");
    const user = response.locals.user;
    const receipt = await readReceipt(db, {
      number: request.params.number,
      token: typeof request.query.t === "string" ? request.query.t : null,
      secret: context.secret, siteUrl: context.siteUrl, brand: context.brand,
      // The order's own guest token also opens its receipt (D-144), so guests reach it from their order page.
      authorised: async (row) => Boolean(user && (user.role === "admin" || row.customer_id === user.id || row.distributor_id === user.id))
        || sameToken(orderToken(context.secret, row.order_id), request.get("x-order-token")),
    });
    response.json({ receipt });
  }));

  return router;
}
