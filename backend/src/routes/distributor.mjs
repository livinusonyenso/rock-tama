import express from "express";
import { HttpError, json, notFound, paged, pagination, route } from "../http.mjs";
import { boolean, coordinates, integer, object, onlyKeys, oneOf, state, states, text, uuid } from "../validate.mjs";
import { sendAssignmentNotices } from "../commerce/assignment.mjs";
import { audit } from "../commerce/audit.mjs";
import { withTransaction } from "../commerce/db.mjs";
import { ORDER_NUMBER } from "../commerce/ids.mjs";
import { cancelOrder, listColumns, listRow, lockOrder, orderView } from "../commerce/orders.mjs";
import { acceptOrder } from "../commerce/payments.mjs";
import { ORDER_STATUSES, driverAvailability, DRIVER_ACTIVE_STATUSES } from "../commerce/status.mjs";
import { assignManually, tryMatch } from "../logistics/allocation.mjs";
import { actorOf } from "./guards.mjs";

const profileRow = (row) => row && ({
  businessName: row.business_name, pickupAddress: row.pickup_address, pickupState: row.pickup_state, pickupLat: row.pickup_lat, pickupLng: row.pickup_lng,
  coverageStates: row.coverage_states, settlementBank: row.settlement_bank, settlementAccountName: row.settlement_account_name,
  settlementAccountNumber: row.settlement_account_number ? `******${row.settlement_account_number.slice(-4)}` : null,
  acceptsOrders: row.accepts_orders, autoAccept: row.auto_accept,
});

/**
 * Distributor API. Tenant isolation: every query is scoped to the signed-in distributor's id taken from the
 * session, never from the request. Profile setup works while the account is pending; everything else needs
 * admin approval.
 */
export function distributorRouter({ db, guards }) {
  const router = express.Router();
  const approved = guards.requireRole("distributor");
  router.use(guards.requireSession);

  router.get("/profile", guards.requireAccount("distributor"), route(async (_request, response) => {
    const { rows: [row] } = await db.query("SELECT * FROM commerce.distributors WHERE user_id = $1", [response.locals.user.id]);
    response.json({ status: response.locals.user.status, profile: profileRow(row) ?? null });
  }));

  router.put("/profile", guards.requireAccount("distributor"), ...json(), route(async (request, response) => {
    const body = onlyKeys(object(request.body), ["businessName", "pickupAddress", "pickupState", "pickupLat", "pickupLng", "coverageStates", "settlementBank", "settlementAccountName", "settlementAccountNumber", "acceptsOrders", "autoAccept"]);
    const pickup = coordinates(body, "pickupLat", "pickupLng");
    const values = [
      response.locals.user.id,
      text(body.businessName, "businessName", { min: 2, max: 150 }),
      text(body.pickupAddress, "pickupAddress", { min: 5, max: 200 }),
      state(body.pickupState, "pickupState"),
      pickup.lat, pickup.lng,
      states(body.coverageStates ?? [], "coverageStates"),
      text(body.settlementBank, "settlementBank", { min: 2, max: 80, optional: true }) ?? null,
      text(body.settlementAccountName, "settlementAccountName", { min: 2, max: 120, optional: true }) ?? null,
      text(body.settlementAccountNumber, "settlementAccountNumber", { pattern: /^[0-9]{10}$/, optional: true }) ?? null,
      boolean(body.acceptsOrders, "acceptsOrders", { optional: true }) ?? true,
      boolean(body.autoAccept, "autoAccept", { optional: true }) ?? true,
    ];
    const { rows: [row] } = await db.query(
      `INSERT INTO commerce.distributors (user_id, business_name, pickup_address, pickup_state, pickup_lat, pickup_lng, coverage_states,
         settlement_bank, settlement_account_name, settlement_account_number, accepts_orders, auto_accept)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10, NULL), $11, $12)
       ON CONFLICT (user_id) DO UPDATE SET business_name = EXCLUDED.business_name, pickup_address = EXCLUDED.pickup_address,
         pickup_state = EXCLUDED.pickup_state, pickup_lat = EXCLUDED.pickup_lat, pickup_lng = EXCLUDED.pickup_lng,
         coverage_states = EXCLUDED.coverage_states, settlement_bank = EXCLUDED.settlement_bank,
         settlement_account_name = EXCLUDED.settlement_account_name,
         settlement_account_number = coalesce(EXCLUDED.settlement_account_number, commerce.distributors.settlement_account_number),
         accepts_orders = EXCLUDED.accepts_orders, auto_accept = EXCLUDED.auto_accept, updated_at = statement_timestamp()
       RETURNING *`,
      values,
    );
    await audit(db, actorOf(response.locals.user), "distributor.profile", "distributor", response.locals.user.id, { settlementChanged: values[9] !== null });
    response.json({ profile: profileRow(row) });
  }));

  router.use(approved, route(async (_request, response, next) => {
    const { rowCount } = await db.query("SELECT 1 FROM commerce.distributors WHERE user_id = $1", [response.locals.user.id]);
    if (rowCount === 0) throw new HttpError(409, "profile_required", "Complete your business profile first.");
    next();
  }));

  router.get("/dashboard", route(async (_request, response) => {
    const id = response.locals.user.id;
    const [byStatus, sales, stock, drivers, recent, settlements] = await Promise.all([
      db.query("SELECT status, count(*) FROM commerce.orders WHERE distributor_id = $1 GROUP BY status", [id]),
      db.query(
        `SELECT coalesce(sum(o.subtotal_kobo), 0) AS revenue, coalesce(sum(o.commission_kobo), 0) AS commission, count(*) AS paid_orders,
                coalesce(sum(o.subtotal_kobo) FILTER (WHERE o.created_at >= date_trunc('month', statement_timestamp())), 0) AS revenue_this_month
         FROM commerce.orders AS o WHERE o.distributor_id = $1 AND EXISTS (SELECT 1 FROM commerce.payments AS p WHERE p.order_id = o.id AND p.status = 'paid')
           AND o.status <> 'cancelled'`,
        [id],
      ),
      db.query(
        `SELECT s.product_id, p.name, p.detail, s.on_hand, s.reserved, s.low_stock_threshold, s.available
         FROM commerce.stock AS s JOIN commerce.products AS p ON p.id = s.product_id WHERE s.distributor_id = $1 ORDER BY p.size_ml, p.bottles_per_unit`,
        [id],
      ),
      db.query("SELECT count(*) FROM commerce.drivers WHERE distributor_id = $1", [id]),
      db.query(`SELECT ${listColumns} FROM commerce.orders AS o WHERE o.distributor_id = $1 ORDER BY o.created_at DESC LIMIT 8`, [id]),
      db.query("SELECT coalesce(sum(net_kobo), 0) AS pending FROM commerce.settlements WHERE distributor_id = $1 AND status = 'pending'", [id]),
    ]);
    const deliveries = await db.query(
      `SELECT count(*) FILTER (WHERE o.status = 'delivered') AS delivered,
              avg(extract(epoch FROM dl.delivered_at - dl.assigned_at) / 60) FILTER (WHERE dl.delivered_at IS NOT NULL) AS avg_minutes
       FROM commerce.orders AS o JOIN commerce.deliveries AS dl ON dl.order_id = o.id WHERE o.distributor_id = $1`,
      [id],
    );
    response.json({
      ordersByStatus: Object.fromEntries(ORDER_STATUSES.map((status) => [status, byStatus.rows.find((row) => row.status === status)?.count ?? 0])),
      sales: { revenueKobo: sales.rows[0].revenue, revenueThisMonthKobo: sales.rows[0].revenue_this_month, commissionKobo: sales.rows[0].commission, paidOrders: sales.rows[0].paid_orders },
      pendingSettlementKobo: settlements.rows[0].pending,
      inventory: stock.rows.map((row) => ({ productId: row.product_id, name: row.name, detail: row.detail, onHand: row.on_hand, reserved: row.reserved, free: row.on_hand - row.reserved, low: row.on_hand - row.reserved <= row.low_stock_threshold, available: row.available })),
      ownDrivers: drivers.rows[0].count,
      deliveryPerformance: { delivered: deliveries.rows[0].delivered, averageMinutesFromAssignment: deliveries.rows[0].avg_minutes == null ? null : Math.round(deliveries.rows[0].avg_minutes) },
      recentOrders: recent.rows.map(listRow),
    });
  }));

  router.get("/stock", route(async (_request, response) => {
    const { rows } = await db.query(
      `SELECT p.id, p.name, p.detail, p.price_kobo, p.active, s.on_hand, s.reserved, s.low_stock_threshold, s.min_order_qty, s.available
       FROM commerce.products AS p LEFT JOIN commerce.stock AS s ON s.product_id = p.id AND s.distributor_id = $1
       WHERE p.active ORDER BY p.size_ml, p.bottles_per_unit`,
      [response.locals.user.id],
    );
    response.json({ stock: rows.map((row) => ({ productId: row.id, name: row.name, detail: row.detail, priceKobo: row.price_kobo, onHand: row.on_hand ?? 0, reserved: row.reserved ?? 0, lowStockThreshold: row.low_stock_threshold ?? 0, minOrderQty: row.min_order_qty ?? 1, available: row.available ?? false, listed: row.on_hand != null })) });
  }));

  // Stock changes: either set onHand absolutely or adjust by a delta. The reserved <= on_hand check rejects
  // changes that would drop below units already held by unpaid orders.
  router.put("/stock/:productId", ...json(), route(async (request, response) => {
    const body = onlyKeys(object(request.body), ["onHand", "adjustBy", "lowStockThreshold", "minOrderQty", "available"]);
    if ((body.onHand === undefined) === (body.adjustBy === undefined) && body.onHand !== undefined) throw new HttpError(400, "invalid_input", "Send onHand or adjustBy, not both.");
    const productId = text(request.params.productId, "productId", { pattern: /^[a-z0-9][a-z0-9-]{1,39}$/ });
    const id = response.locals.user.id;
    const onHand = integer(body.onHand, "onHand", { min: 0, max: 1_000_000, optional: true });
    const adjustBy = integer(body.adjustBy, "adjustBy", { min: -1_000_000, max: 1_000_000, optional: true });
    const row = await withTransaction(db, async (tx) => {
      const { rowCount } = await tx.query("SELECT 1 FROM commerce.products WHERE id = $1 AND active", [productId]);
      if (rowCount === 0) throw notFound("Product");
      await tx.query("INSERT INTO commerce.stock (distributor_id, product_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, productId]);
      const { rows: [current] } = await tx.query("SELECT * FROM commerce.stock WHERE distributor_id = $1 AND product_id = $2 FOR UPDATE", [id, productId]);
      const next = onHand ?? current.on_hand + (adjustBy ?? 0);
      if (next < current.reserved) throw new HttpError(409, "below_reserved", `${current.reserved} units are reserved by unpaid orders; stock cannot go below that.`);
      const { rows: [updated] } = await tx.query(
        `UPDATE commerce.stock SET on_hand = $3, low_stock_threshold = coalesce($4, low_stock_threshold), min_order_qty = coalesce($5, min_order_qty),
           available = coalesce($6, available), updated_at = statement_timestamp() WHERE distributor_id = $1 AND product_id = $2 RETURNING *`,
        [id, productId, next, integer(body.lowStockThreshold, "lowStockThreshold", { min: 0, max: 1_000_000, optional: true }) ?? null,
          integer(body.minOrderQty, "minOrderQty", { min: 1, max: 10_000, optional: true }) ?? null, boolean(body.available, "available", { optional: true }) ?? null],
      );
      if (next !== current.on_hand) {
        await tx.query(
          "INSERT INTO commerce.stock_movements (distributor_id, product_id, kind, quantity, actor_id) VALUES ($1, $2, 'adjust', $3, $1)",
          [id, productId, next - current.on_hand],
        );
      }
      return updated;
    });
    response.json({ stock: { productId, onHand: row.on_hand, reserved: row.reserved, lowStockThreshold: row.low_stock_threshold, minOrderQty: row.min_order_qty, available: row.available } });
  }));

  router.get("/orders", route(async (request, response) => {
    const page = pagination(request.query);
    const status = oneOf(request.query.status, "status", ORDER_STATUSES, { optional: true }) ?? null;
    const search = typeof request.query.q === "string" && request.query.q.trim() ? `%${request.query.q.trim().slice(0, 60)}%` : null;
    const { rows } = await db.query(
      `SELECT ${listColumns}, count(*) OVER () AS total FROM commerce.orders AS o
       WHERE o.distributor_id = $1 AND ($2::text IS NULL OR o.status = $2) AND ($3::text IS NULL OR o.order_number ILIKE $3 OR o.contact_name ILIKE $3)
       ORDER BY o.created_at DESC LIMIT $4 OFFSET $5`,
      [response.locals.user.id, status, search, page.limit, page.offset],
    );
    response.json(paged(rows.map(listRow), rows[0]?.total ?? 0, page));
  }));

  async function ownOrderId(request, response) {
    if (!ORDER_NUMBER.test(request.params.number)) throw notFound("Order");
    const { rows: [row] } = await db.query("SELECT id FROM commerce.orders WHERE order_number = $1 AND distributor_id = $2", [request.params.number, response.locals.user.id]);
    if (!row) throw notFound("Order");
    return row.id;
  }

  router.get("/orders/:number", route(async (request, response) => {
    response.json({ order: await orderView(db, await ownOrderId(request, response), "distributor") });
  }));

  router.post("/orders/:number/accept", route(async (request, response) => {
    const id = await ownOrderId(request, response);
    await withTransaction(db, async (tx) => {
      const order = await lockOrder(tx, "id", id);
      if (order.status !== "paid") throw new HttpError(409, "invalid_transition", "Only paid orders waiting for acceptance can be accepted.");
      await acceptOrder(tx, order, actorOf(response.locals.user));
      // Accepting confirms the assignment (D-149); a no-op when the notices already went out at payment.
      await sendAssignmentNotices(tx, order);
    });
    await tryMatch(db, id);
    response.json({ order: await orderView(db, id, "distributor") });
  }));

  router.post("/orders/:number/reject", ...json(), route(async (request, response) => {
    const id = await ownOrderId(request, response);
    const reason = text(onlyKeys(object(request.body), ["reason"]).reason, "reason", { min: 3, max: 300 });
    await withTransaction(db, async (tx) => {
      const order = await lockOrder(tx, "id", id);
      if (!["paid", "processing", "awaiting_driver"].includes(order.status)) throw new HttpError(409, "not_cancellable", "This order can no longer be rejected.");
      await cancelOrder(tx, order, actorOf(response.locals.user), `rejected by distributor: ${reason}`);
    });
    response.json({ order: await orderView(db, id, "distributor") });
  }));

  router.post("/orders/:number/assign", ...json(), route(async (request, response) => {
    await ownOrderId(request, response);
    const driverId = uuid(onlyKeys(object(request.body), ["driverId"]).driverId, "driverId");
    const result = await assignManually(db, { actor: actorOf(response.locals.user), orderNumber: request.params.number, driverId, distributorId: response.locals.user.id });
    response.json({ assignment: result });
  }));

  router.post("/orders/:number/request-driver", route(async (request, response) => {
    const id = await ownOrderId(request, response);
    await db.query("UPDATE commerce.deliveries SET next_match_at = statement_timestamp() WHERE order_id = $1 AND driver_id IS NULL", [id]);
    response.json({ match: await tryMatch(db, id) });
  }));

  router.get("/drivers", route(async (_request, response) => {
    const { rows } = await db.query(
      `SELECT dr.user_id, u.name, u.phone, u.vehicle_type, u.status, dr.online, dr.capacity_units,
              array(SELECT o.status FROM commerce.deliveries AS dl JOIN commerce.orders AS o ON o.id = dl.order_id
                    WHERE dl.driver_id = dr.user_id AND o.status = ANY($2::text[])) AS active
       FROM commerce.drivers AS dr JOIN auth.users AS u ON u.id = dr.user_id WHERE dr.distributor_id = $1 ORDER BY u.name`,
      [response.locals.user.id, DRIVER_ACTIVE_STATUSES],
    );
    response.json({ drivers: rows.map((row) => ({ id: row.user_id, name: row.name, phone: row.phone, vehicleType: row.vehicle_type, accountStatus: row.status, availability: driverAvailability(row.online, row.active), capacityUnits: row.capacity_units })) });
  }));

  router.get("/settlements", route(async (_request, response) => {
    const { rows } = await db.query(
      "SELECT id, period_start, period_end, order_count, gross_kobo, commission_kobo, net_kobo, status, paid_reference, paid_at FROM commerce.settlements WHERE distributor_id = $1 ORDER BY period_start DESC",
      [response.locals.user.id],
    );
    response.json({ settlements: rows });
  }));

  return router;
}
