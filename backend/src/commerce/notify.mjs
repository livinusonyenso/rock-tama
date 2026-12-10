/**
 * Notification outbox (D-143). Business code only enqueues rows inside its own transaction; the worker
 * delivers them with retries (src/worker.mjs). In-app notifications are stored as sent immediately.
 * dedupe_key makes every enqueue idempotent, so retried events never notify twice.
 */

const defaultEnabled = { email: true, sms: false, whatsapp: false, push: false };
export const NOTIFICATION_CHANNELS = ["email", "sms", "whatsapp", "push"];

async function enabledChannels(db, userId) {
  const enabled = { ...defaultEnabled };
  if (!userId) return enabled;
  const { rows } = await db.query("SELECT channel, enabled FROM commerce.notification_preferences WHERE user_id = $1", [userId]);
  for (const row of rows) enabled[row.channel] = row.enabled;
  return enabled;
}

/**
 * recipient: { userId } for an account, or { email, phone } for a guest.
 * channels: which channels this event uses; user preferences then filter the external ones.
 */
export async function notify(db, { key, recipient, event, payload = {}, channels = ["in_app", "email"] }) {
  const enabled = await enabledChannels(db, recipient.userId);
  for (const channel of channels) {
    if (channel === "in_app" && !recipient.userId) continue;
    if (channel !== "in_app" && !enabled[channel]) continue;
    const address = channel === "email" ? recipient.email ?? null : ["sms", "whatsapp"].includes(channel) ? recipient.phone ?? null : null;
    if (channel !== "in_app" && channel !== "push" && !address && !recipient.userId) continue;
    await db.query(
      `INSERT INTO commerce.notifications (dedupe_key, user_id, address, channel, event, payload, status)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [`${key}:${channel}`, recipient.userId ?? null, address, channel, event, JSON.stringify(payload), channel === "in_app" ? "sent" : "pending"],
    );
  }
}

export async function notifyAdmins(db, { key, event, payload }) {
  const { rows } = await db.query("SELECT id FROM auth.users WHERE role = 'admin' AND status = 'approved'");
  for (const admin of rows) await notify(db, { key: `${key}:${admin.id}`, recipient: { userId: admin.id }, event, payload });
}
