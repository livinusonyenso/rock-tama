import { HttpError, notFound } from "../http.mjs";
import { initializeTransaction, verifyTransaction } from "../payments/gateway.mjs";
import { openDelivery, tryMatch } from "../logistics/allocation.mjs";
import { confirmAssignment, sendAssignmentNotices } from "./assignment.mjs";
import { audit, SYSTEM } from "./audit.mjs";
import { withTransaction } from "./db.mjs";
import { paymentReference } from "./ids.mjs";
import { commitStock } from "./inventory.mjs";
import { notify, notifyAdmins } from "./notify.mjs";
import { lockOrder, notifyCustomerStatus, transitionOrder } from "./orders.mjs";
import { issueReceipt } from "./receipts.mjs";
import { getSettings } from "./settings.mjs";

/**
 * Payments (D-143). An order becomes paid only through applyVerification(), and only when:
 *   the provider (or, for a bank transfer, an admin checking the bank statement) reports success,
 *   the amount and currency equal the order total in NGN, and the order is still awaiting payment.
 * Everything else is recorded as failed or invalid and, where money may have moved, flagged for review.
 */

const PAYMENT_HOLD_MINUTES = 30;

/** Starts a payment attempt for an unpaid order. method: "card" (Paystack or test gateway) or "bank_transfer". */
export async function startPayment(db, { orderNumber, method, gateway, callbackUrl }) {
  const prepared = await withTransaction(db, async (tx) => {
    const order = await lockOrder(tx, "number", orderNumber);
    if (order.status !== "received") throw new HttpError(409, "order_not_payable", "This order is not awaiting payment.");
    if (new Date(order.reservation_expires_at) <= new Date()) throw new HttpError(409, "order_expired", "This order has expired. Please place it again.");

    let provider;
    let bankDetails = null;
    if (method === "bank_transfer") {
      const { bank_transfer: bank } = await getSettings(tx, ["bank_transfer"]);
      if (!bank?.configured) throw new HttpError(503, "transfer_unavailable", "Bank transfer is not available yet. Please pay by card.");
      provider = "bank_transfer";
      bankDetails = { bankName: bank.bankName, accountName: bank.accountName, accountNumber: bank.accountNumber };
    } else if (gateway.kind === "paystack" || gateway.kind === "test") {
      provider = gateway.kind;
    } else {
      throw new HttpError(503, "payments_unavailable", "Online payment is not available right now.");
    }

    const reference = paymentReference();
    await tx.query(
      "INSERT INTO commerce.payments (order_id, reference, provider, amount_kobo) VALUES ($1, $2, $3, $4)",
      [order.id, reference, provider, order.total_kobo],
    );
    // Keep the stock held while the customer is paying.
    await tx.query(
      `UPDATE commerce.orders SET reservation_expires_at = greatest(reservation_expires_at, statement_timestamp() + $2::integer * INTERVAL '1 minute')
       WHERE id = $1`,
      [order.id, PAYMENT_HOLD_MINUTES],
    );
    return { order, reference, provider, bankDetails };
  });

  const result = { reference: prepared.reference, provider: prepared.provider, amountKobo: prepared.order.total_kobo };
  if (prepared.provider === "bank_transfer") {
    return { ...result, bankDetails: prepared.bankDetails, narration: prepared.reference, instructions: "Use the payment reference as your transfer narration, then submit it here. Your order is confirmed only after we verify the transfer." };
  }
  if (prepared.provider === "test") return { ...result, test: true };
  const { authorizationUrl } = await initializeTransaction(gateway, {
    email: prepared.order.contact_email, amountKobo: prepared.order.total_kobo, reference: prepared.reference,
    callbackUrl, orderNumber: prepared.order.order_number,
  });
  return { ...result, authorizationUrl };
}

/** Asks the provider and applies the answer. Safe to call repeatedly (browser return, webhook, retries). */
export async function verifyWithProvider(db, { reference, gateway, secret }) {
  const { rows: [payment] } = await db.query("SELECT provider, status FROM commerce.payments WHERE reference = $1", [reference]);
  if (!payment) throw notFound("Payment");
  if (payment.status !== "pending") return { status: payment.status };
  if (payment.provider !== "paystack" || gateway.kind !== "paystack") return { status: payment.status };
  let result;
  try {
    result = await verifyTransaction(gateway, reference);
  } catch (error) {
    console.error("[payment] provider verification failed", { code: error.code ?? error.name });
    return { status: "pending" };
  }
  if (result.reference !== reference) return { status: "pending" };
  return applyVerification(db, { reference, result, actor: { id: null, role: "provider" }, secret });
}

/**
 * result: { status: "success" | "failed" | "pending", amountKobo, currency, channel, paidAt }.
 * Idempotent: a payment that is already paid returns immediately; the unique index allows one paid payment
 * per order, so a second successful payment for the same order is recorded as invalid and flagged for refund.
 */
export async function applyVerification(db, { reference, result, actor, secret }) {
  const outcome = await withTransaction(db, async (tx) => {
    const { rows: [payment] } = await tx.query("SELECT * FROM commerce.payments WHERE reference = $1 FOR UPDATE", [reference]);
    if (!payment) throw notFound("Payment");
    if (payment.status === "paid") return { status: "paid", alreadyApplied: true, orderId: payment.order_id };
    if (payment.status !== "pending") return { status: payment.status, orderId: payment.order_id };
    const order = await lockOrder(tx, "id", payment.order_id);

    if (result.status === "pending") return { status: "pending", orderId: order.id };
    if (result.status === "failed") {
      await tx.query("UPDATE commerce.payments SET status = 'failed', failure_reason = $2, updated_at = statement_timestamp() WHERE id = $1", [payment.id, result.reason ?? "declined by provider"]);
      await audit(tx, actor, "payment.failed", "payment", reference, { provider: payment.provider });
      await notify(tx, {
        key: `payment.failed:${reference}`,
        recipient: { userId: order.customer_id ?? undefined, email: order.contact_email },
        event: "payment.failed",
        payload: { orderNumber: order.order_number, reference },
      });
      return { status: "failed", orderId: order.id };
    }

    const problem = result.currency !== "NGN" || result.amountKobo !== payment.amount_kobo || payment.amount_kobo !== order.total_kobo
      ? "amount_mismatch"
      : order.status !== "received" ? `order_${order.status}` : null;
    if (problem) {
      await tx.query(
        "UPDATE commerce.payments SET status = 'invalid', failure_reason = $2, channel = $3, updated_at = statement_timestamp() WHERE id = $1",
        [payment.id, `${problem}: refund or manual review required`, result.channel ?? null],
      );
      await tx.query("UPDATE commerce.orders SET needs_review = true WHERE id = $1", [order.id]);
      await audit(tx, actor, "payment.invalid", "payment", reference, { problem, amountKobo: result.amountKobo, currency: result.currency, expectedKobo: order.total_kobo });
      await notifyAdmins(tx, { key: `payment.review:${reference}`, event: "payment.review", payload: { orderNumber: order.order_number, reference, problem } });
      return { status: "invalid", orderId: order.id, problem };
    }

    await tx.query(
      `UPDATE commerce.payments SET status = 'paid', channel = $2, provider_paid_at = $3, verified_at = statement_timestamp(), verified_by = $4,
         updated_at = statement_timestamp() WHERE id = $1`,
      [payment.id, result.channel ?? null, result.paidAt ?? null, actor.role === "admin" ? actor.id : null],
    );
    await transitionOrder(tx, order, "paid", actor, `payment ${reference}`);
    const lowStock = await commitStock(tx, order.id);
    const receiptNumber = await issueReceipt(tx, { orderId: order.id, paymentId: payment.id, secret });
    await audit(tx, actor, "payment.verified", "payment", reference, { provider: payment.provider, amountKobo: payment.amount_kobo, test: payment.provider === "test" });

    const customer = { userId: order.customer_id ?? undefined, email: order.contact_email, phone: order.contact_phone };
    await notify(tx, {
      key: `payment.success:${order.id}`, recipient: customer, event: "payment.success",
      payload: { orderNumber: order.order_number, receiptNumber, totalKobo: order.total_kobo, test: payment.provider === "test" },
      channels: ["in_app", "email", "sms", "whatsapp"],
    });
    for (const item of lowStock) {
      await notify(tx, { key: `stock.low:${order.distributor_id}:${item.productId}:${order.id}`, recipient: { userId: order.distributor_id }, event: "stock.low", payload: item });
    }

    // D-149: assignment emails only after payment is verified and the chosen distributor can still take the order.
    const assignment = await confirmAssignment(tx, order, actor);
    if (!assignment.assigned) return { status: "paid", orderId: order.id, receiptNumber, assigned: false };
    if (assignment.distributor.auto_accept) await acceptOrder(tx, order, SYSTEM);
    await sendAssignmentNotices(tx, order);
    return { status: "paid", orderId: order.id, receiptNumber };
  });
  // Matching runs in its own transaction after payment is committed; the worker retries if this fails.
  if (outcome.status === "paid" && !outcome.alreadyApplied && outcome.assigned !== false) await tryMatch(db, outcome.orderId).catch(() => {});
  return outcome;
}

/** paid → processing → awaiting_driver, opening the delivery record. */
export async function acceptOrder(tx, order, actor) {
  await transitionOrder(tx, order, "processing", actor);
  await notifyCustomerStatus(tx, order);
  await transitionOrder(tx, order, "awaiting_driver", SYSTEM, "logistics requested");
  await openDelivery(tx, order.id);
}

/** Customer says a bank transfer was sent. Nothing is marked paid: an admin must verify it. */
export async function submitTransfer(db, { reference, narration }) {
  return withTransaction(db, async (tx) => {
    const { rows: [payment] } = await tx.query(
      "SELECT p.*, o.order_number FROM commerce.payments AS p JOIN commerce.orders AS o ON o.id = p.order_id WHERE p.reference = $1 FOR UPDATE OF p",
      [reference],
    );
    if (!payment || payment.provider !== "bank_transfer") throw notFound("Payment");
    if (payment.status !== "pending") throw new HttpError(409, "payment_not_pending", "This payment is no longer pending.");
    await tx.query(
      "UPDATE commerce.payments SET transfer_narration = $2, transfer_submitted_at = statement_timestamp(), updated_at = statement_timestamp() WHERE id = $1",
      [payment.id, narration],
    );
    await notifyAdmins(tx, { key: `payment.transfer_submitted:${reference}`, event: "payment.transfer_submitted", payload: { orderNumber: payment.order_number, reference, amountKobo: payment.amount_kobo } });
    return { status: "pending", awaiting: "verification" };
  });
}
