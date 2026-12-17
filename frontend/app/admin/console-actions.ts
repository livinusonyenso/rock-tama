"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormResult } from "@/components/ui/ActionForm";
import { liveAdmin } from "@/lib/server/admin-console";
import { commerceCall, isOrderNumber, PAYMENT_REFERENCE } from "@/lib/server/commerce-api";

/**
 * Admin console actions (D-147). Each re-checks that the caller is a live admin; the API checks the role,
 * validates the input and writes the audit log. Money is never marked paid here without the API's own checks
 * (a bank transfer needs the exact order total seen on the bank statement).
 */
const saved = (message?: string): FormResult => ({ status: "saved", message });
const failed = (message: string): FormResult => ({ status: "error", message });
const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const orderPath = (orderNumber: string) => `/admin/orders/${orderNumber}`;

async function call(path: `/${string}`, body: unknown, done: string, revalidate: string[]): Promise<FormResult> {
  if (!(await liveAdmin())) return failed("Your admin session has ended. Sign in again.");
  const result = await commerceCall(path, { method: path.includes("/settings/") || path.includes("/products/") ? "PUT" : "POST", body });
  if (!result.ok) return failed(result.error.message);
  for (const path of revalidate) revalidatePath(path);
  return saved(done);
}

/** Naira typed by a person (e.g. "15,800" or "15800.50") → kobo, or null. */
function kobo(value: string) {
  const clean = value.replace(/[₦,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export async function lookupPurchase(form: FormData) {
  const q = field(form, "q");
  redirect(q ? `/admin/orders?q=${encodeURIComponent(q.slice(0, 120))}` : "/admin/orders");
}

export async function cancelOrder(orderNumber: string, _previous: FormResult, form: FormData) {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  return call(`/admin/orders/${orderNumber}/cancel`, { reason: field(form, "reason") }, "Order cancelled. Stock released; a paid amount is flagged for refund review.", [orderPath(orderNumber)]);
}

export async function resolveReview(orderNumber: string, _previous: FormResult, form: FormData) {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  return call(`/admin/orders/${orderNumber}/resolve`, { note: field(form, "note") }, "Marked as reviewed.", [orderPath(orderNumber)]);
}

export async function rematchOrder(orderNumber: string) {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  return call(`/admin/orders/${orderNumber}/rematch`, undefined, "Driver search run.", [orderPath(orderNumber), "/admin/logistics"]);
}

export async function assignDriver(orderNumber: string, _previous: FormResult, form: FormData) {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  // D-154: "Assign anyway" sends override with the admin's note; the API waives every rule but the delivery limit.
  const override = form.get("override") === "yes";
  const body = override ? { driverId: field(form, "driverId"), override: true, note: field(form, "note") } : { driverId: field(form, "driverId") };
  return call(`/admin/orders/${orderNumber}/assign`, body, override ? "Driver assigned (override recorded)." : "Driver assigned.", [orderPath(orderNumber), "/admin/logistics"]);
}

/** D-154: a driver arranged by phone who has no account; the admin then records each step for them. */
export async function assignOutsideDriver(orderNumber: string, _previous: FormResult, form: FormData) {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  return call(`/admin/orders/${orderNumber}/outside-driver`, { name: field(form, "name"), phone: field(form, "phone"), note: field(form, "note") },
    "Outside driver recorded. The customer can now see their name and phone.", [orderPath(orderNumber), "/admin/logistics"]);
}

export async function releaseOutsideDriver(orderNumber: string, _previous: FormResult, form: FormData) {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  return call(`/admin/orders/${orderNumber}/outside-driver/release`, { note: field(form, "note") }, "Released. The order is waiting for a driver again.", [orderPath(orderNumber), "/admin/logistics"]);
}

export async function advanceOutsideDriver(orderNumber: string, to: "picking_up" | "out_for_delivery") {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  return call(`/admin/orders/${orderNumber}/outside-driver/progress`, { to }, to === "picking_up" ? "Marked as picking up." : "Marked as on the way.", [orderPath(orderNumber), "/admin/logistics"]);
}

export async function completeOutsideDriver(orderNumber: string, _previous: FormResult, form: FormData) {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  return call(`/admin/orders/${orderNumber}/outside-driver/deliver`, { otp: field(form, "otp") }, "Delivered.", [orderPath(orderNumber), "/admin/logistics"]);
}

export async function resetDeliveryCode(orderNumber: string) {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  return call(`/admin/orders/${orderNumber}/reset-delivery-code`, undefined, "New delivery code issued to the customer.", [orderPath(orderNumber)]);
}

export async function verifyTransfer(reference: string, orderNumber: string, _previous: FormResult, form: FormData): Promise<FormResult> {
  if (!PAYMENT_REFERENCE.test(reference)) return failed("Unknown payment.");
  if (!(await liveAdmin())) return failed("Your admin session has ended. Sign in again.");
  const amountKobo = kobo(field(form, "amount"));
  if (amountKobo === null) return failed("Enter the amount shown on the bank statement, in naira.");
  const result = await commerceCall<{ payment: { status: string; problem?: string } }>(`/admin/payments/${reference}/verify-transfer`, { method: "POST", body: { amountKobo, bankReference: field(form, "bankReference") } });
  if (!result.ok) return failed(result.error.message);
  revalidatePath(orderPath(orderNumber));
  revalidatePath("/admin/payments");
  // The API marks the order paid only when the amount equals the order total; anything else is recorded as invalid.
  if (result.data.payment.status === "paid") return saved("Transfer verified: the order is paid and a receipt was issued.");
  return failed(`Not marked paid (${result.data.payment.status}${result.data.payment.problem ? `: ${result.data.payment.problem}` : ""}). The order needs review.`);
}

export async function rejectTransfer(reference: string, orderNumber: string, _previous: FormResult, form: FormData) {
  if (!PAYMENT_REFERENCE.test(reference)) return failed("Unknown payment.");
  return call(`/admin/payments/${reference}/reject-transfer`, { reason: field(form, "reason") }, "Transfer rejected; the customer can pay again.", [orderPath(orderNumber), "/admin/payments"]);
}

export async function setUserStatus(userId: string, _previous: FormResult, form: FormData) {
  if (!/^[0-9a-f-]{36}$/.test(userId)) return failed("Unknown account.");
  const status = field(form, "status");
  if (!["approved", "suspended", "rejected"].includes(status)) return failed("Choose a status.");
  const reason = field(form, "reason");
  return call(`/admin/users/${userId}/status`, { status, ...(reason ? { reason } : {}) }, `Account ${status}.`, ["/admin/users"]);
}

export async function generateSettlements(_previous: FormResult, form: FormData) {
  return call("/admin/settlements/generate", { from: field(form, "from"), to: field(form, "to") }, "Settlements calculated (records only: no money moves).", ["/admin/finance"]);
}

export async function markSettlementPaid(id: string, _previous: FormResult, form: FormData) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return failed("Unknown settlement.");
  return call(`/admin/settlements/${id}/paid`, { reference: field(form, "reference") }, "Recorded as paid.", ["/admin/finance"]);
}

export async function saveSetting(key: string, _previous: FormResult, form: FormData) {
  if (!/^[a-z_]{2,40}$/.test(key)) return failed("Unknown setting.");
  let value: unknown;
  try { value = JSON.parse(field(form, "value")); } catch { return failed("That is not valid JSON."); }
  return call(`/admin/settings/${key}`, value, "Setting saved.", ["/admin/settings"]);
}

export async function saveProduct(product: { id: string; name: string; detail: string; category: string; size_ml: number; bottles_per_unit: number; load_units: number; image_path: string | null }, _previous: FormResult, form: FormData) {
  const price = field(form, "price");
  const priceKobo = price === "" ? null : kobo(price);
  if (price !== "" && priceKobo === null) return failed("Enter a price in naira, or leave it empty for 'not priced'.");
  return call(`/admin/products/${product.id}`, {
    name: product.name, detail: product.detail, category: product.category, sizeMl: product.size_ml, bottlesPerUnit: product.bottles_per_unit,
    loadUnits: product.load_units, ...(priceKobo === null ? {} : { priceKobo }), ...(product.image_path ? { imagePath: product.image_path } : {}), active: form.get("active") === "on",
  }, "Product saved.", ["/admin/settings"]);
}
