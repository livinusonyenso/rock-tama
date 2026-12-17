import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const code = (length) => Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join("");
const day = (now) => now.toISOString().slice(0, 10).replaceAll("-", "");

export const orderNumber = (now = new Date()) => `RT-ORD-${day(now)}-${code(6)}`;
export const paymentReference = (now = new Date()) => `RT-PAY-${day(now)}-${code(8)}`;
export const receiptNumber = (now = new Date()) => `RT-RCT-${day(now)}-${code(6)}`;
export const otpCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

export const ORDER_NUMBER = /^RT-ORD-\d{8}-[A-Z0-9]{6}$/;
export const PAYMENT_REFERENCE = /^RT-PAY-\d{8}-[A-Z0-9]{8}$/;
export const RECEIPT_NUMBER = /^RT-RCT-\d{8}-[A-Z0-9]{6}$/;

export const sha256 = (value) => createHash("sha256").update(value).digest();

/**
 * Capability tokens for guest order tracking and shared receipt links. Derived with HMAC from a server
 * secret, so a retried request can return the same token, and only its SHA-256 is stored.
 */
export function capabilityToken(secret, purpose, id) {
  return createHmac("sha256", secret).update(`${purpose}:${id}`).digest("base64url");
}

export function sameToken(expected, received) {
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(received ?? ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function tokenSecret(env = process.env) {
  const secret = env.COMMERCE_TOKEN_SECRET ?? "";
  if (secret.length < 32) throw new Error("COMMERCE_TOKEN_SECRET must be at least 32 characters");
  return secret;
}
