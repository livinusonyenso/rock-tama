import { HttpError } from "../http.mjs";

/**
 * Stock rules (D-143). Run inside the caller's transaction.
 * - reserve: at order creation; refuses if on_hand - reserved is too low, the item is unavailable or below the
 *   minimum order quantity. The conditional UPDATE is the oversell guard: two concurrent orders cannot both
 *   take the last units, because each re-checks the row under its own row lock.
 * - commit: at payment verification; turns the reservation into a deduction.
 * - release: unpaid order cancelled or expired; frees the reservation.
 * - restock: a paid order cancelled before pickup; returns the units to on_hand.
 * Each kind is recorded once per order and product (unique index), so retries never double-count.
 */

const movement = (kind) => `
  INSERT INTO commerce.stock_movements (distributor_id, product_id, order_id, kind, quantity, actor_id)
  VALUES ($1, $2, $3, '${kind}', $4, $5)
  ON CONFLICT (order_id, product_id, kind) WHERE order_id IS NOT NULL DO NOTHING
  RETURNING id`;

export async function reserveStock(tx, { orderId, distributorId, items, actorId = null }) {
  for (const item of items) {
    const { rowCount } = await tx.query(
      `UPDATE commerce.stock SET reserved = reserved + $3, updated_at = statement_timestamp()
       WHERE distributor_id = $1 AND product_id = $2 AND available AND on_hand - reserved >= $3 AND $3 >= min_order_qty`,
      [distributorId, item.productId, item.quantity],
    );
    if (rowCount !== 1) {
      throw new HttpError(409, "insufficient_stock", "This distributor cannot supply that quantity right now.", { productId: item.productId });
    }
    await tx.query(movement("reserve"), [distributorId, item.productId, orderId, item.quantity, actorId]);
  }
}

async function orderLines(tx, orderId) {
  const { rows } = await tx.query(
    `SELECT o.distributor_id, i.product_id, i.quantity FROM commerce.order_items AS i
     JOIN commerce.orders AS o ON o.id = i.order_id WHERE i.order_id = $1 ORDER BY i.product_id`,
    [orderId],
  );
  return rows;
}

async function hasMovement(tx, orderId, productId, kind) {
  const { rowCount } = await tx.query(
    "SELECT 1 FROM commerce.stock_movements WHERE order_id = $1 AND product_id = $2 AND kind = $3",
    [orderId, productId, kind],
  );
  return rowCount === 1;
}

/** Returns products that fell to or below their low-stock threshold. */
export async function commitStock(tx, orderId) {
  const low = [];
  for (const line of await orderLines(tx, orderId)) {
    const { rowCount } = await tx.query(movement("deduct"), [line.distributor_id, line.product_id, orderId, -line.quantity, null]);
    if (rowCount === 0) continue;
    const { rows } = await tx.query(
      `UPDATE commerce.stock SET on_hand = on_hand - $3, reserved = reserved - $3, updated_at = statement_timestamp()
       WHERE distributor_id = $1 AND product_id = $2
       RETURNING on_hand - reserved AS free, low_stock_threshold`,
      [line.distributor_id, line.product_id, line.quantity],
    );
    if (rows[0] && rows[0].free <= rows[0].low_stock_threshold) low.push({ productId: line.product_id, free: rows[0].free });
  }
  return low;
}

export async function releaseStock(tx, orderId) {
  for (const line of await orderLines(tx, orderId)) {
    if (!await hasMovement(tx, orderId, line.product_id, "reserve") || await hasMovement(tx, orderId, line.product_id, "deduct")) continue;
    const { rowCount } = await tx.query(movement("release"), [line.distributor_id, line.product_id, orderId, line.quantity, null]);
    if (rowCount === 0) continue;
    await tx.query(
      "UPDATE commerce.stock SET reserved = reserved - $3, updated_at = statement_timestamp() WHERE distributor_id = $1 AND product_id = $2",
      [line.distributor_id, line.product_id, line.quantity],
    );
  }
}

export async function restockOrder(tx, orderId, actorId) {
  for (const line of await orderLines(tx, orderId)) {
    if (!await hasMovement(tx, orderId, line.product_id, "deduct")) continue;
    const { rowCount } = await tx.query(movement("adjust"), [line.distributor_id, line.product_id, orderId, line.quantity, actorId]);
    if (rowCount === 0) continue;
    await tx.query(
      "UPDATE commerce.stock SET on_hand = on_hand + $3, updated_at = statement_timestamp() WHERE distributor_id = $1 AND product_id = $2",
      [line.distributor_id, line.product_id, line.quantity],
    );
  }
}
