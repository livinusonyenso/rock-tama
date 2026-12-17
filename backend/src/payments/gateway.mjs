import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Payment gateway configuration (D-143, ports D-122 to the API).
 * - Paystack when PAYSTACK_SECRET_KEY is set (sk_test_… = Paystack sandbox, sk_live_… = real money).
 * - The labelled sandbox gateway only when PAYMENT_TEST_MODE=enabled and DEPLOY_MODE is not production.
 *   It confirms nothing by itself: a person must choose the outcome on the test page, and receipts and
 *   notifications say TEST.
 * - Otherwise online payment is unavailable.
 */
export function gatewayConfig(env = process.env) {
  const key = env.PAYSTACK_SECRET_KEY?.trim();
  if (key) {
    if (!/^sk_(test|live)_[A-Za-z0-9]+$/.test(key)) return { kind: "unavailable", reason: "PAYSTACK_SECRET_KEY must start with sk_test_ or sk_live_." };
    return { kind: "paystack", secretKey: key, baseUrl: env.PAYSTACK_API_BASE_URL ?? "https://api.paystack.co", live: key.startsWith("sk_live_") };
  }
  if (env.PAYMENT_TEST_MODE === "enabled" && env.DEPLOY_MODE !== "production") return { kind: "test" };
  return { kind: "unavailable", reason: "No payment provider is configured." };
}

async function paystack(config, path, init = {}) {
  const response = await fetch(`${config.baseUrl}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${config.secretKey}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.status || !body.data) {
    const error = new Error(`Paystack ${path.split("/").slice(0, 3).join("/")} failed (${response.status})`);
    error.code = "paystack_error";
    throw error;
  }
  return body.data;
}

export async function initializeTransaction(config, { email, amountKobo, reference, callbackUrl, orderNumber }) {
  const data = await paystack(config, "/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({ email, amount: amountKobo, currency: "NGN", reference, callback_url: callbackUrl, metadata: { orderNumber } }),
  });
  return { authorizationUrl: data.authorization_url };
}

/** Normalised verification result. Only "success" can ever lead to a paid order. */
export async function verifyTransaction(config, reference) {
  const data = await paystack(config, `/transaction/verify/${encodeURIComponent(reference)}`);
  return {
    reference: data.reference,
    status: data.status === "success" ? "success" : ["failed", "abandoned", "reversed"].includes(data.status) ? "failed" : "pending",
    amountKobo: Number(data.amount),
    currency: data.currency,
    channel: data.channel ?? null,
    paidAt: data.paid_at ?? null,
  };
}

/** Paystack signs webhook bodies with HMAC-SHA512 of the raw body using the secret key. */
export function validWebhookSignature(secretKey, rawBody, signature) {
  if (typeof signature !== "string" || !/^[a-f0-9]{128}$/.test(signature)) return false;
  const expected = createHmac("sha512", secretKey).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
