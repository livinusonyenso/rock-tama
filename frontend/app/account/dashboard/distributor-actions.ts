"use server";
import { revalidatePath } from "next/cache";
import type { FormResult } from "@/components/ui/ActionForm";
import { routes } from "@/content/routes";
import { commerceCall, isOrderNumber } from "@/lib/server/commerce-api";

/**
 * Distributor actions (D-145). The API scopes every request to the signed-in distributor (tenant isolation)
 * and checks approval, stock rules and order state; these actions only pass the form through.
 */
const saved = (message?: string): FormResult => ({ status: "saved", message });
const failed = (message: string): FormResult => ({ status: "error", message });
const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const optional = (value: string) => (value === "" ? undefined : value);
const statesList = (value: string) => value.split(",").map((state) => state.trim()).filter(Boolean);

export async function saveBusinessProfile(_previous: FormResult, form: FormData): Promise<FormResult> {
  const lat = field(form, "pickupLat"), lng = field(form, "pickupLng");
  const accountNumber = field(form, "settlementAccountNumber");
  const body = {
    businessName: field(form, "businessName"),
    pickupAddress: field(form, "pickupAddress"),
    pickupState: field(form, "pickupState"),
    ...(lat && lng ? { pickupLat: Number(lat), pickupLng: Number(lng) } : {}),
    coverageStates: statesList(field(form, "coverageStates")),
    settlementBank: optional(field(form, "settlementBank")),
    settlementAccountName: optional(field(form, "settlementAccountName")),
    // The API returns the account number masked; an unchanged mask means "keep the saved number".
    ...(accountNumber && !accountNumber.startsWith("*") ? { settlementAccountNumber: accountNumber } : {}),
    acceptsOrders: form.get("acceptsOrders") === "on",
    autoAccept: form.get("autoAccept") === "on",
  };
  if ((lat === "") !== (lng === "")) return failed("Enter both latitude and longitude, or neither.");
  const result = await commerceCall("/distributor/profile", { method: "PUT", body });
  if (!result.ok) return failed(result.error.message);
  revalidatePath(routes.accountDashboardBusiness.path);
  return saved("Business profile saved.");
}

export async function updateStock(productId: string, _previous: FormResult, form: FormData): Promise<FormResult> {
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(productId)) return failed("Unknown product.");
  const number = (name: string) => (field(form, name) === "" ? undefined : Number(field(form, name)));
  const body = { onHand: number("onHand"), lowStockThreshold: number("lowStockThreshold"), minOrderQty: number("minOrderQty"), available: form.get("available") === "on" };
  if ([body.onHand, body.lowStockThreshold, body.minOrderQty].some((value) => value !== undefined && !Number.isInteger(value))) return failed("Use whole numbers.");
  const result = await commerceCall(`/distributor/stock/${productId}`, { method: "PUT", body });
  if (!result.ok) return failed(result.error.message);
  revalidatePath(routes.accountDashboardStock.path);
  return saved("Stock updated.");
}

const orderPath = (orderNumber: string) => `${routes.accountDashboardOrders.path}/${orderNumber}`;

export async function acceptOrder(orderNumber: string): Promise<FormResult> {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  const result = await commerceCall(`/distributor/orders/${orderNumber}/accept`, { method: "POST" });
  if (!result.ok) return failed(result.error.message);
  revalidatePath(orderPath(orderNumber));
  return saved("Order accepted. We are finding a driver.");
}

export async function requestDriver(orderNumber: string): Promise<FormResult> {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  const result = await commerceCall(`/distributor/orders/${orderNumber}/request-driver`, { method: "POST" });
  if (!result.ok) return failed(result.error.message);
  revalidatePath(orderPath(orderNumber));
  return saved("Driver search started.");
}

export async function rejectOrder(orderNumber: string, _previous: FormResult, form: FormData): Promise<FormResult> {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  const reason = field(form, "reason");
  if (reason.length < 3 || reason.length > 300) return failed("Give a reason the customer will understand (3–300 characters).");
  const result = await commerceCall(`/distributor/orders/${orderNumber}/reject`, { method: "POST", body: { reason } });
  if (!result.ok) return failed(result.error.message);
  revalidatePath(orderPath(orderNumber));
  return saved("Order rejected. Stock returned; the customer's refund is flagged for review.");
}
