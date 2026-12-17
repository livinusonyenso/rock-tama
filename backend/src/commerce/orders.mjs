import { randomUUID } from "node:crypto";
import { HttpError, notFound } from "../http.mjs";
import { coordinates, email, object, onlyKeys, phone, state, text, uuid } from "../validate.mjs";
import { audit, orderEvent, SYSTEM } from "./audit.mjs";
import { withTransaction } from "./db.mjs";
import { capabilityToken, orderNumber, sha256 } from "./ids.mjs";
import { releaseStock, reserveStock, restockOrder } from "./inventory.mjs";
import { notify, notifyAdmins } from "./notify.mjs";
import { commission, deliveryFee, normaliseLines, priceLines } from "./pricing.mjs";
import { getSettings } from "./settings.mjs";
import { CANCELLABLE_AFTER_PAYMENT, DRIVER_ACTIVE_STATUSES, STATUS_LABELS, sourcesOf } from "./status.mjs";

async function catalogue(db, productIds) {
  const { rows } = await db.query(
    "SELECT id, name, detail, price_kobo, load_units, active FROM commerce.products WHERE id = ANY($1::text[])",
    [productIds],
  );
  return rows;
}

/**
 * Approved distributors that accept orders, cover the delivery state (pickup state or coverage list) and can
 * supply every line now, and for whom at least one approved driver (platform-managed or their own, online or not:
 * an admin may assign offline drivers, D-151) serves that state, as matching reads it: listed, or no states listed
 * (D-152). Otherwise checkout sends the customer to support
 * before any payment. Best first: same-state pickup, then most free stock.
 */
export async function eligibleDistributors(db, deliveryState, lines) {
  const { rows } = await db.query(
    `SELECT d.user_id AS id, d.business_name, d.pickup_state, d.pickup_lat, d.pickup_lng, d.auto_accept,
            lower(d.pickup_state) = lower($1) AS same_state
     FROM commerce.distributors AS d
     JOIN auth.users AS u ON u.id = d.user_id AND u.role = 'distributor' AND u.status = 'approved'
     WHERE d.accepts_orders
       AND (lower(d.pickup_state) = lower($1) OR EXISTS (SELECT 1 FROM unnest(d.coverage_states) AS c WHERE lower(c) = lower($1)))
       AND EXISTS (
         SELECT 1 FROM commerce.drivers AS dr
         JOIN auth.users AS du ON du.id = dr.user_id AND du.role = 'driver' AND du.status = 'approved'
         WHERE (dr.distributor_id IS NULL OR dr.distributor_id = d.user_id)
           AND (cardinality(dr.service_states) = 0 OR EXISTS (SELECT 1 FROM unnest(dr.service_states) AS s WHERE lower(s) = lower($1))))
       AND NOT EXISTS (
         SELECT 1 FROM unnest($2::text[], $3::integer[]) AS want (product_id, quantity)
         LEFT JOIN commerce.stock AS s ON s.distributor_id = d.user_id AND s.product_id = want.product_id
         WHERE s.product_id IS NULL OR NOT s.available OR s.on_hand - s.reserved < want.quantity OR want.quantity < s.min_order_qty)
     ORDER BY same_state DESC,
       (SELECT coalesce(sum(s.on_hand - s.reserved), 0) FROM commerce.stock AS s WHERE s.distributor_id = d.user_id) DESC,
       d.user_id
     LIMIT 10`,
    [deliveryState, lines.map((line) => line.productId), lines.map((line) => line.quantity)],
  );
  return rows;
}

const publicDistributor = (row) => row && { id: row.id, businessName: row.business_name, pickupState: row.pickup_state };

/** Full price before checkout: subtotal, delivery fee and total, plus the recommended distributor. */
export async function quote(db, body) {
  onlyKeys(body, ["lines", "deliveryState", "distributorId"]);
  const lines = normaliseLines(body.lines);
  const deliveryState = state(body.deliveryState, "deliveryState");
  const chosenId = body.distributorId == null ? null : uuid(body.distributorId, "distributorId");
  const settings = await getSettings(db, ["delivery_fee"]);
  const priced = priceLines(await catalogue(db, lines.map((line) => line.productId)), lines);
  const options = await eligibleDistributors(db, deliveryState, lines);
  const chosen = chosenId ? options.find((option) => option.id === chosenId) : options[0];
  const fee = deliveryFee(settings.delivery_fee, deliveryState, priced.loadUnits);
  return {
    items: priced.items.map(({ loadUnits: _load, ...item }) => item),
    subtotalKobo: priced.subtotalKobo,
    deliveryFeeKobo: fee,
    totalKobo: priced.subtotalKobo + fee,
    deliveryFeeConfigured: settings.delivery_fee?.configured === true,
    distributor: publicDistributor(chosen) ?? null,
    alternatives: options.filter((option) => option !== chosen).map(publicDistributor),
    available: Boolean(chosen),
  };
}

function parseOrderBody(body, user) {
  onlyKeys(body, ["lines", "contact", "delivery", "distributorId"]);
  const contact = onlyKeys(object(body.contact ?? {}, "contact"), ["name", "email", "phone"]);
  const delivery = onlyKeys(object(body.delivery, "delivery"), ["address", "city", "state", "lat", "lng", "notes"]);
  return {
    lines: normaliseLines(body.lines),
    distributorId: body.distributorId == null ? null : uuid(body.distributorId, "distributorId"),
    contact: {
      name: text(contact.name ?? user?.name, "contact.name", { max: 100 }),
      email: email(contact.email ?? user?.email, "contact.email"),
      phone: phone(contact.phone ?? user?.phone, "contact.phone"),
    },
    delivery: {
      address: text(delivery.address, "delivery.address", { min: 5, max: 200 }),
      city: text(delivery.city, "delivery.city", { min: 2, max: 60 }),
      state: state(delivery.state, "delivery.state"),
      notes: text(delivery.notes, "delivery.notes", { min: 0, max: 500, optional: true }) ?? null,
      ...coordinates(delivery),
    },
  };
}

export const orderToken = (secret, orderId) => capabilityToken(secret, "order", orderId);

/**
 * Creates an order with reserved stock. The Idempotency-Key makes retries safe: the same key returns the same
 * order (and the same access token) instead of creating a second one.
 */
export async function createOrder(db, { user, body, idempotencyKey, secret }) {
  if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9_-]{16,80}$/.test(idempotencyKey)) {
    throw new HttpError(400, "idempotency_key_required", "Send an Idempotency-Key header (16–80 letters, digits, _ or -).");
  }
  const input = parseOrderBody(object(body), user);
  const actor = user ? { id: user.id, role: "customer" } : { id: null, role: "guest" };

  return withTransaction(db, async (tx) => {
    const replay = await tx.query("SELECT id, order_number, customer_id FROM commerce.orders WHERE idempotency_key = $1", [idempotencyKey]);
    if (replay.rows[0]) {
      const existing = replay.rows[0];
      if ((existing.customer_id ?? null) !== (user?.id ?? null)) throw new HttpError(409, "idempotency_conflict", "This Idempotency-Key was used for another order.");
      return { orderNumber: existing.order_number, accessToken: orderToken(secret, existing.id), replayed: true };
    }

    const settings = await getSettings(tx, ["delivery_fee", "commission", "reservation"]);
    const priced = priceLines(await catalogue(tx, input.lines.map((line) => line.productId)), input.lines);
    const options = await eligibleDistributors(tx, input.delivery.state, input.lines);
    const distributor = input.distributorId ? options.find((option) => option.id === input.distributorId) : options[0];
    if (!distributor) {
      throw new HttpError(409, input.distributorId ? "distributor_unavailable" : "no_distributor_available",
        input.distributorId ? "That distributor cannot supply this order to your state right now." : "No distributor can supply this order to your state right now.");
    }
    const fee = deliveryFee(settings.delivery_fee, input.delivery.state, priced.loadUnits);
    const id = randomUUID();
    const number = orderNumber();
    const token = orderToken(secret, id);
    const minutes = settings.reservation?.minutes ?? 60;

    const inserted = await tx.query(
      `INSERT INTO commerce.orders (id, order_number, idempotency_key, access_token_hash, customer_id, contact_name, contact_email, contact_phone,
         distributor_id, delivery_address, delivery_city, delivery_state, delivery_lat, delivery_lng, delivery_notes,
         subtotal_kobo, delivery_fee_kobo, total_kobo, commission_kobo, load_units, reservation_expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
               statement_timestamp() + $21::integer * INTERVAL '1 minute')
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [id, number, idempotencyKey, sha256(token), user?.id ?? null, input.contact.name, input.contact.email, input.contact.phone,
        distributor.id, input.delivery.address, input.delivery.city, input.delivery.state, input.delivery.lat, input.delivery.lng, input.delivery.notes,
        priced.subtotalKobo, fee, priced.subtotalKobo + fee, commission(settings.commission, priced.subtotalKobo), priced.loadUnits, minutes],
    );
    if (inserted.rowCount === 0) throw new HttpError(409, "idempotency_in_progress", "This order is already being created. Retry shortly.");
    for (const item of priced.items) {
      await tx.query(
        `INSERT INTO commerce.order_items (order_id, product_id, product_name, product_detail, quantity, unit_price_kobo, line_kobo)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, item.productId, item.name, item.detail, item.quantity, item.unitPriceKobo, item.lineKobo],
      );
    }
    await reserveStock(tx, { orderId: id, distributorId: distributor.id, items: priced.items, actorId: user?.id ?? null });
    await orderEvent(tx, id, null, "received", actor);
    await notify(tx, {
      key: `order.received:${id}`,
      recipient: { userId: user?.id, email: input.contact.email, phone: input.contact.phone },
      event: "order.received",
      payload: { orderNumber: number, totalKobo: priced.subtotalKobo + fee },
    });
    return { orderNumber: number, accessToken: token, replayed: false };
  });
}

/** Locks and returns an order row, or throws 404. */
export async function lockOrder(tx, where, value) {
  const column = { id: "id", number: "order_number" }[where];
  const { rows } = await tx.query(`SELECT * FROM commerce.orders WHERE ${column} = $1 FOR UPDATE`, [value]);
  if (!rows[0]) throw notFound("Order");
  return rows[0];
}

/**
 * The only way an order's status changes. Refuses edges not in status.mjs, so concurrent or replayed actions
 * fail with 409 instead of producing contradictory states.
 */
export async function transitionOrder(tx, order, to, actor, note = null) {
  if (!sourcesOf(to).includes(order.status)) {
    throw new HttpError(409, "invalid_transition", `An order that is ${STATUS_LABELS[order.status].toLowerCase()} cannot become ${STATUS_LABELS[to].toLowerCase()}.`, { from: order.status, to });
  }
  await tx.query("UPDATE commerce.orders SET status = $2, updated_at = statement_timestamp() WHERE id = $1", [order.id, to]);
  await orderEvent(tx, order.id, order.status, to, actor, note);
  const previous = order.status;
  order.status = to;
  return previous;
}

const customerRecipient = (order) => ({ userId: order.customer_id ?? undefined, email: order.contact_email, phone: order.contact_phone });

export async function notifyCustomerStatus(tx, order) {
  await notify(tx, {
    key: `order.status:${order.id}:${order.status}`,
    recipient: customerRecipient(order),
    event: "order.status",
    payload: { orderNumber: order.order_number, status: order.status, label: STATUS_LABELS[order.status] },
    channels: ["in_app", "email", "sms"],
  });
}

/**
 * Cancels an order. Unpaid: the reservation is released. Paid but not yet picked up: stock is returned and the
 * order is flagged for a manual refund (the platform never moves money on its own).
 */
export async function cancelOrder(tx, order, actor, reason) {
  const paid = CANCELLABLE_AFTER_PAYMENT.includes(order.status);
  if (order.status !== "received" && !paid) {
    throw new HttpError(409, "not_cancellable", "This order can no longer be cancelled.");
  }
  await transitionOrder(tx, order, "cancelled", actor, reason);
  await tx.query("UPDATE commerce.orders SET cancel_reason = $2, needs_review = needs_review OR $3 WHERE id = $1", [order.id, reason, paid]);
  if (paid) {
    await restockOrder(tx, order.id, actor.id);
    await notifyAdmins(tx, { key: `refund.required:${order.id}`, event: "refund.required", payload: { orderNumber: order.order_number, totalKobo: order.total_kobo } });
  } else {
    await releaseStock(tx, order.id);
  }
  await audit(tx, actor, "order.cancel", "order", order.order_number, { reason, refundRequired: paid });
  await notifyCustomerStatus(tx, order);
}

/** Worker job: cancels unpaid orders whose reservation expired, releasing their stock. */
export async function expireUnpaidOrders(db, limit = 50) {
  const { rows } = await db.query(
    `SELECT id FROM commerce.orders WHERE status = 'received' AND reservation_expires_at <= statement_timestamp()
     ORDER BY reservation_expires_at LIMIT $1`,
    [limit],
  );
  let expired = 0;
  for (const { id } of rows) {
    expired += await withTransaction(db, async (tx) => {
      const order = await lockOrder(tx, "id", id);
      if (order.status !== "received" || new Date(order.reservation_expires_at) > new Date()) return 0;
      await cancelOrder(tx, order, SYSTEM, "reservation_expired");
      return 1;
    });
  }
  return expired;
}

/**
 * One order as a given audience may see it. Drivers get customer contact only while the order is theirs and
 * active; customers get the delivery OTP only once a driver is on the way.
 */
export async function orderView(db, orderId, audience) {
  const { rows: [order] } = await db.query(
    `SELECT o.*, d.business_name, d.pickup_address, d.pickup_state, d.pickup_lat, d.pickup_lng
     FROM commerce.orders AS o JOIN commerce.distributors AS d ON d.user_id = o.distributor_id WHERE o.id = $1`,
    [orderId],
  );
  if (!order) throw notFound("Order");
  const [items, payments, receipt, delivery, events] = await Promise.all([
    db.query("SELECT product_id, product_name, product_detail, quantity, unit_price_kobo, line_kobo FROM commerce.order_items WHERE order_id = $1 ORDER BY product_id", [orderId]),
    db.query("SELECT reference, provider, amount_kobo, status, channel, verified_at, transfer_submitted_at, failure_reason, created_at FROM commerce.payments WHERE order_id = $1 ORDER BY created_at", [orderId]),
    db.query("SELECT receipt_number, issued_at FROM commerce.receipts WHERE order_id = $1", [orderId]),
    db.query(
      `SELECT dl.*, u.name AS driver_name, u.phone AS driver_phone, u.vehicle_type FROM commerce.deliveries AS dl
       LEFT JOIN auth.users AS u ON u.id = dl.driver_id WHERE dl.order_id = $1`,
      [orderId],
    ),
    db.query("SELECT from_status, to_status, actor_role, note, created_at FROM commerce.order_events WHERE order_id = $1 ORDER BY id", [orderId]),
  ]);
  const d = delivery.rows[0];
  const driverActive = DRIVER_ACTIVE_STATUSES.includes(order.status);
  const view = {
    id: order.id,
    orderNumber: order.order_number,
    status: order.status,
    statusLabel: STATUS_LABELS[order.status],
    createdAt: order.created_at,
    reservationExpiresAt: order.status === "received" ? order.reservation_expires_at : null,
    items: items.rows.map((row) => ({ productId: row.product_id, name: row.product_name, detail: row.product_detail, quantity: row.quantity, unitPriceKobo: row.unit_price_kobo, lineKobo: row.line_kobo })),
    subtotalKobo: order.subtotal_kobo,
    deliveryFeeKobo: order.delivery_fee_kobo,
    totalKobo: order.total_kobo,
    delivery: { address: order.delivery_address, city: order.delivery_city, state: order.delivery_state, lat: order.delivery_lat, lng: order.delivery_lng, notes: order.delivery_notes },
    distributor: { id: order.distributor_id, businessName: order.business_name, pickupAddress: order.pickup_address, pickupState: order.pickup_state, pickupLat: order.pickup_lat, pickupLng: order.pickup_lng },
    payment: payments.rows.find((row) => row.status === "paid") ?? payments.rows.at(-1) ?? null,
    receiptNumber: receipt.rows[0]?.receipt_number ?? null,
    driver: d?.driver_id ? { id: d.driver_id, name: d.driver_name, vehicleType: d.vehicle_type, phone: driverActive ? d.driver_phone : null, outside: false }
      // D-154: an outside driver arranged by an admin; shown the same way, with no account behind it.
      : d?.outside_driver_name ? { id: null, name: d.outside_driver_name, vehicleType: null, phone: driverActive ? d.outside_driver_phone : null, outside: true } : null,
    timeline: events.rows.map((row) => ({ from: row.from_status, to: row.to_status, by: row.actor_role, note: row.note, at: row.created_at })),
    cancelReason: order.cancel_reason,
  };
  if (audience === "customer") {
    return { ...view, deliveryCode: driverActive && d ? d.otp_code : null, payments: payments.rows };
  }
  const contact = { name: order.contact_name, email: order.contact_email, phone: order.contact_phone };
  if (audience === "driver") {
    return { ...view, payment: null, customer: driverActive ? { name: contact.name, phone: contact.phone } : { name: contact.name }, timeline: undefined };
  }
  const proof = d && { assignedAt: d.assigned_at, pickedUpAt: d.picked_up_at, departedAt: d.departed_at, deliveredAt: d.delivered_at, photoUrl: d.proof_photo_url, lat: d.proof_lat, lng: d.proof_lng, matchAttempts: d.match_attempts, matchScore: d.match_score };
  if (audience === "distributor") return { ...view, customer: contact, payments: payments.rows, deliveryProof: proof };
  const auditRows = await db.query(
    `SELECT action, actor_id, detail, created_at FROM commerce.audit_log
     WHERE (entity_type = 'order' AND entity_id = $1) OR (entity_type = 'payment' AND entity_id = ANY($2::text[])) ORDER BY id`,
    [order.order_number, payments.rows.map((row) => row.reference)],
  );
  return {
    ...view, customer: { ...contact, id: order.customer_id }, payments: payments.rows, deliveryProof: proof, deliveryCodeLocked: (d?.otp_failures ?? 0) >= 5,
    commissionKobo: order.commission_kobo, needsReview: order.needs_review, audit: auditRows.rows,
  };
}

export const listColumns = `o.order_number, o.status, o.total_kobo, o.created_at, o.delivery_city, o.delivery_state, o.contact_name, o.needs_review,
  (SELECT p.status FROM commerce.payments AS p WHERE p.order_id = o.id ORDER BY (p.status = 'paid') DESC, p.created_at DESC LIMIT 1) AS payment_status`;

export const listRow = (row) => ({
  orderNumber: row.order_number, status: row.status, statusLabel: STATUS_LABELS[row.status], totalKobo: row.total_kobo,
  createdAt: row.created_at, deliveryCity: row.delivery_city, deliveryState: row.delivery_state, customerName: row.contact_name,
  paymentStatus: row.payment_status ?? null, needsReview: row.needs_review,
});
