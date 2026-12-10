import { withTransaction } from "./commerce/db.mjs";
import { expireUnpaidOrders } from "./commerce/orders.mjs";
import { matchDueOrders } from "./logistics/allocation.mjs";

/**
 * Background jobs (D-143), run in the API process on a timer. Every job is safe to run in several processes at
 * once: rows are claimed with FOR UPDATE SKIP LOCKED or re-checked under a row lock.
 *  1. expire unpaid orders and release their stock
 *  2. retry driver matching for queued orders
 *  3. deliver pending notifications, with exponential backoff, failing after 6 attempts
 */

const MAX_ATTEMPTS = 6;

/**
 * Channel adapters. Only email has a real provider (Resend), and only when NOTIFY_LIVE=enabled and its key and
 * sender are set. Otherwise, and always for SMS, WhatsApp and push (no provider integrated), the message is
 * marked "sandbox": recorded, never sent.
 */
export function createAdapters(env = process.env, fetchImpl = fetch) {
  const live = env.NOTIFY_LIVE === "enabled";
  return {
    async email(notification, address) {
      if (!live || !env.RESEND_API_KEY || !env.NOTIFY_EMAIL_FROM) return "sandbox";
      const response = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": notification.dedupe_key.slice(0, 256) },
        body: JSON.stringify({ from: env.NOTIFY_EMAIL_FROM, to: [address], subject: subject(notification), text: body(notification) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`email provider ${response.status}`);
      return "sent";
    },
    sms: async () => "sandbox",
    whatsapp: async () => "sandbox",
    push: async () => "sandbox",
  };
}

const subjects = {
  "order.received": "We received your order",
  "order.status": "Your order status changed",
  "payment.success": "Payment confirmed: your receipt",
  "payment.failed": "Payment was not completed",
  "delivery.assigned": "New delivery assigned",
  "delivery.no_driver": "Order waiting for a driver",
  "delivery.code_reset": "Your new delivery code",
  "order.paid": "New paid order",
  "order.delivered": "Order delivered",
  "stock.low": "Low stock alert",
  "refund.required": "Refund required",
  "payment.review": "Payment needs review",
  "payment.transfer_submitted": "Bank transfer to verify",
};
const subject = (notification) => `ROCK-TAMA: ${subjects[notification.event] ?? "Update"}`;
const body = (notification) => {
  const payload = notification.payload ?? {};
  const lines = [subjects[notification.event] ?? notification.event];
  if (payload.orderNumber) lines.push(`Order: ${payload.orderNumber}`);
  if (payload.label) lines.push(`Status: ${payload.label}`);
  if (payload.receiptNumber) lines.push(`Receipt: ${payload.receiptNumber}`);
  if (payload.test) lines.push("TEST PAYMENT: no money was charged.");
  return lines.join("\n");
};

export async function dispatchNotifications(db, adapters, limit = 20) {
  return withTransaction(db, async (tx) => {
    const { rows } = await tx.query(
      `SELECT n.*, coalesce(n.address, CASE WHEN n.channel = 'email' THEN u.email ELSE u.phone END) AS resolved_address
       FROM commerce.notifications AS n LEFT JOIN auth.users AS u ON u.id = n.user_id
       WHERE n.status = 'pending' AND n.next_attempt_at <= statement_timestamp()
       ORDER BY n.next_attempt_at LIMIT $1 FOR UPDATE OF n SKIP LOCKED`,
      [limit],
    );
    for (const notification of rows) {
      if (!notification.resolved_address && notification.channel !== "push") {
        await tx.query("UPDATE commerce.notifications SET status = 'skipped', last_error = 'no address' WHERE id = $1", [notification.id]);
        continue;
      }
      try {
        const status = await adapters[notification.channel](notification, notification.resolved_address);
        await tx.query("UPDATE commerce.notifications SET status = $2, attempts = attempts + 1, last_error = NULL WHERE id = $1", [notification.id, status]);
      } catch (error) {
        const attempts = notification.attempts + 1;
        await tx.query(
          `UPDATE commerce.notifications SET attempts = $2, last_error = $3, status = CASE WHEN $2 >= $4 THEN 'failed' ELSE 'pending' END,
             next_attempt_at = statement_timestamp() + power(2, $2) * INTERVAL '30 seconds' WHERE id = $1`,
          [notification.id, attempts, String(error.message).slice(0, 300), MAX_ATTEMPTS],
        );
      }
    }
    return rows.length;
  });
}

export function startWorker({ db, intervalMs = 15_000, env = process.env }) {
  const adapters = createAdapters(env);
  let running = false;
  const jobs = [
    ["expire-orders", () => expireUnpaidOrders(db)],
    ["match-drivers", () => matchDueOrders(db)],
    ["notifications", () => dispatchNotifications(db, adapters)],
  ];
  const tick = async () => {
    if (running) return;
    running = true;
    for (const [name, job] of jobs) {
      try {
        await job();
      } catch (error) {
        console.error(`[worker] ${name} failed`, { code: error.code ?? error.name });
      }
    }
    running = false;
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return { tick, stop: () => clearInterval(timer) };
}
