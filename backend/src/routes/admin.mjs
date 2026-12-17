import express from "express";
import { HttpError, json, notFound, paged, pagination, route } from "../http.mjs";
import { boolean, date, integer, object, onlyKeys, oneOf, phone, text, uuid } from "../validate.mjs";
import { audit } from "../commerce/audit.mjs";
import { withTransaction } from "../commerce/db.mjs";
import { ORDER_NUMBER, PAYMENT_REFERENCE } from "../commerce/ids.mjs";
import { cancelOrder, listColumns, listRow, lockOrder, orderView } from "../commerce/orders.mjs";
import { NOTIFICATION_CHANNELS } from "../commerce/notify.mjs";
import { applyVerification } from "../commerce/payments.mjs";
import { SETTING_KEYS, getSettings, updateSetting } from "../commerce/settings.mjs";
import { DRIVER_ACTIVE_STATUSES, ORDER_STATUSES, STATUS_LABELS, driverAvailability } from "../commerce/status.mjs";
import {
  advanceOutsideDelivery, assignManually, assignOutsideDriver, completeOutsideDelivery, driverOptions, releaseOutsideDriver, resetDeliveryCode, tryMatch,
} from "../logistics/allocation.mjs";
import { actorOf } from "./guards.mjs";

const ROLES = ["customer", "driver", "distributor", "admin"];
const ACCOUNT_STATUSES = ["pending", "approved", "suspended", "rejected"];
const NOTIFICATION_STATUSES = ["pending", "sent", "sandbox", "failed", "skipped"];

function period(query) {
  const from = date(query.from, "from", { optional: true }) ?? new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const to = date(query.to, "to", { optional: true }) ?? new Date().toISOString().slice(0, 10);
  if (to < from) throw new HttpError(400, "invalid_input", "`to` must not be before `from`.");
  return { from, to };
}

const csvCell = (value) => {
  const textValue = value == null ? "" : String(value);
  // Neutralise spreadsheet formulas, then quote.
  const safe = /^[=+\-@\t\r]/.test(textValue) ? `'${textValue}` : textValue;
  return `"${safe.replaceAll('"', '""')}"`;
};

/** Admin API. Every route requires an approved admin; every change is written to the audit log. */
export function adminRouter({ db, guards, context }) {
  const router = express.Router();
  router.use(guards.requireSession, guards.requireRole("admin"));
  const actor = (response) => actorOf(response.locals.user);

  // ── Users ────────────────────────────────────────────────────────────────────────────────
  router.get("/users", route(async (request, response) => {
    const page = pagination(request.query);
    const role = oneOf(request.query.role, "role", ROLES, { optional: true }) ?? null;
    const status = oneOf(request.query.status, "status", ACCOUNT_STATUSES, { optional: true }) ?? null;
    const raw = typeof request.query.q === "string" ? request.query.q.trim().slice(0, 80) : "";
    const search = raw ? `%${raw}%` : null;
    const { rows } = await db.query(
      `SELECT id, email, name, company, phone, location, role, status, vehicle_type, created_at, count(*) OVER () AS total FROM auth.users
       WHERE ($1::text IS NULL OR role = $1) AND ($2::text IS NULL OR status = $2)
         AND ($3::text IS NULL OR email ILIKE $3 OR name ILIKE $3 OR company ILIKE $3 OR phone ILIKE $3 OR id::text = $4)
       ORDER BY created_at DESC LIMIT $5 OFFSET $6`,
      [role, status, search, raw || null, page.limit, page.offset],
    );
    response.json(paged(rows.map(({ total: _total, vehicle_type: vehicleType, created_at: createdAt, ...user }) => ({ ...user, vehicleType, createdAt })), rows[0]?.total ?? 0, page));
  }));

  router.post("/users/:id/status", ...json(), route(async (request, response) => {
    const body = onlyKeys(object(request.body), ["status", "reason"]);
    const target = uuid(request.params.id, "id");
    const status = oneOf(body.status, "status", ["approved", "suspended", "rejected"]);
    const reason = text(body.reason, "reason", { min: 3, max: 300, optional: status === "approved" }) ?? null;
    const { rows: [row] } = await db.query("SELECT auth.set_account_status($1, $2, $3, $4) AS previous", [response.locals.user.id, target, status, reason]);
    if (row.previous === null) throw notFound("User");
    if (status === "suspended") await db.query("UPDATE commerce.drivers SET online = false WHERE user_id = $1", [target]);
    response.json({ user: { id: target, status, previousStatus: row.previous } });
  }));

  // Platform drivers can be handed to a distributor (distributor-managed) or back to the platform.
  router.put("/drivers/:id/owner", ...json(), route(async (request, response) => {
    const driverId = uuid(request.params.id, "id");
    const distributorId = request.body?.distributorId == null ? null : uuid(request.body.distributorId, "distributorId");
    const { rowCount } = await db.query("UPDATE commerce.drivers SET distributor_id = $2, updated_at = statement_timestamp() WHERE user_id = $1", [driverId, distributorId]);
    if (rowCount === 0) throw notFound("Driver");
    await audit(db, actor(response), "driver.owner", "user", driverId, { distributorId });
    response.json({ driver: { id: driverId, distributorId } });
  }));

  // ── Purchase lookup ─────────────────────────────────────────────────────────────────────
  // One box: order number, receipt number, payment reference, customer id/email/phone.
  router.get("/lookup", route(async (request, response) => {
    const q = text(request.query.q, "q", { min: 3, max: 120 });
    const upper = q.toUpperCase();
    const { rows } = await db.query(
      `SELECT DISTINCT o.id, o.created_at FROM commerce.orders AS o
       LEFT JOIN commerce.payments AS p ON p.order_id = o.id
       LEFT JOIN commerce.receipts AS r ON r.order_id = o.id
       WHERE o.order_number = $1 OR p.reference = $1 OR r.receipt_number = $1
          OR o.customer_id::text = $2 OR lower(o.contact_email) = lower($2) OR o.contact_phone = $2
       ORDER BY o.created_at DESC LIMIT 20`,
      [upper, q],
    );
    if (rows.length === 1) return response.json({ match: "single", order: await orderView(db, rows[0].id, "admin") });
    const { rows: list } = await db.query(`SELECT ${listColumns} FROM commerce.orders AS o WHERE o.id = ANY($1::uuid[]) ORDER BY o.created_at DESC`, [rows.map((row) => row.id)]);
    return response.json({ match: list.length ? "multiple" : "none", orders: list.map(listRow) });
  }));

  // ── Orders ──────────────────────────────────────────────────────────────────────────────
  router.get("/orders", route(async (request, response) => {
    const page = pagination(request.query);
    const filters = [
      oneOf(request.query.status, "status", ORDER_STATUSES, { optional: true }) ?? null,
      request.query.distributorId ? uuid(request.query.distributorId, "distributorId") : null,
      request.query.customerId ? uuid(request.query.customerId, "customerId") : null,
      request.query.driverId ? uuid(request.query.driverId, "driverId") : null,
      oneOf(request.query.paymentStatus, "paymentStatus", ["pending", "paid", "failed", "invalid"], { optional: true }) ?? null,
      request.query.needsReview === "true",
    ];
    const { rows } = await db.query(
      `SELECT ${listColumns}, count(*) OVER () AS total FROM commerce.orders AS o
       WHERE ($1::text IS NULL OR o.status = $1) AND ($2::uuid IS NULL OR o.distributor_id = $2) AND ($3::uuid IS NULL OR o.customer_id = $3)
         AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM commerce.deliveries AS dl WHERE dl.order_id = o.id AND dl.driver_id = $4))
         AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM commerce.payments AS p WHERE p.order_id = o.id AND p.status = $5))
         AND (NOT $6 OR o.needs_review)
       ORDER BY o.created_at DESC LIMIT $7 OFFSET $8`,
      [...filters, page.limit, page.offset],
    );
    response.json(paged(rows.map(listRow), rows[0]?.total ?? 0, page));
  }));

  async function orderId(number) {
    if (!ORDER_NUMBER.test(number)) throw notFound("Order");
    const { rows: [row] } = await db.query("SELECT id FROM commerce.orders WHERE order_number = $1", [number]);
    if (!row) throw notFound("Order");
    return row.id;
  }

  router.get("/orders/:number", route(async (request, response) => {
    response.json({ order: await orderView(db, await orderId(request.params.number), "admin") });
  }));

  // ── Notification delivery (D-149) ──────────────────────────────────────────────────────────
  // External messages only (email; sandboxed SMS/WhatsApp/push). In-app rows are account inboxes, not deliveries.
  // The payload is not returned: only the order it belongs to.
  router.get("/notifications", route(async (request, response) => {
    const page = pagination(request.query);
    const status = oneOf(request.query.status, "status", NOTIFICATION_STATUSES, { optional: true }) ?? null;
    const channel = oneOf(request.query.channel, "channel", NOTIFICATION_CHANNELS, { optional: true }) ?? null;
    const order = typeof request.query.orderNumber === "string" && ORDER_NUMBER.test(request.query.orderNumber) ? request.query.orderNumber : null;
    if (request.query.orderNumber !== undefined && !order) throw new HttpError(400, "invalid_input", "`orderNumber` is not an order number.");
    const { rows } = await db.query(
      `SELECT n.id, n.event, n.channel, n.status, n.attempts, n.last_error, n.next_attempt_at, n.sent_at, n.provider_message_id, n.created_at,
              n.payload->>'orderNumber' AS order_number, coalesce(n.address, CASE WHEN n.channel = 'email' THEN u.email ELSE u.phone END) AS address,
              u.role AS recipient_role, count(*) OVER () AS total
       FROM commerce.notifications AS n LEFT JOIN auth.users AS u ON u.id = n.user_id
       WHERE n.channel <> 'in_app' AND ($1::text IS NULL OR n.status = $1) AND ($2::text IS NULL OR n.channel = $2)
         AND ($3::text IS NULL OR n.payload->>'orderNumber' = $3)
       ORDER BY n.created_at DESC, n.id DESC LIMIT $4 OFFSET $5`,
      [status, channel, order, page.limit, page.offset],
    );
    response.json(paged(rows.map((row) => ({
      id: Number(row.id), event: row.event, channel: row.channel, status: row.status, attempts: row.attempts, lastError: row.last_error,
      nextAttemptAt: row.status === "pending" ? row.next_attempt_at : null, sentAt: row.sent_at, providerMessageId: row.provider_message_id,
      createdAt: row.created_at, orderNumber: row.order_number, address: row.address, recipientRole: row.recipient_role ?? "guest",
    })), rows[0]?.total ?? 0, page));
  }));

  // D-151: drivers for the admin picker, each eligible, assignable after contact (offline) or not, with the reason.
  router.get("/orders/:number/drivers", route(async (request, response) => {
    if (!ORDER_NUMBER.test(request.params.number)) throw notFound("Order");
    response.json(await driverOptions(db, request.params.number));
  }));

  router.post("/orders/:number/assign", ...json(), route(async (request, response) => {
    const body = onlyKeys(object(request.body), ["driverId", "override", "note"]);
    const driverId = uuid(body.driverId, "driverId");
    // D-154: override waives every rule but the delivery limit and needs a note for the audit trail.
    const override = body.override === true;
    const note = text(body.note, "note", { min: 3, max: 300, optional: !override }) ?? null;
    response.json({ assignment: await assignManually(db, { actor: actor(response), orderNumber: request.params.number, driverId, override, note }) });
  }));

  // D-154: a driver arranged by phone who has no account. The admin records each step for them.
  router.post("/orders/:number/outside-driver", ...json(), route(async (request, response) => {
    if (!ORDER_NUMBER.test(request.params.number)) throw notFound("Order");
    const body = onlyKeys(object(request.body), ["name", "phone", "note"]);
    const name = text(body.name, "name", { min: 2, max: 100 });
    const driverPhone = phone(body.phone, "phone");
    const note = text(body.note, "note", { min: 3, max: 300 });
    await assignOutsideDriver(db, { actor: actor(response), orderNumber: request.params.number, name, phone: driverPhone, note });
    response.json({ order: await orderView(db, await orderId(request.params.number), "admin") });
  }));

  router.post("/orders/:number/outside-driver/release", ...json(), route(async (request, response) => {
    if (!ORDER_NUMBER.test(request.params.number)) throw notFound("Order");
    const note = text(onlyKeys(object(request.body), ["note"]).note, "note", { min: 3, max: 300 });
    await releaseOutsideDriver(db, { actor: actor(response), orderNumber: request.params.number, note });
    response.json({ order: await orderView(db, await orderId(request.params.number), "admin") });
  }));

  router.post("/orders/:number/outside-driver/progress", ...json(), route(async (request, response) => {
    if (!ORDER_NUMBER.test(request.params.number)) throw notFound("Order");
    const to = oneOf(onlyKeys(object(request.body), ["to"]).to, "to", ["picking_up", "out_for_delivery"]);
    await advanceOutsideDelivery(db, actor(response), request.params.number, to);
    response.json({ order: await orderView(db, await orderId(request.params.number), "admin") });
  }));

  router.post("/orders/:number/outside-driver/deliver", ...json(), route(async (request, response) => {
    if (!ORDER_NUMBER.test(request.params.number)) throw notFound("Order");
    const otp = text(onlyKeys(object(request.body), ["otp"]).otp, "otp", { pattern: /^[0-9]{6}$/ });
    await completeOutsideDelivery(db, actor(response), request.params.number, otp);
    response.json({ order: await orderView(db, await orderId(request.params.number), "admin") });
  }));

  router.post("/orders/:number/rematch", route(async (request, response) => {
    const id = await orderId(request.params.number);
    await db.query("UPDATE commerce.deliveries SET next_match_at = statement_timestamp() WHERE order_id = $1 AND driver_id IS NULL", [id]);
    response.json({ match: await tryMatch(db, id) });
  }));

  router.post("/orders/:number/cancel", ...json(), route(async (request, response) => {
    const id = await orderId(request.params.number);
    const reason = text(onlyKeys(object(request.body), ["reason"]).reason, "reason", { min: 3, max: 300 });
    await withTransaction(db, async (tx) => cancelOrder(tx, await lockOrder(tx, "id", id), actor(response), reason));
    response.json({ order: await orderView(db, id, "admin") });
  }));

  router.post("/orders/:number/resolve", ...json(), route(async (request, response) => {
    const id = await orderId(request.params.number);
    const note = text(onlyKeys(object(request.body), ["note"]).note, "note", { min: 3, max: 300 });
    await db.query("UPDATE commerce.orders SET needs_review = false, updated_at = statement_timestamp() WHERE id = $1", [id]);
    await audit(db, actor(response), "order.resolved", "order", request.params.number, { note });
    response.json({ order: await orderView(db, id, "admin") });
  }));

  router.post("/orders/:number/reset-delivery-code", route(async (request, response) => {
    await resetDeliveryCode(db, actor(response), request.params.number);
    response.status(204).end();
  }));

  // ── Payments ────────────────────────────────────────────────────────────────────────────
  router.get("/payments", route(async (request, response) => {
    const page = pagination(request.query);
    const status = oneOf(request.query.status, "status", ["pending", "paid", "failed", "invalid"], { optional: true }) ?? null;
    const provider = oneOf(request.query.provider, "provider", ["paystack", "test", "bank_transfer"], { optional: true }) ?? null;
    const { rows } = await db.query(
      `SELECT p.reference, p.provider, p.amount_kobo, p.status, p.channel, p.verified_at, p.transfer_narration, p.transfer_submitted_at, p.failure_reason,
              p.created_at, o.order_number, o.contact_name, count(*) OVER () AS total
       FROM commerce.payments AS p JOIN commerce.orders AS o ON o.id = p.order_id
       WHERE ($1::text IS NULL OR p.status = $1) AND ($2::text IS NULL OR p.provider = $2)
       ORDER BY p.created_at DESC LIMIT $3 OFFSET $4`,
      [status, provider, page.limit, page.offset],
    );
    response.json(paged(rows.map(({ total: _total, ...row }) => row), rows[0]?.total ?? 0, page));
  }));

  // A person checks the bank statement; the amount they saw must equal the order total or nothing is paid.
  router.post("/payments/:reference/verify-transfer", ...json(), route(async (request, response) => {
    const reference = request.params.reference;
    if (!PAYMENT_REFERENCE.test(reference)) throw notFound("Payment");
    const body = onlyKeys(object(request.body), ["amountKobo", "bankReference"]);
    const amountKobo = integer(body.amountKobo, "amountKobo", { min: 1 });
    const bankReference = text(body.bankReference, "bankReference", { min: 3, max: 80 });
    const { rows: [payment] } = await db.query("SELECT provider FROM commerce.payments WHERE reference = $1", [reference]);
    if (!payment || payment.provider !== "bank_transfer") throw notFound("Payment");
    await audit(db, actor(response), "payment.transfer_check", "payment", reference, { amountKobo, bankReference });
    const result = await applyVerification(db, {
      reference, actor: actor(response), secret: context.secret,
      result: { status: "success", amountKobo, currency: "NGN", channel: "bank_transfer", paidAt: null },
    });
    response.json({ payment: result });
  }));

  router.post("/payments/:reference/reject-transfer", ...json(), route(async (request, response) => {
    const reference = request.params.reference;
    if (!PAYMENT_REFERENCE.test(reference)) throw notFound("Payment");
    const reason = text(onlyKeys(object(request.body), ["reason"]).reason, "reason", { min: 3, max: 300 });
    const { rows: [payment] } = await db.query("SELECT provider FROM commerce.payments WHERE reference = $1", [reference]);
    if (!payment || payment.provider !== "bank_transfer") throw notFound("Payment");
    response.json({ payment: await applyVerification(db, { reference, actor: actor(response), secret: context.secret, result: { status: "failed", reason } }) });
  }));

  // ── Dashboard ───────────────────────────────────────────────────────────────────────────
  // Figures for the admin dashboard (D-148). Sales and orders count only verified, non-test payments on orders
  // that were not cancelled, by verification day (UTC), the same rule as the finance summary. The previous period
  // is the same number of days immediately before, for the "vs previous" change.
  router.get("/dashboard", route(async (request, response) => {
    const days = request.query.days === undefined ? 30 : integer(Number(request.query.days), "days", { min: 7, max: 90 });
    const paidOrders = `FROM commerce.orders AS o JOIN commerce.payments AS p ON p.order_id = o.id AND p.status = 'paid' AND p.provider <> 'test'
      WHERE o.status <> 'cancelled'`;
    const { rows: [totals] } = await db.query(
      `SELECT coalesce(sum(o.total_kobo) FILTER (WHERE p.verified_at >= current_date - ($1::int - 1)), 0) AS sales,
              coalesce(sum(o.total_kobo) FILTER (WHERE p.verified_at < current_date - ($1::int - 1)), 0) AS previous_sales,
              count(*) FILTER (WHERE p.verified_at >= current_date - ($1::int - 1)) AS orders,
              count(*) FILTER (WHERE p.verified_at < current_date - ($1::int - 1)) AS previous_orders
       ${paidOrders} AND p.verified_at >= current_date - (2 * $1::int - 1)`,
      [days],
    );
    const { rows: daily } = await db.query(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS day, coalesce(sum(x.total_kobo), 0) AS sales, count(x.total_kobo) AS orders
       FROM generate_series(current_date - ($1::int - 1), current_date, interval '1 day') AS d(day)
       LEFT JOIN (SELECT o.total_kobo, p.verified_at::date AS day ${paidOrders}) AS x ON x.day = d.day::date
       GROUP BY d.day ORDER BY d.day`,
      [days],
    );
    // Who placed each paid order in the period: a guest, a signed-in customer, or a distributor (wholesale).
    const { rows: channels } = await db.query(
      `SELECT CASE WHEN u.role = 'distributor' THEN 'distributor' WHEN u.id IS NULL THEN 'guest' ELSE 'customer' END AS channel, count(*) AS orders
       ${paidOrders.replace("WHERE", "LEFT JOIN auth.users AS u ON u.id = o.customer_id WHERE")} AND p.verified_at >= current_date - ($1::int - 1)
       GROUP BY 1 ORDER BY 2 DESC`,
      [days],
    );
    const { rows: [accounts] } = await db.query(
      `SELECT count(*) FILTER (WHERE role = 'customer') AS customers,
              count(*) FILTER (WHERE role = 'customer' AND created_at >= current_date - ($1::int - 1)) AS new_customers,
              count(*) FILTER (WHERE role = 'customer' AND created_at < current_date - ($1::int - 1) AND created_at >= current_date - (2 * $1::int - 1)) AS previous_new_customers,
              count(*) FILTER (WHERE role = 'distributor' AND status = 'pending') AS pending_distributors,
              count(*) FILTER (WHERE role = 'driver' AND status = 'pending') AS pending_drivers
       FROM auth.users`,
      [days],
    );
    const { rows: [stock] } = await db.query(
      "SELECT coalesce(sum(greatest(on_hand - reserved, 0)), 0) AS units FROM commerce.stock WHERE available",
    );
    const { rows: lowStock } = await db.query(
      `SELECT d.business_name, pr.name, pr.detail, greatest(s.on_hand - s.reserved, 0) AS units, s.low_stock_threshold
       FROM commerce.stock AS s JOIN commerce.distributors AS d ON d.user_id = s.distributor_id JOIN commerce.products AS pr ON pr.id = s.product_id
       WHERE s.available AND s.on_hand - s.reserved <= s.low_stock_threshold
       ORDER BY s.on_hand - s.reserved, d.business_name LIMIT 6`,
    );
    const { rows: topProducts } = await db.query(
      `SELECT i.product_id, pr.name, pr.detail, pr.image_path, sum(i.quantity) AS units, sum(i.line_kobo) AS revenue
       ${paidOrders.replace("FROM commerce.orders AS o", "FROM commerce.orders AS o JOIN commerce.order_items AS i ON i.order_id = o.id JOIN commerce.products AS pr ON pr.id = i.product_id")}
         AND p.verified_at >= current_date - ($1::int - 1)
       GROUP BY i.product_id, pr.name, pr.detail, pr.image_path ORDER BY revenue DESC LIMIT 5`,
      [days],
    );
    const { rows: recent } = await db.query(`SELECT ${listColumns} FROM commerce.orders AS o ORDER BY o.created_at DESC LIMIT 6`);
    const { rows: [attention] } = await db.query(
      `SELECT (SELECT count(*) FROM commerce.orders WHERE needs_review) AS needs_review,
              (SELECT count(*) FROM commerce.payments WHERE provider = 'bank_transfer' AND status = 'pending' AND transfer_submitted_at IS NOT NULL) AS transfers_to_check`,
    );
    response.json({
      days,
      sales: { kobo: totals.sales, previousKobo: totals.previous_sales },
      orders: { count: totals.orders, previous: totals.previous_orders },
      customers: { total: accounts.customers, new: accounts.new_customers, previousNew: accounts.previous_new_customers },
      pending: { distributors: accounts.pending_distributors, drivers: accounts.pending_drivers },
      inventory: { availableUnits: stock.units },
      daily: daily.map((row) => ({ date: row.day, salesKobo: row.sales, orders: row.orders })),
      channels: channels.map((row) => ({ channel: row.channel, orders: row.orders })),
      lowStock: lowStock.map((row) => ({ businessName: row.business_name, productName: row.name, productDetail: row.detail, units: row.units, threshold: row.low_stock_threshold })),
      topProducts: topProducts.map((row) => ({ productId: row.product_id, name: row.name, detail: row.detail, imagePath: row.image_path, units: row.units, revenueKobo: row.revenue })),
      recentOrders: recent.map(listRow),
      attention: { needsReview: attention.needs_review, transfersToCheck: attention.transfers_to_check },
    });
  }));

  // ── Finance ─────────────────────────────────────────────────────────────────────────────
  router.get("/finance/summary", route(async (request, response) => {
    const { from, to } = period(request.query);
    const { rows: [totals] } = await db.query(
      `SELECT count(*) FILTER (WHERE p.status = 'paid') AS successful, count(*) FILTER (WHERE p.status = 'failed') AS failed,
              count(*) FILTER (WHERE p.status = 'invalid') AS invalid, count(*) FILTER (WHERE p.status = 'pending') AS pending,
              coalesce(sum(p.amount_kobo) FILTER (WHERE p.status = 'paid' AND p.provider <> 'test'), 0) AS collected,
              coalesce(sum(p.amount_kobo) FILTER (WHERE p.status = 'paid' AND p.provider = 'test'), 0) AS test_collected
       FROM commerce.payments AS p WHERE p.created_at >= $1::date AND p.created_at < $2::date + 1`,
      [from, to],
    );
    const { rows: [revenue] } = await db.query(
      `SELECT coalesce(sum(o.subtotal_kobo), 0) AS product_revenue, coalesce(sum(o.delivery_fee_kobo), 0) AS delivery_fees,
              coalesce(sum(o.commission_kobo), 0) AS commission, count(*) FILTER (WHERE o.needs_review) AS needs_review
       FROM commerce.orders AS o JOIN commerce.payments AS p ON p.order_id = o.id AND p.status = 'paid' AND p.provider <> 'test'
       WHERE o.status <> 'cancelled' AND p.verified_at >= $1::date AND p.verified_at < $2::date + 1`,
      [from, to],
    );
    const { rows: byDistributor } = await db.query(
      `SELECT d.user_id, d.business_name, count(*) AS orders, sum(o.subtotal_kobo) AS gross, sum(o.commission_kobo) AS commission
       FROM commerce.orders AS o JOIN commerce.distributors AS d ON d.user_id = o.distributor_id
       JOIN commerce.payments AS p ON p.order_id = o.id AND p.status = 'paid' AND p.provider <> 'test'
       WHERE o.status <> 'cancelled' AND p.verified_at >= $1::date AND p.verified_at < $2::date + 1
       GROUP BY d.user_id, d.business_name ORDER BY gross DESC`,
      [from, to],
    );
    // Reconciliation: paid payments must match their order totals, and paid orders must have exactly one paid payment.
    const { rows: [recon] } = await db.query(
      `SELECT (SELECT count(*) FROM commerce.payments AS p JOIN commerce.orders AS o ON o.id = p.order_id WHERE p.status = 'paid' AND p.amount_kobo <> o.total_kobo) AS amount_mismatches,
              (SELECT count(*) FROM commerce.orders AS o WHERE o.status NOT IN ('received', 'cancelled')
                 AND NOT EXISTS (SELECT 1 FROM commerce.payments AS p WHERE p.order_id = o.id AND p.status = 'paid')) AS progressed_without_payment,
              (SELECT count(*) FROM commerce.payments WHERE status = 'paid' AND NOT EXISTS (SELECT 1 FROM commerce.receipts AS r WHERE r.payment_id = payments.id)) AS paid_without_receipt`,
    );
    response.json({
      period: { from, to },
      payments: { successful: totals.successful, failed: totals.failed, invalid: totals.invalid, pending: totals.pending, collectedKobo: totals.collected, testCollectedKobo: totals.test_collected },
      revenue: { productKobo: revenue.product_revenue, deliveryFeesKobo: revenue.delivery_fees, commissionKobo: revenue.commission, ordersNeedingReview: revenue.needs_review },
      byDistributor: byDistributor.map((row) => ({ distributorId: row.user_id, businessName: row.business_name, orders: row.orders, grossKobo: row.gross, commissionKobo: row.commission })),
      reconciliation: { amountMismatches: recon.amount_mismatches, progressedWithoutPayment: recon.progressed_without_payment, paidWithoutReceipt: recon.paid_without_receipt },
    });
  }));

  router.get("/finance/report.csv", route(async (request, response) => {
    const { from, to } = period(request.query);
    const { rows } = await db.query(
      `SELECT p.reference, p.provider, p.status, p.amount_kobo, p.channel, p.created_at, p.verified_at, o.order_number, o.status AS order_status,
              o.subtotal_kobo, o.delivery_fee_kobo, o.commission_kobo, d.business_name, r.receipt_number
       FROM commerce.payments AS p JOIN commerce.orders AS o ON o.id = p.order_id JOIN commerce.distributors AS d ON d.user_id = o.distributor_id
       LEFT JOIN commerce.receipts AS r ON r.payment_id = p.id
       WHERE p.created_at >= $1::date AND p.created_at < $2::date + 1 ORDER BY p.created_at`,
      [from, to],
    );
    const header = ["payment_reference", "provider", "payment_status", "amount_ngn", "channel", "created_at", "verified_at", "order_number", "order_status", "subtotal_ngn", "delivery_fee_ngn", "commission_ngn", "distributor", "receipt_number"];
    const ngn = (kobo) => (kobo / 100).toFixed(2);
    const lines = rows.map((row) => [row.reference, row.provider, row.status, ngn(row.amount_kobo), row.channel, row.created_at?.toISOString(), row.verified_at?.toISOString(), row.order_number, row.order_status, ngn(row.subtotal_kobo), ngn(row.delivery_fee_kobo), ngn(row.commission_kobo), row.business_name, row.receipt_number].map(csvCell).join(","));
    await audit(db, actor(response), "finance.export", "report", `${from}..${to}`, { rows: rows.length });
    response.set("Content-Type", "text/csv; charset=utf-8");
    response.set("Content-Disposition", `attachment; filename="rocktama-payments-${from}-${to}.csv"`);
    response.send([header.join(","), ...lines].join("\r\n"));
  }));

  // ── Settlements ─────────────────────────────────────────────────────────────────────────
  router.get("/settlements", route(async (request, response) => {
    const page = pagination(request.query);
    const { rows } = await db.query(
      `SELECT s.*, d.business_name, count(*) OVER () AS total FROM commerce.settlements AS s JOIN commerce.distributors AS d ON d.user_id = s.distributor_id
       ORDER BY s.period_start DESC, d.business_name LIMIT $1 OFFSET $2`,
      [page.limit, page.offset],
    );
    response.json(paged(rows.map(({ total: _total, ...row }) => row), rows[0]?.total ?? 0, page));
  }));

  // Computes what each distributor is owed for delivered, really-paid orders in the period. Records only: no money moves.
  router.post("/settlements/generate", ...json(), route(async (request, response) => {
    const body = onlyKeys(object(request.body), ["from", "to"]);
    const { from, to } = period(body);
    const { rows } = await db.query(
      `INSERT INTO commerce.settlements (distributor_id, period_start, period_end, order_count, gross_kobo, commission_kobo, net_kobo)
       SELECT o.distributor_id, $1::date, $2::date, count(*), sum(o.subtotal_kobo), sum(o.commission_kobo), sum(o.subtotal_kobo) - sum(o.commission_kobo)
       FROM commerce.orders AS o JOIN commerce.deliveries AS dl ON dl.order_id = o.id
       WHERE o.status = 'delivered' AND dl.delivered_at >= $1::date AND dl.delivered_at < $2::date + 1
         AND EXISTS (SELECT 1 FROM commerce.payments AS p WHERE p.order_id = o.id AND p.status = 'paid' AND p.provider <> 'test')
       GROUP BY o.distributor_id
       ON CONFLICT (distributor_id, period_start, period_end) DO NOTHING
       RETURNING id, distributor_id, order_count, net_kobo`,
      [from, to],
    );
    await audit(db, actor(response), "settlement.generate", "settlement", `${from}..${to}`, { created: rows.length });
    response.status(201).json({ created: rows });
  }));

  router.post("/settlements/:id/paid", ...json(), route(async (request, response) => {
    const id = uuid(request.params.id, "id");
    const reference = text(onlyKeys(object(request.body), ["reference"]).reference, "reference", { min: 3, max: 80 });
    const { rows: [row] } = await db.query(
      `UPDATE commerce.settlements SET status = 'paid', paid_reference = $2, paid_at = statement_timestamp(), paid_by = $3
       WHERE id = $1 AND status = 'pending' RETURNING distributor_id, net_kobo`,
      [id, reference, response.locals.user.id],
    );
    if (!row) throw new HttpError(409, "settlement_not_pending", "This settlement is not pending.");
    await audit(db, actor(response), "settlement.paid", "settlement", id, { reference, netKobo: row.net_kobo });
    response.json({ settlement: { id, status: "paid" } });
  }));

  // ── Logistics ───────────────────────────────────────────────────────────────────────────
  router.get("/logistics", route(async (_request, response) => {
    const { rows: drivers } = await db.query(
      `SELECT dr.user_id, u.name, u.phone, u.vehicle_type, u.status, dr.online, dr.lat, dr.lng, dr.location_at, dr.distributor_id, dr.capacity_units,
              array(SELECT o.status FROM commerce.deliveries AS dl JOIN commerce.orders AS o ON o.id = dl.order_id WHERE dl.driver_id = dr.user_id AND o.status = ANY($1::text[])) AS active,
              (SELECT count(*) FROM commerce.deliveries AS dl JOIN commerce.orders AS o ON o.id = dl.order_id WHERE dl.driver_id = dr.user_id AND o.status = 'delivered') AS delivered
       FROM commerce.drivers AS dr JOIN auth.users AS u ON u.id = dr.user_id ORDER BY u.name`,
      [DRIVER_ACTIVE_STATUSES],
    );
    const { rows: queue } = await db.query(
      `SELECT o.order_number, o.delivery_state, o.created_at, dl.match_attempts, dl.next_match_at FROM commerce.deliveries AS dl
       JOIN commerce.orders AS o ON o.id = dl.order_id WHERE o.status = 'awaiting_driver' ORDER BY o.created_at`,
    );
    const { rows: active } = await db.query(
      `SELECT o.order_number, o.status, o.delivery_city, coalesce(u.name, dl.outside_driver_name || ' (outside)') AS driver_name, dl.assigned_at FROM commerce.deliveries AS dl
       JOIN commerce.orders AS o ON o.id = dl.order_id LEFT JOIN auth.users AS u ON u.id = dl.driver_id WHERE o.status = ANY($1::text[]) ORDER BY dl.assigned_at`,
      [DRIVER_ACTIVE_STATUSES],
    );
    response.json({
      drivers: drivers.map((row) => ({ id: row.user_id, name: row.name, phone: row.phone, vehicleType: row.vehicle_type, accountStatus: row.status, availability: driverAvailability(row.online, row.active), location: row.lat == null ? null : { lat: row.lat, lng: row.lng, at: row.location_at }, managedBy: row.distributor_id ?? "platform", capacityUnits: row.capacity_units, delivered: row.delivered })),
      queue: queue.map((row) => ({ orderNumber: row.order_number, deliveryState: row.delivery_state, createdAt: row.created_at, matchAttempts: row.match_attempts, nextMatchAt: row.next_match_at })),
      active: active.map((row) => ({ orderNumber: row.order_number, status: row.status, statusLabel: STATUS_LABELS[row.status], deliveryCity: row.delivery_city, driverName: row.driver_name, assignedAt: row.assigned_at })),
    });
  }));

  // ── Configuration ───────────────────────────────────────────────────────────────────────
  router.get("/settings", route(async (_request, response) => {
    response.json({ settings: await getSettings(db, SETTING_KEYS), payments: context.gateway().kind });
  }));

  router.put("/settings/:key", ...json(), route(async (request, response) => {
    const key = oneOf(request.params.key, "key", SETTING_KEYS);
    const value = await updateSetting(db, response.locals.user.id, key, request.body);
    await audit(db, actor(response), "settings.update", "setting", key, key === "bank_transfer" ? { accountNumberLast4: value.accountNumber.slice(-4) } : value);
    response.json({ key, value });
  }));

  router.get("/products", route(async (_request, response) => {
    const { rows } = await db.query("SELECT * FROM commerce.products ORDER BY size_ml, bottles_per_unit, id");
    response.json({ products: rows });
  }));

  router.put("/products/:id", ...json(), route(async (request, response) => {
    const id = text(request.params.id, "id", { pattern: /^[a-z0-9][a-z0-9-]{1,39}$/ });
    const body = onlyKeys(object(request.body), ["name", "detail", "category", "sizeMl", "bottlesPerUnit", "loadUnits", "priceKobo", "imagePath", "active"]);
    const values = [
      id, text(body.name, "name", { max: 80 }), text(body.detail, "detail", { max: 120 }), oneOf(body.category, "category", ["bottle", "pack", "carton"]),
      integer(body.sizeMl, "sizeMl", { min: 1, max: 100_000 }), integer(body.bottlesPerUnit, "bottlesPerUnit", { min: 1, max: 1000 }),
      integer(body.loadUnits, "loadUnits", { min: 1, max: 1000 }), integer(body.priceKobo, "priceKobo", { min: 1, max: 1_000_000_000, optional: true }) ?? null,
      text(body.imagePath, "imagePath", { pattern: /^\/[A-Za-z0-9/_.-]{1,200}$/, optional: true }) ?? null, boolean(body.active, "active"),
    ];
    const { rows: [row] } = await db.query(
      `INSERT INTO commerce.products (id, name, detail, category, size_ml, bottles_per_unit, load_units, price_kobo, image_path, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, detail = EXCLUDED.detail, category = EXCLUDED.category, size_ml = EXCLUDED.size_ml,
         bottles_per_unit = EXCLUDED.bottles_per_unit, load_units = EXCLUDED.load_units, price_kobo = EXCLUDED.price_kobo,
         image_path = EXCLUDED.image_path, active = EXCLUDED.active, updated_at = statement_timestamp()
       RETURNING *`,
      values,
    );
    await audit(db, actor(response), "product.upsert", "product", id, { priceKobo: row.price_kobo, active: row.active });
    response.json({ product: row });
  }));

  // ── Audit ───────────────────────────────────────────────────────────────────────────────
  router.get("/audit", route(async (request, response) => {
    const page = pagination(request.query);
    const entityType = typeof request.query.entityType === "string" ? request.query.entityType.slice(0, 30) : null;
    const entityId = typeof request.query.entityId === "string" ? request.query.entityId.slice(0, 80) : null;
    const { rows } = await db.query(
      `SELECT a.id, a.action, a.entity_type, a.entity_id, a.detail, a.created_at, u.email AS actor_email, count(*) OVER () AS total
       FROM commerce.audit_log AS a LEFT JOIN auth.users AS u ON u.id = a.actor_id
       WHERE ($1::text IS NULL OR a.entity_type = $1) AND ($2::text IS NULL OR a.entity_id = $2) ORDER BY a.id DESC LIMIT $3 OFFSET $4`,
      [entityType, entityId, page.limit, page.offset],
    );
    response.json(paged(rows.map(({ total: _total, ...row }) => row), rows[0]?.total ?? 0, page));
  }));

  return router;
}
