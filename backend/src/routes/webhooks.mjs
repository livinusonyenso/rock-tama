import express from "express";
import { fail } from "../auth/access.mjs";
import { route } from "../http.mjs";
import { PAYMENT_REFERENCE } from "../commerce/ids.mjs";
import { verifyWithProvider } from "../commerce/payments.mjs";
import { validWebhookSignature } from "../payments/gateway.mjs";

/**
 * Paystack webhook: POST /api/v1/payments/paystack/webhook. Server-to-server, so it has no Origin and is
 * mounted outside the origin guard. The HMAC-SHA512 signature proves the sender; the payment is still
 * re-verified through the Paystack API before anything changes. A 5xx makes Paystack retry.
 */
export function webhookRouter({ db, context }) {
  const router = express.Router();
  router.post("/paystack/webhook", express.raw({ type: "application/json", limit: "64kb" }), route(async (request, response) => {
    const gateway = context.gateway();
    if (gateway.kind !== "paystack") return fail(response, 404, "not_found", "Paystack is not configured.");
    const raw = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    if (!validWebhookSignature(gateway.secretKey, raw, request.get("x-paystack-signature"))) {
      return fail(response, 401, "invalid_signature", "Invalid signature.");
    }
    let event;
    try {
      event = JSON.parse(raw.toString("utf8"));
    } catch {
      return fail(response, 400, "invalid_input", "Invalid body.");
    }
    const reference = event?.data?.reference;
    if (["charge.success", "charge.failed"].includes(event?.event) && typeof reference === "string" && PAYMENT_REFERENCE.test(reference)) {
      const { rowCount } = await db.query("SELECT 1 FROM commerce.payments WHERE reference = $1", [reference]);
      if (rowCount === 1) {
        const result = await verifyWithProvider(db, { reference, gateway, secret: context.secret });
        if (result.status === "pending") return fail(response, 503, "try_again", "Verification pending.");
      }
    }
    return response.status(200).json({ received: true });
  }));
  return router;
}
