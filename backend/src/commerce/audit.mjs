/** Append-only history. The API role can insert and read these tables but never change or delete rows. */

export const SYSTEM = Object.freeze({ id: null, role: "system" });

export async function audit(db, actor, action, entityType, entityId, detail = {}) {
  await db.query(
    "INSERT INTO commerce.audit_log (actor_id, action, entity_type, entity_id, detail) VALUES ($1, $2, $3, $4, $5::jsonb)",
    [actor?.id ?? null, action, entityType, String(entityId), JSON.stringify(detail)],
  );
}

export async function orderEvent(db, orderId, fromStatus, toStatus, actor, note = null) {
  await db.query(
    "INSERT INTO commerce.order_events (order_id, from_status, to_status, actor_id, actor_role, note) VALUES ($1, $2, $3, $4, $5, $6)",
    [orderId, fromStatus, toStatus, actor?.id ?? null, actor?.role ?? "system", note],
  );
}
