"use server";
import { revalidatePath } from "next/cache";
import type { FormResult } from "@/components/ui/ActionForm";
import { routes } from "@/content/routes";
import { commerceCall, isOrderNumber } from "@/lib/server/commerce-api";

/**
 * Driver actions (D-146). The API only lets a driver act on orders assigned to them, checks each status
 * step and verifies the customer's delivery code; these actions pass the form through and report the result.
 */
const saved = (message?: string): FormResult => ({ status: "saved", message });
const failed = (message: string): FormResult => ({ status: "error", message });
const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const deliveryPath = (orderNumber: string) => `${routes.driverDeliveries.path}/${orderNumber}`;

/** Coordinates only when the driver chose to share them in this browser (LocationFields). */
function sharedLocation(form: FormData) {
  const lat = Number(field(form, "lat")), lng = Number(field(form, "lng"));
  return field(form, "lat") && field(form, "lng") && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {};
}

export async function setAvailability(online: boolean, _previous: FormResult, form: FormData): Promise<FormResult> {
  const result = await commerceCall("/driver/availability", { method: "POST", body: { online, ...sharedLocation(form) } });
  if (!result.ok) return failed(result.error.message);
  revalidatePath(routes.driverDashboard.path);
  return saved(online ? "You are online. New deliveries near you will be offered to you." : "You are offline.");
}

export async function saveVehicleProfile(_previous: FormResult, form: FormData): Promise<FormResult> {
  const capacity = Number(field(form, "capacityUnits"));
  if (!Number.isInteger(capacity) || capacity < 1) return failed("Enter how many units your vehicle carries (a whole number).");
  const states = field(form, "serviceStates").split(",").map((state) => state.trim()).filter(Boolean);
  const result = await commerceCall("/driver/profile", {
    method: "PUT",
    body: { capacityUnits: capacity, serviceStates: states, vehicleDetails: field(form, "vehicleDetails") || undefined, vehicleRegistration: field(form, "vehicleRegistration") || undefined },
  });
  if (!result.ok) return failed(result.error.message);
  revalidatePath(routes.driverProfile.path);
  revalidatePath(routes.driverDashboard.path);
  return saved("Vehicle details saved.");
}

async function step(orderNumber: string, action: "start-pickup" | "depart" | "decline", done: string): Promise<FormResult> {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  const result = await commerceCall(`/driver/orders/${orderNumber}/${action}`, { method: "POST" });
  if (!result.ok) return failed(result.error.message);
  revalidatePath(deliveryPath(orderNumber));
  revalidatePath(routes.driverDeliveries.path);
  return saved(done);
}

export async function startPickup(orderNumber: string) {
  return step(orderNumber, "start-pickup", "Pickup started.");
}

export async function departForDelivery(orderNumber: string) {
  return step(orderNumber, "depart", "On the way. The customer can now see their delivery code.");
}

export async function declineDelivery(orderNumber: string) {
  return step(orderNumber, "decline", "Delivery declined. You are now offline; we are finding another driver.");
}

export async function confirmDelivery(orderNumber: string, _previous: FormResult, form: FormData): Promise<FormResult> {
  if (!isOrderNumber(orderNumber)) return failed("Unknown order.");
  const otp = field(form, "otp");
  if (!/^\d{6}$/.test(otp)) return failed("Enter the customer's 6-digit delivery code.");
  const photoUrl = field(form, "photoUrl");
  if (photoUrl && !/^https:\/\/\S+$/.test(photoUrl)) return failed("The photo link must start with https://.");
  const location = sharedLocation(form);
  const result = await commerceCall(`/driver/orders/${orderNumber}/deliver`, {
    method: "POST",
    body: { otp, ...(photoUrl ? { photoUrl } : {}), ...("lat" in location ? { ...location, locationConsent: true } : {}) },
  });
  if (!result.ok) return failed(result.error.message);
  revalidatePath(deliveryPath(orderNumber));
  revalidatePath(routes.driverDeliveries.path);
  return saved("Delivered. Thank you!");
}
