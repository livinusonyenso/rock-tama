import express from "express";
import { HttpError, json, notFound, paged, pagination, route } from "../http.mjs";
import { boolean, coordinates, object, onlyKeys, phone, state, text, uuid } from "../validate.mjs";
import { withTransaction } from "../commerce/db.mjs";
import { NOTIFICATION_CHANNELS } from "../commerce/notify.mjs";

const MAX_ADDRESSES = 20;

function parseAddress(body, partial) {
  onlyKeys(object(body), ["label", "line1", "city", "state", "phone", "lat", "lng", "isDefault"]);
  const optional = partial;
  return {
    label: text(body.label, "label", { max: 40, optional }),
    line1: text(body.line1, "line1", { min: 5, max: 200, optional }),
    city: text(body.city, "city", { min: 2, max: 60, optional }),
    state: state(body.state, "state", { optional }),
    phone: phone(body.phone, "phone", { optional: true }),
    ...(partial && body.lat === undefined ? {} : coordinates(body)),
    isDefault: boolean(body.isDefault, "isDefault", { optional: true }),
  };
}

const addressRow = (row) => ({ id: row.id, label: row.label, line1: row.line1, city: row.city, state: row.state, phone: row.phone, lat: row.lat, lng: row.lng, isDefault: row.is_default });

/** Any signed-in, approved account: saved addresses, in-app notifications and notification preferences. */
export function accountRouter({ db, guards }) {
  const router = express.Router();
  router.use(guards.requireSession, (request, response, next) => {
    if (response.locals.user.status !== "approved") return next(new HttpError(403, "account_approval_required", "This feature is available after your account is approved."));
    return next();
  });

  router.get("/addresses", route(async (_request, response) => {
    const { rows } = await db.query("SELECT * FROM commerce.addresses WHERE user_id = $1 AND deleted_at IS NULL ORDER BY is_default DESC, created_at", [response.locals.user.id]);
    response.json({ addresses: rows.map(addressRow) });
  }));

  router.post("/addresses", ...json(), route(async (request, response) => {
    const input = parseAddress(request.body, false);
    const userId = response.locals.user.id;
    const address = await withTransaction(db, async (tx) => {
      const { rows: [{ count }] } = await tx.query("SELECT count(*) FROM commerce.addresses WHERE user_id = $1 AND deleted_at IS NULL", [userId]);
      if (count >= MAX_ADDRESSES) throw new HttpError(409, "address_limit", `You can save up to ${MAX_ADDRESSES} addresses.`);
      const makeDefault = input.isDefault === true || count === 0;
      if (makeDefault) await tx.query("UPDATE commerce.addresses SET is_default = false WHERE user_id = $1 AND is_default", [userId]);
      const { rows: [row] } = await tx.query(
        `INSERT INTO commerce.addresses (user_id, label, line1, city, state, phone, lat, lng, is_default)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [userId, input.label, input.line1, input.city, input.state, input.phone ?? null, input.lat, input.lng, makeDefault],
      );
      return row;
    });
    response.status(201).json({ address: addressRow(address) });
  }));

  router.patch("/addresses/:id", ...json(), route(async (request, response) => {
    const id = uuid(request.params.id, "id");
    const input = parseAddress(request.body, true);
    const userId = response.locals.user.id;
    const address = await withTransaction(db, async (tx) => {
      if (input.isDefault === true) await tx.query("UPDATE commerce.addresses SET is_default = false WHERE user_id = $1 AND is_default", [userId]);
      const { rows: [row] } = await tx.query(
        `UPDATE commerce.addresses SET
           label = coalesce($3, label), line1 = coalesce($4, line1), city = coalesce($5, city), state = coalesce($6, state),
           phone = CASE WHEN $7::boolean THEN $8 ELSE phone END,
           lat = CASE WHEN $9::boolean THEN $10 ELSE lat END, lng = CASE WHEN $9::boolean THEN $11 ELSE lng END,
           is_default = coalesce($12, is_default)
         WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING *`,
        [id, userId, input.label ?? null, input.line1 ?? null, input.city ?? null, input.state ?? null,
          input.phone !== undefined, input.phone ?? null, "lat" in input, input.lat ?? null, input.lng ?? null, input.isDefault ?? null],
      );
      if (!row) throw notFound("Address");
      return row;
    });
    response.json({ address: addressRow(address) });
  }));

  router.delete("/addresses/:id", route(async (request, response) => {
    const { rowCount } = await db.query(
      "UPDATE commerce.addresses SET deleted_at = statement_timestamp(), is_default = false WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL",
      [uuid(request.params.id, "id"), response.locals.user.id],
    );
    if (rowCount === 0) throw notFound("Address");
    response.status(204).end();
  }));

  router.get("/notifications", route(async (request, response) => {
    const page = pagination(request.query);
    const { rows } = await db.query(
      `SELECT id, event, payload, read_at, created_at, count(*) OVER () AS total FROM commerce.notifications
       WHERE user_id = $1 AND channel = 'in_app' ORDER BY id DESC LIMIT $2 OFFSET $3`,
      [response.locals.user.id, page.limit, page.offset],
    );
    const { rows: [{ count: unread }] } = await db.query(
      "SELECT count(*) FROM commerce.notifications WHERE user_id = $1 AND channel = 'in_app' AND read_at IS NULL", [response.locals.user.id],
    );
    response.json({ ...paged(rows.map((row) => ({ id: row.id, event: row.event, payload: row.payload, readAt: row.read_at, createdAt: row.created_at })), rows[0]?.total ?? 0, page), unread });
  }));

  router.post("/notifications/read", ...json(), route(async (request, response) => {
    const body = onlyKeys(object(request.body), ["ids"]);
    const ids = body.ids === "all" ? null : Array.isArray(body.ids) && body.ids.length <= 100 && body.ids.every(Number.isSafeInteger) ? body.ids : undefined;
    if (ids === undefined) throw new HttpError(400, "invalid_input", "Send ids as an array of up to 100 notification ids, or \"all\".");
    await db.query(
      `UPDATE commerce.notifications SET read_at = statement_timestamp()
       WHERE user_id = $1 AND channel = 'in_app' AND read_at IS NULL AND ($2::bigint[] IS NULL OR id = ANY($2::bigint[]))`,
      [response.locals.user.id, ids],
    );
    response.status(204).end();
  }));

  router.get("/notification-preferences", route(async (_request, response) => {
    const { rows } = await db.query("SELECT channel, enabled FROM commerce.notification_preferences WHERE user_id = $1", [response.locals.user.id]);
    const stored = Object.fromEntries(rows.map((row) => [row.channel, row.enabled]));
    response.json({ preferences: Object.fromEntries(NOTIFICATION_CHANNELS.map((channel) => [channel, stored[channel] ?? channel === "email"])) });
  }));

  router.put("/notification-preferences", ...json(), route(async (request, response) => {
    const body = onlyKeys(object(request.body), NOTIFICATION_CHANNELS);
    for (const [channel, value] of Object.entries(body)) {
      await db.query(
        `INSERT INTO commerce.notification_preferences (user_id, channel, enabled) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, channel) DO UPDATE SET enabled = EXCLUDED.enabled`,
        [response.locals.user.id, channel, boolean(value, channel)],
      );
    }
    response.status(204).end();
  }));

  return router;
}
