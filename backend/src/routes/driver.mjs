import express from "express";
import { HttpError, json, notFound, paged, pagination, route } from "../http.mjs";
import { boolean, coordinates, integer, object, onlyKeys, oneOf, states, text } from "../validate.mjs";
import { ORDER_NUMBER } from "../commerce/ids.mjs";
import { orderView } from "../commerce/orders.mjs";
import { DRIVER_ACTIVE_STATUSES, STATUS_LABELS, driverAvailability } from "../commerce/status.mjs";
import { advanceDelivery, completeDelivery, declineDelivery, tryMatch } from "../logistics/allocation.mjs";

async function driverState(db, userId) {
  const { rows: [row] } = await db.query(
    `SELECT dr.*, u.vehicle_type, u.name, u.phone, u.email, u.status AS account_status,
            array(SELECT o.status FROM commerce.deliveries AS dl JOIN commerce.orders AS o ON o.id = dl.order_id
                  WHERE dl.driver_id = dr.user_id AND o.status = ANY($2::text[])) AS active
     FROM commerce.drivers AS dr JOIN auth.users AS u ON u.id = dr.user_id WHERE dr.user_id = $1`,
    [userId, DRIVER_ACTIVE_STATUSES],
  );
  return row;
}

const profileView = (row) => row && ({
  name: row.name, phone: row.phone, email: row.email, vehicleType: row.vehicle_type, vehicleDetails: row.vehicle_details,
  vehicleRegistration: row.vehicle_registration, capacityUnits: row.capacity_units, maxActiveOrders: row.max_active_orders,
  serviceStates: row.service_states, verified: row.account_status === "approved", managedBy: row.distributor_id ? "distributor" : "platform",
  online: row.online, availability: driverAvailability(row.online, row.active), location: row.lat == null ? null : { lat: row.lat, lng: row.lng, at: row.location_at },
});

/** Driver API. Drivers only ever see orders assigned to them; customer contact only while the order is active. */
export function driverRouter({ db, guards }) {
  const router = express.Router();
  router.use(guards.requireSession);

  router.get("/profile", guards.requireAccount("driver"), route(async (_request, response) => {
    response.json({ status: response.locals.user.status, profile: profileView(await driverState(db, response.locals.user.id)) ?? null });
  }));

  router.put("/profile", guards.requireAccount("driver"), ...json(), route(async (request, response) => {
    const body = onlyKeys(object(request.body), ["vehicleDetails", "vehicleRegistration", "capacityUnits", "serviceStates"]);
    await db.query(
      `INSERT INTO commerce.drivers (user_id, vehicle_details, vehicle_registration, capacity_units, service_states)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id) DO UPDATE SET vehicle_details = EXCLUDED.vehicle_details, vehicle_registration = EXCLUDED.vehicle_registration,
         capacity_units = EXCLUDED.capacity_units, service_states = EXCLUDED.service_states, updated_at = statement_timestamp()`,
      [
        response.locals.user.id,
        text(body.vehicleDetails, "vehicleDetails", { max: 120, optional: true }) ?? null,
        text(typeof body.vehicleRegistration === "string" ? body.vehicleRegistration.toUpperCase() : body.vehicleRegistration, "vehicleRegistration", { pattern: /^[A-Z0-9 -]{4,15}$/, optional: true }) ?? null,
        integer(body.capacityUnits, "capacityUnits", { min: 1, max: 10_000 }),
        states(body.serviceStates ?? [], "serviceStates"),
      ],
    );
    response.json({ profile: profileView(await driverState(db, response.locals.user.id)) });
  }));

  router.use(guards.requireRole("driver"), route(async (_request, response, next) => {
    const { rowCount } = await db.query("SELECT 1 FROM commerce.drivers WHERE user_id = $1", [response.locals.user.id]);
    if (rowCount === 0) throw new HttpError(409, "profile_required", "Complete your vehicle profile first.");
    next();
  }));

  // Going online also offers the driver any queued orders straight away.
  router.post("/availability", ...json(), route(async (request, response) => {
    const body = onlyKeys(object(request.body), ["online", "lat", "lng"]);
    const online = boolean(body.online, "online");
    const { lat, lng } = coordinates(body);
    await db.query(
      `UPDATE commerce.drivers SET online = $2, lat = coalesce($3, lat), lng = coalesce($4, lng),
         location_at = CASE WHEN $3::numeric IS NULL THEN location_at ELSE statement_timestamp() END, updated_at = statement_timestamp()
       WHERE user_id = $1`,
      [response.locals.user.id, online, lat, lng],
    );
    if (online) {
      const { rows } = await db.query(
        `SELECT dl.order_id FROM commerce.deliveries AS dl JOIN commerce.orders AS o ON o.id = dl.order_id
         WHERE dl.driver_id IS NULL AND o.status = 'awaiting_driver' ORDER BY o.created_at LIMIT 10`,
      );
      for (const row of rows) await tryMatch(db, row.order_id);
    }
    response.json({ profile: profileView(await driverState(db, response.locals.user.id)) });
  }));

  router.post("/location", ...json(), route(async (request, response) => {
    const { lat, lng } = coordinates(onlyKeys(object(request.body), ["lat", "lng"]));
    if (lat == null) throw new HttpError(400, "invalid_input", "Send lat and lng.");
    await db.query("UPDATE commerce.drivers SET lat = $2, lng = $3, location_at = statement_timestamp() WHERE user_id = $1", [response.locals.user.id, lat, lng]);
    response.status(204).end();
  }));

  router.get("/dashboard", route(async (_request, response) => {
    const id = response.locals.user.id;
    const { rows: [counts] } = await db.query(
      `SELECT count(*) FILTER (WHERE o.status = 'delivered') AS delivered,
              count(*) FILTER (WHERE o.status = 'delivered' AND dl.delivered_at >= date_trunc('day', statement_timestamp())) AS delivered_today,
              count(*) FILTER (WHERE o.status = ANY($2::text[])) AS active,
              coalesce(sum(o.delivery_fee_kobo) FILTER (WHERE o.status = 'delivered'), 0) AS delivery_fees
       FROM commerce.deliveries AS dl JOIN commerce.orders AS o ON o.id = dl.order_id WHERE dl.driver_id = $1`,
      [id, DRIVER_ACTIVE_STATUSES],
    );
    response.json({
      profile: profileView(await driverState(db, id)),
      deliveries: { delivered: counts.delivered, deliveredToday: counts.delivered_today, active: counts.active },
      // Driver pay rules are not configured yet; this is the delivery fees collected on their completed orders.
      earnings: { deliveryFeesKobo: counts.delivery_fees, payRuleConfigured: false },
    });
  }));

  router.get("/orders", route(async (request, response) => {
    const page = pagination(request.query);
    const scope = oneOf(request.query.scope ?? "active", "scope", ["active", "history"]);
    const statuses = scope === "active" ? DRIVER_ACTIVE_STATUSES : ["delivered", "cancelled"];
    const { rows } = await db.query(
      `SELECT o.order_number, o.status, o.delivery_city, o.delivery_state, o.delivery_address, d.business_name, d.pickup_address,
              dl.assigned_at, dl.delivered_at, count(*) OVER () AS total
       FROM commerce.deliveries AS dl JOIN commerce.orders AS o ON o.id = dl.order_id JOIN commerce.distributors AS d ON d.user_id = o.distributor_id
       WHERE dl.driver_id = $1 AND o.status = ANY($2::text[]) ORDER BY dl.assigned_at DESC LIMIT $3 OFFSET $4`,
      [response.locals.user.id, statuses, page.limit, page.offset],
    );
    response.json(paged(rows.map((row) => ({
      orderNumber: row.order_number, status: row.status, statusLabel: STATUS_LABELS[row.status], pickup: { name: row.business_name, address: row.pickup_address },
      destination: { address: row.delivery_address, city: row.delivery_city, state: row.delivery_state }, assignedAt: row.assigned_at, deliveredAt: row.delivered_at,
    })), rows[0]?.total ?? 0, page));
  }));

  async function ownOrderId(request, response) {
    if (!ORDER_NUMBER.test(request.params.number)) throw notFound("Order");
    const { rows: [row] } = await db.query(
      "SELECT o.id FROM commerce.orders AS o JOIN commerce.deliveries AS dl ON dl.order_id = o.id WHERE o.order_number = $1 AND dl.driver_id = $2",
      [request.params.number, response.locals.user.id],
    );
    if (!row) throw notFound("Order");
    return row.id;
  }

  router.get("/orders/:number", route(async (request, response) => {
    response.json({ order: await orderView(db, await ownOrderId(request, response), "driver") });
  }));

  router.post("/orders/:number/decline", route(async (request, response) => {
    await ownOrderId(request, response);
    const orderId = await declineDelivery(db, response.locals.user, request.params.number);
    // Re-match without offering the order straight back to the driver who declined: they go offline first.
    await db.query("UPDATE commerce.drivers SET online = false WHERE user_id = $1", [response.locals.user.id]);
    await tryMatch(db, orderId);
    response.status(204).end();
  }));

  router.post("/orders/:number/start-pickup", route(async (request, response) => {
    const id = await ownOrderId(request, response);
    await advanceDelivery(db, response.locals.user, request.params.number, "picking_up");
    response.json({ order: await orderView(db, id, "driver") });
  }));

  router.post("/orders/:number/depart", route(async (request, response) => {
    const id = await ownOrderId(request, response);
    await advanceDelivery(db, response.locals.user, request.params.number, "out_for_delivery");
    response.json({ order: await orderView(db, id, "driver") });
  }));

  router.post("/orders/:number/deliver", guards.limit("otp_order", 20, 900), ...json(), route(async (request, response) => {
    const id = await ownOrderId(request, response);
    const body = onlyKeys(object(request.body), ["otp", "photoUrl", "lat", "lng", "locationConsent"]);
    const otp = text(body.otp, "otp", { pattern: /^[0-9]{6}$/ });
    const consent = boolean(body.locationConsent, "locationConsent", { optional: true }) === true;
    const { lat, lng } = consent ? coordinates(body) : { lat: null, lng: null };
    const photoUrl = text(body.photoUrl, "photoUrl", { max: 500, pattern: /^https:\/\/\S+$/, optional: true }) ?? null;
    await completeDelivery(db, response.locals.user, request.params.number, { otp, photoUrl, lat, lng });
    response.json({ order: await orderView(db, id, "driver") });
  }));

  return router;
}
