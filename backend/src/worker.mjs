import { withTransaction } from "./commerce/db.mjs";
import { renderEmail } from "./commerce/email-templates.mjs";
import { expireUnpaidOrders } from "./commerce/orders.mjs";
import { matchDueOrders } from "./logistics/allocation.mjs";

/**
 * Background jobs (D-143), run in the API process on a timer. Every job is safe to run in several processes at
 * once: rows are claimed with FOR UPDATE SKIP LOCKED or re-checked under a row lock.
 *  1. expire unpaid orders and release their stock
 *  2. retry driver matching for queued orders
 *  3. deliver pending notifications, with exponential backoff, failing after 6 attempts (or at once when the
 *     provider refuses the message itself); status, attempts, last error, send time and provider id are recorded
 */

const MAX_ATTEMPTS = 6;

/**
 * Channel adapters. Only email has a real provider (Resend), and only when NOTIFY_LIVE=enabled and its key and
 * sender are set. Otherwise, and always for SMS, WhatsApp and push (no provider integrated), the message is
 * marked "sandbox": recorded, never sent. An adapter returns a status, or { status, providerId }.
 * Errors marked `permanent` (the provider refused the message itself) are not retried.
 */
export function createAdapters(env = process.env, fetchImpl = fetch) {
  const live = env.NOTIFY_LIVE === "enabled";
  return {
    async email(notification, address) {
      if (!live || !env.RESEND_API_KEY || !env.NOTIFY_EMAIL_FROM) return "sandbox";
      const { subject, text } = renderEmail(notification);
      const response = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": notification.dedupe_key.slice(0, 256) },
        body: JSON.stringify({ from: env.NOTIFY_EMAIL_FROM, to: [address], subject, text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        const error = new Error(`email provider ${response.status}`);
        // 4xx other than timeout and rate limit: the message itself was refused, so retrying cannot help.
        error.permanent = response.status >= 400 && response.status < 500 && ![408, 409, 429].includes(response.status);
        throw error;
      }
      const sent = await Promise.resolve(response.json?.()).catch(() => null);
      return { status: "sent", providerId: typeof sent?.id === "string" ? sent.id.slice(0, 200) : null };
    },
    sms: async () => "sandbox",
    whatsapp: async () => "sandbox",
    push: async () => "sandbox",
  };
}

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
        const result = await adapters[notification.channel](notification, notification.resolved_address);
        const { status, providerId = null } = typeof result === "string" ? { status: result } : result;
        await tx.query(
          `UPDATE commerce.notifications SET status = $2, attempts = attempts + 1, last_error = NULL, provider_message_id = $3,
             sent_at = CASE WHEN $2 = 'sent' THEN statement_timestamp() END WHERE id = $1`,
          [notification.id, status, providerId],
        );
      } catch (error) {
        const attempts = notification.attempts + 1;
        await tx.query(
          // Explicit types: without them PostgreSQL cannot resolve power(2, $2) and the whole batch would roll back.
          `UPDATE commerce.notifications SET attempts = $2::integer, last_error = $3::text,
             status = CASE WHEN $2::integer >= $4::integer OR $5::boolean THEN 'failed' ELSE 'pending' END,
             next_attempt_at = statement_timestamp() + power(2, $2::integer) * INTERVAL '30 seconds' WHERE id = $1`,
          [notification.id, attempts, String(error.message).slice(0, 300), MAX_ATTEMPTS, error.permanent === true],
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
