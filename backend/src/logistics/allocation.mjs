import { HttpError } from "../http.mjs";
import { audit, SYSTEM } from "../commerce/audit.mjs";
import { withTransaction } from "../commerce/db.mjs";
import { otpCode, sameToken } from "../commerce/ids.mjs";
import { notify, notifyAdmins } from "../commerce/notify.mjs";
import { lockOrder, notifyCustomerStatus, transitionOrder } from "../commerce/orders.mjs";
import { getSettings } from "../commerce/settings.mjs";
import { DRIVER_ACTIVE_STATUSES } from "../commerce/status.mjs";
import { driverProblem, rankDrivers, scoreDriver } from "./scoring.mjs";

const MAX_OTP_FAILURES = 5;

/** Opens the delivery record (with the customer's OTP) when an order starts waiting for a driver. */
export async function openDelivery(tx, orderId) {
  await tx.query("INSERT INTO commerce.deliveries (order_id, otp_code) VALUES ($1, $2) ON CONFLICT (order_id) DO NOTHING", [orderId, otpCode()]);
}

/**
 * Candidate drivers for an order: approved drivers who are platform-managed or belong to the order's
 * distributor, with their live active-order count.
 */
async function candidates(tx, distributorId, onlyDriverId = null) {
  const { rows } = await tx.query(
    `SELECT dr.user_id, dr.online, dr.capacity_units, dr.max_active_orders, dr.service_states, dr.lat, dr.lng, dr.distributor_id, u.vehicle_type, u.name, u.phone,
            (SELECT count(*) FROM commerce.deliveries AS dl JOIN commerce.orders AS o ON o.id = dl.order_id
             WHERE dl.driver_id = dr.user_id AND o.status = ANY($2::text[])) AS active_orders
     FROM commerce.drivers AS dr
     JOIN auth.users AS u ON u.id = dr.user_id AND u.role = 'driver' AND u.status = 'approved'
     WHERE (dr.distributor_id IS NULL OR dr.distributor_id = $1) AND ($3::uuid IS NULL OR dr.user_id = $3)`,
    [distributorId, DRIVER_ACTIVE_STATUSES, onlyDriverId],
  );
  return rows.map((row) => ({
    userId: row.user_id, online: row.online, vehicleType: row.vehicle_type, capacityUnits: row.capacity_units,
    maxActiveOrders: row.max_active_orders, activeOrders: row.active_orders, serviceStates: row.service_states,
    lat: row.lat, lng: row.lng, distributorId: row.distributor_id, name: row.name, phone: row.phone,
  }));
}

function matchInput(order) {
  return {
    loadUnits: order.load_units,
    deliveryState: order.delivery_state,
    pickup: { lat: order.pickup_lat, lng: order.pickup_lng },
    destination: { lat: order.delivery_lat, lng: order.delivery_lng },
  };
}

async function lockOrderForMatching(tx, orderId) {
  const { rows: [order] } = await tx.query(
    `SELECT o.*, d.pickup_lat, d.pickup_lng, dl.driver_id, dl.match_attempts
     FROM commerce.orders AS o
     JOIN commerce.distributors AS d ON d.user_id = o.distributor_id
     JOIN commerce.deliveries AS dl ON dl.order_id = o.id
     WHERE o.id = $1 FOR UPDATE OF o, dl`,
    [orderId],
  );
  return order;
}

/**
 * Assigns `driverId` after re-checking eligibility under the driver's row lock. Concurrent assignments of the
 * same driver serialise on that lock, so a driver can never exceed max_active_orders.
 */
async function assign(tx, order, driverId, actor, { manual, allowOffline = false, override = false }) {
  await tx.query("SELECT 1 FROM commerce.drivers WHERE user_id = $1 FOR UPDATE", [driverId]);
  const settings = await getSettings(tx, ["matching"]);
  const [driver] = await candidates(tx, order.distributor_id, driverId);
  const scored = driver && scoreDriver(driver, matchInput(order), settings.matching, { allowOffline, override });
  if (!scored) return null;
  await tx.query(
    `UPDATE commerce.deliveries SET driver_id = $2, assigned_at = statement_timestamp(), assigned_by = $3, match_score = $4
     WHERE order_id = $1 AND driver_id IS NULL`,
    [order.id, driverId, manual ? actor.id : null, scored.score],
  );
  await transitionOrder(tx, order, "driver_assigned", actor, override ? "manual assignment (override)" : manual ? "manual assignment" : `matched (score ${scored.score})`);
  await notify(tx, {
    key: `delivery.assigned:${order.id}:${driverId}:${Date.now()}`,
    recipient: { userId: driverId },
    event: "delivery.assigned",
    payload: { orderNumber: order.order_number, deliveryCity: order.delivery_city, deliveryState: order.delivery_state, etaMinutes: scored.etaMinutes },
    channels: ["in_app", "sms", "push"],
  });
  await notifyCustomerStatus(tx, order);
  return scored;
}

/**
 * Automatic matching for one order waiting for a driver. Without an eligible driver the order stays queued:
 * the attempt is counted, the next retry is scheduled from `matching.retrySeconds`, and the distributor and
 * admins are told once.
 */
export async function tryMatch(db, orderId) {
  return withTransaction(db, async (tx) => {
    const order = await lockOrderForMatching(tx, orderId);
    if (!order || order.status !== "awaiting_driver" || order.driver_id) return { assigned: false, reason: "not_waiting" };
    const { matching } = await getSettings(tx, ["matching"]);
    for (const candidate of rankDrivers(await candidates(tx, order.distributor_id), matchInput(order), matching)) {
      const scored = await assign(tx, order, candidate.userId, SYSTEM, { manual: false });
      if (scored) return { assigned: true, driverId: candidate.userId, score: scored.score };
    }
    const attempts = order.match_attempts + 1;
    const delays = matching.retrySeconds;
    await tx.query(
      `UPDATE commerce.deliveries SET match_attempts = $2, next_match_at = statement_timestamp() + $3::integer * INTERVAL '1 second' WHERE order_id = $1`,
      [orderId, attempts, delays[Math.min(attempts - 1, delays.length - 1)]],
    );
    if (attempts === matching.notifyAfterAttempts) {
      const payload = { orderNumber: order.order_number, deliveryState: order.delivery_state };
      await notify(tx, { key: `delivery.no_driver:${orderId}`, recipient: { userId: order.distributor_id }, event: "delivery.no_driver", payload });
      await notifyAdmins(tx, { key: `delivery.no_driver:${orderId}`, event: "delivery.no_driver", payload });
    }
    return { assigned: false, reason: "no_driver", attempts };
  });
}

/** Worker job: retries matching for queued orders whose next attempt is due. */
export async function matchDueOrders(db, limit = 25) {
  const { rows } = await db.query(
    `SELECT dl.order_id FROM commerce.deliveries AS dl JOIN commerce.orders AS o ON o.id = dl.order_id
     WHERE dl.driver_id IS NULL AND o.status = 'awaiting_driver' AND dl.next_match_at <= statement_timestamp()
     ORDER BY dl.next_match_at LIMIT $1`,
    [limit],
  );
  let assigned = 0;
  for (const { order_id: orderId } of rows) if ((await tryMatch(db, orderId)).assigned) assigned += 1;
  return assigned;
}

/**
 * Manual assignment by an admin (any eligible driver) or by the order's distributor (only their own drivers).
 * The driver must still be eligible: online, under their limit, suitable vehicle and capacity. An admin may
 * override (D-154) with a note: every rule except the delivery limit is waived, and the audit records why.
 */
export async function assignManually(db, { actor, orderNumber, driverId, distributorId = null, override = false, note = null }) {
  if (override && (actor.role !== "admin" || !note)) throw new HttpError(403, "override_forbidden", "Only an admin can override, with a note.");
  return withTransaction(db, async (tx) => {
    const base = await lockOrder(tx, "number", orderNumber);
    if (distributorId && base.distributor_id !== distributorId) throw new HttpError(404, "not_found", "Order not found.");
    const order = await lockOrderForMatching(tx, base.id);
    if (!order || order.status !== "awaiting_driver" || order.driver_id) throw new HttpError(409, "not_awaiting_driver", "This order is not waiting for a driver.");
    if (distributorId) {
      const owned = await tx.query("SELECT 1 FROM commerce.drivers WHERE user_id = $1 AND distributor_id = $2", [driverId, distributorId]);
      if (owned.rowCount === 0) throw new HttpError(403, "driver_not_owned", "You can only assign your own drivers.");
    }
    // D-151: an admin may assign an offline driver they have contacted; distributors assign online drivers only.
    const allowOffline = actor.role === "admin";
    const [driver] = await candidates(tx, order.distributor_id, driverId);
    const { matching } = await getSettings(tx, ["matching"]);
    const waived = override && driver ? driverProblem(driver, matchInput(order), matching, { allowOffline: true }) : null;
    const scored = await assign(tx, order, driverId, actor, { manual: true, allowOffline, override });
    if (!scored) {
      if (override) throw new HttpError(409, "driver_busy", "That driver is already on their maximum number of deliveries.");
      throw new HttpError(409, "driver_unavailable", allowOffline ? "That driver is busy or unsuitable for this order." : "That driver is offline, busy, or unsuitable for this order.");
    }
    await audit(tx, actor, "delivery.assign", "order", order.order_number, {
      driverId, score: scored.score, offline: driver ? !driver.online : null, ...(override ? { override: true, waived: waived?.code ?? null, note } : {}),
    });
    return scored;
  });
}

/**
 * Every driver who could serve this order's distributor, for the admin picker (D-151): eligible drivers first
 * (best score first), then offline drivers an admin may still assign after contacting them, then the rest,
 * each with the reason. Uses the same rules as automatic matching and assignment.
 */
export async function driverOptions(db, orderNumber) {
  const { rows: [order] } = await db.query(
    `SELECT o.id, o.order_number, o.status, o.distributor_id, o.load_units, o.delivery_state, o.delivery_lat, o.delivery_lng, d.pickup_lat, d.pickup_lng, dl.driver_id
     FROM commerce.orders AS o JOIN commerce.distributors AS d ON d.user_id = o.distributor_id
     LEFT JOIN commerce.deliveries AS dl ON dl.order_id = o.id WHERE o.order_number = $1`,
    [orderNumber],
  );
  if (!order) throw new HttpError(404, "not_found", "Order not found.");
  const { matching } = await getSettings(db, ["matching"]);
  const input = matchInput(order);
  const drivers = (await candidates(db, order.distributor_id)).map((driver) => {
    const problem = driverProblem(driver, input, matching);
    const scored = scoreDriver(driver, input, matching, { allowOffline: true });
    const assignable = Boolean(scored);
    // D-154: an admin may still override any rule but the delivery limit, with a note.
    const overridable = !assignable && !driverProblem(driver, input, matching, { override: true });
    return {
      id: driver.userId, name: driver.name, phone: driver.phone, vehicleType: driver.vehicleType, capacityUnits: driver.capacityUnits,
      activeOrders: Number(driver.activeOrders), maxActiveOrders: driver.maxActiveOrders, online: driver.online,
      managedBy: driver.distributorId ? "distributor" : "platform",
      eligible: !problem, assignable, overridable, problem: problem ?? null,
      score: scored?.score ?? null, distanceKm: scored?.distanceKm ?? null, etaMinutes: scored?.etaMinutes ?? null,
    };
  });
  const rank = (entry) => (entry.eligible ? 0 : entry.assignable ? 1 : 2);
  drivers.sort((a, b) => rank(a) - rank(b) || (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
  return {
    order: { orderNumber: order.order_number, status: order.status, loadUnits: order.load_units, deliveryState: order.delivery_state, canAssign: order.status === "awaiting_driver" && !order.driver_id },
    drivers,
  };
}

async function lockDriverOrder(tx, driverId, orderNumber) {
  const order = await lockOrder(tx, "number", orderNumber);
  const { rows: [delivery] } = await tx.query("SELECT * FROM commerce.deliveries WHERE order_id = $1 FOR UPDATE", [order.id]);
  if (!delivery || delivery.driver_id !== driverId) throw new HttpError(404, "not_found", "Order not found.");
  return { order, delivery };
}

/** Driver declines before pickup: the order returns to the queue for immediate re-matching. */
export async function declineDelivery(db, driver, orderNumber) {
  return withTransaction(db, async (tx) => {
    const { order } = await lockDriverOrder(tx, driver.id, orderNumber);
    await transitionOrder(tx, order, "awaiting_driver", { id: driver.id, role: "driver" }, "driver declined");
    await tx.query(
      "UPDATE commerce.deliveries SET driver_id = NULL, assigned_at = NULL, assigned_by = NULL, match_score = NULL, next_match_at = statement_timestamp() WHERE order_id = $1",
      [order.id],
    );
    return order.id;
  });
}

const stampColumn = { picking_up: "picked_up_at", out_for_delivery: "departed_at" };

/** Driver progress: driver_assigned → picking_up → out_for_delivery. */
export async function advanceDelivery(db, driver, orderNumber, to) {
  return withTransaction(db, async (tx) => {
    const { order } = await lockDriverOrder(tx, driver.id, orderNumber);
    await transitionOrder(tx, order, to, { id: driver.id, role: "driver" });
    await tx.query(`UPDATE commerce.deliveries SET ${stampColumn[to]} = statement_timestamp() WHERE order_id = $1`, [order.id]);
    await notifyCustomerStatus(tx, order);
  });
}

/**
 * Completes a delivery. Requires the customer's 6-digit code; after five wrong codes the delivery locks until
 * an admin resets it. Photo and location are optional proof, stored only when the driver sends them.
 */
export async function completeDelivery(db, driver, orderNumber, { otp, photoUrl, lat, lng }) {
  const outcome = await withTransaction(db, async (tx) => {
    const { order, delivery } = await lockDriverOrder(tx, driver.id, orderNumber);
    if (order.status !== "out_for_delivery") throw new HttpError(409, "invalid_transition", "Start the delivery before completing it.");
    if (delivery.otp_failures >= MAX_OTP_FAILURES) throw new HttpError(423, "otp_locked", "Too many wrong codes. Contact support to unlock this delivery.");
    if (!sameToken(delivery.otp_code, otp)) {
      await tx.query("UPDATE commerce.deliveries SET otp_failures = otp_failures + 1 WHERE order_id = $1", [order.id]);
      return { ok: false, remaining: MAX_OTP_FAILURES - delivery.otp_failures - 1 };
    }
    await transitionOrder(tx, order, "delivered", { id: driver.id, role: "driver" }, "verified with customer code");
    await tx.query(
      "UPDATE commerce.deliveries SET delivered_at = statement_timestamp(), proof_photo_url = $2, proof_lat = $3, proof_lng = $4 WHERE order_id = $1",
      [order.id, photoUrl ?? null, lat ?? null, lng ?? null],
    );
    await notifyCustomerStatus(tx, order);
    await notify(tx, { key: `order.delivered:${order.id}`, recipient: { userId: order.distributor_id }, event: "order.delivered", payload: { orderNumber } });
    return { ok: true };
  });
  // The failure counter must persist, so the wrong-code response is sent after the transaction commits.
  if (!outcome.ok) throw new HttpError(422, "otp_incorrect", "That delivery code is not correct.", { remainingAttempts: Math.max(0, outcome.remaining) });
  return outcome;
}

export async function resetDeliveryCode(db, actor, orderNumber) {
  return withTransaction(db, async (tx) => {
    const order = await lockOrder(tx, "number", orderNumber);
    const { rowCount } = await tx.query("UPDATE commerce.deliveries SET otp_failures = 0, otp_code = $2 WHERE order_id = $1", [order.id, otpCode()]);
    if (rowCount === 0) throw new HttpError(409, "no_delivery", "This order has no delivery yet.");
    await audit(tx, actor, "delivery.otp_reset", "order", orderNumber);
    await notify(tx, {
      key: `delivery.code_reset:${order.id}:${Date.now()}`,
      recipient: { userId: order.customer_id ?? undefined, email: order.contact_email, phone: order.contact_phone },
      event: "delivery.code_reset",
      payload: { orderNumber },
    });
  });
}

// ── Outside drivers (D-154) ───────────────────────────────────────────────────────────────
// When no listed driver can take an order, an admin may arrange one by phone and record their name and phone.
// The admin then moves the delivery on for them; completion still needs the customer's delivery code, which the
// outside driver reads back to the admin. Every step is audited.

async function lockOutsideOrder(tx, orderNumber) {
  const order = await lockOrder(tx, "number", orderNumber);
  const { rows: [delivery] } = await tx.query("SELECT * FROM commerce.deliveries WHERE order_id = $1 FOR UPDATE", [order.id]);
  if (!delivery?.outside_driver_name) throw new HttpError(409, "not_outside_driver", "This delivery is not with an outside driver.");
  return { order, delivery };
}

export async function assignOutsideDriver(db, { actor, orderNumber, name, phone, note }) {
  return withTransaction(db, async (tx) => {
    const base = await lockOrder(tx, "number", orderNumber);
    const order = await lockOrderForMatching(tx, base.id);
    const { rows: [delivery] } = await tx.query("SELECT outside_driver_name FROM commerce.deliveries WHERE order_id = $1", [base.id]);
    if (!order || order.status !== "awaiting_driver" || order.driver_id || delivery?.outside_driver_name) {
      throw new HttpError(409, "not_awaiting_driver", "This order is not waiting for a driver.");
    }
    await tx.query(
      `UPDATE commerce.deliveries SET outside_driver_name = $2, outside_driver_phone = $3, assigned_at = statement_timestamp(), assigned_by = $4, match_score = NULL
       WHERE order_id = $1`,
      [order.id, name, phone, actor.id],
    );
    await transitionOrder(tx, order, "driver_assigned", actor, "outside driver arranged by admin");
    await audit(tx, actor, "delivery.assign_outside", "order", order.order_number, { name, phone, note });
    await notifyCustomerStatus(tx, order);
  });
}

/** Before pickup only: the outside driver fell through, so the order goes back to waiting for a driver. */
export async function releaseOutsideDriver(db, { actor, orderNumber, note }) {
  return withTransaction(db, async (tx) => {
    const { order, delivery } = await lockOutsideOrder(tx, orderNumber);
    await transitionOrder(tx, order, "awaiting_driver", actor, "outside driver released");
    await tx.query(
      `UPDATE commerce.deliveries SET outside_driver_name = NULL, outside_driver_phone = NULL, assigned_at = NULL, assigned_by = NULL,
       next_match_at = statement_timestamp() WHERE order_id = $1`,
      [order.id],
    );
    await audit(tx, actor, "delivery.release_outside", "order", order.order_number, { name: delivery.outside_driver_name, note });
  });
}

/** Picked up, then on the way: the admin records what the outside driver reports. */
export async function advanceOutsideDelivery(db, actor, orderNumber, to) {
  return withTransaction(db, async (tx) => {
    const { order } = await lockOutsideOrder(tx, orderNumber);
    await transitionOrder(tx, order, to, actor, "reported by the outside driver");
    await tx.query(`UPDATE commerce.deliveries SET ${stampColumn[to]} = statement_timestamp() WHERE order_id = $1`, [order.id]);
    await audit(tx, actor, "delivery.outside_progress", "order", order.order_number, { to });
    await notifyCustomerStatus(tx, order);
  });
}

/** Delivered only with the customer's code, read back by the outside driver; the same five-attempt lock applies. */
export async function completeOutsideDelivery(db, actor, orderNumber, otp) {
  const outcome = await withTransaction(db, async (tx) => {
    const { order, delivery } = await lockOutsideOrder(tx, orderNumber);
    if (order.status !== "out_for_delivery") throw new HttpError(409, "invalid_transition", "Mark the delivery as on its way before completing it.");
    if (delivery.otp_failures >= MAX_OTP_FAILURES) throw new HttpError(423, "otp_locked", "Too many wrong codes. Issue a new delivery code to the customer.");
    if (!sameToken(delivery.otp_code, otp)) {
      await tx.query("UPDATE commerce.deliveries SET otp_failures = otp_failures + 1 WHERE order_id = $1", [order.id]);
      return { ok: false, remaining: MAX_OTP_FAILURES - delivery.otp_failures - 1 };
    }
    await transitionOrder(tx, order, "delivered", actor, "outside driver, verified with customer code");
    await tx.query("UPDATE commerce.deliveries SET delivered_at = statement_timestamp() WHERE order_id = $1", [order.id]);
    await audit(tx, actor, "delivery.outside_delivered", "order", order.order_number, { name: delivery.outside_driver_name });
    await notifyCustomerStatus(tx, order);
    await notify(tx, { key: `order.delivered:${order.id}`, recipient: { userId: order.distributor_id }, event: "order.delivered", payload: { orderNumber } });
    return { ok: true };
  });
  if (!outcome.ok) throw new HttpError(422, "otp_incorrect", "That delivery code is not correct.", { remainingAttempts: Math.max(0, outcome.remaining) });
  return outcome;
}
