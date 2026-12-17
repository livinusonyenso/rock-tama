import { audit } from "./audit.mjs";
import { notify, notifyAdmins } from "./notify.mjs";
import { STATUS_LABELS } from "./status.mjs";

/**
 * Distributor assignment notices (D-149). The distributor is chosen and its stock reserved when the order is
 * created; the assignment is confirmed only once payment is verified (applyVerification) and the distributor
 * can still take orders. Only then are the distributor and the customer emailed. Each notice has one fixed
 * dedupe key per order, so replayed webhooks, retried verifications and a later manual acceptance can never
 * send it twice. Email is the only external channel for these events; in_app copies are free account inbox rows.
 */

const CHANNELS = ["in_app", "email"];

async function distributorOf(tx, distributorId) {
  const { rows: [row] } = await tx.query(
    `SELECT d.business_name, d.accepts_orders, d.auto_accept, u.status, u.role, u.phone
     FROM commerce.distributors AS d JOIN auth.users AS u ON u.id = d.user_id
     WHERE d.user_id = $1`,
    [distributorId],
  );
  return row ?? null;
}

/** Why a paid order's distributor cannot take it now, or null when it can. */
export function assignmentProblem(distributor) {
  if (!distributor || distributor.role !== "distributor") return "distributor_missing";
  if (distributor.status !== "approved") return "distributor_not_approved";
  if (!distributor.accepts_orders) return "distributor_paused";
  return null;
}

/**
 * Called inside the payment transaction, after the order became paid. Returns the distributor row when the
 * assignment stands. Otherwise the order stays paid (pending), is flagged for review, and admins are told once.
 */
export async function confirmAssignment(tx, order, actor) {
  const distributor = await distributorOf(tx, order.distributor_id);
  const problem = assignmentProblem(distributor);
  if (!problem) return { assigned: true, distributor };
  await tx.query("UPDATE commerce.orders SET needs_review = true, updated_at = statement_timestamp() WHERE id = $1", [order.id]);
  await audit(tx, actor, "order.assignment_failed", "order", order.order_number, { problem });
  await notifyAdmins(tx, {
    key: `order.assignment_failed:${order.id}`,
    event: "order.assignment_failed",
    payload: { orderNumber: order.order_number, problem, businessName: distributor?.business_name ?? null },
  });
  return { assigned: false, problem };
}

/**
 * Queues the two assignment emails (plus in-app copies). Safe to call more than once per order. The payloads
 * hold only what each recipient needs: the customer sees the distributor's business contact, the distributor
 * sees the delivery address, items and the customer's name and phone (already visible on their dashboard).
 */
export async function sendAssignmentNotices(tx, order) {
  const distributor = await distributorOf(tx, order.distributor_id);
  const { rows: [paid] } = await tx.query("SELECT provider FROM commerce.payments WHERE order_id = $1 AND status = 'paid'", [order.id]);
  if (!paid) return; // never before a verified payment
  const test = paid.provider === "test";
  const { rows: items } = await tx.query(
    "SELECT product_name AS name, product_detail AS detail, quantity FROM commerce.order_items WHERE order_id = $1 ORDER BY product_id",
    [order.id],
  );
  const delivery = { address: order.delivery_address, city: order.delivery_city, state: order.delivery_state, notes: order.delivery_notes ?? null };
  const status = { status: order.status, label: STATUS_LABELS[order.status] };

  await notify(tx, {
    key: `order.assigned:${order.id}`,
    recipient: { userId: order.distributor_id },
    event: "order.assigned",
    payload: { orderNumber: order.order_number, items, delivery, customer: { name: order.contact_name, phone: order.contact_phone }, test },
    channels: CHANNELS,
  });
  await notify(tx, {
    key: `order.distributor_assigned:${order.id}`,
    recipient: { userId: order.customer_id ?? undefined, email: order.contact_email },
    event: "order.distributor_assigned",
    payload: { orderNumber: order.order_number, distributor: { businessName: distributor?.business_name ?? null, phone: distributor?.phone ?? null }, delivery, ...status, test },
    channels: CHANNELS,
  });
}
