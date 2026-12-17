import "server-only";
import { cookies, headers } from "next/headers";
import { apiBaseUrl, sessionCookieHeader } from "@/lib/server/api";

/**
 * Server-only client for the Express commerce API (D-143, D-144). Pages read with Server Components and write
 * with Server Actions; the browser never calls Express directly and no generic proxy exists.
 * - Only the session cookie is forwarded (sessionCookieHeader), so storefront cookies never reach the API.
 * - Writes forward the browser's Origin, which Next.js has already matched to the host for Server Actions;
 *   Express then applies its own allow-list (D-132). Without an Origin the write is refused here.
 * - Guest orders are reached with the per-order token from order creation, kept in an httpOnly cookie
 *   (never in a URL). Express stays authoritative for prices, stock, payment state and permissions.
 */

/** Commerce pages are on only when the frontend is told the API serves them (backward compatible, D-144). */
export function commerceEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.COMMERCE_API === "enabled" && apiBaseUrl(env) !== null;
}

export type OrderStatus =
  | "received" | "paid" | "processing" | "awaiting_driver" | "driver_assigned" | "picking_up" | "out_for_delivery" | "delivered" | "cancelled";

export type PaymentRecord = {
  reference: string;
  provider: "paystack" | "test" | "bank_transfer";
  amount_kobo: number;
  status: "pending" | "paid" | "failed" | "invalid" | "rejected" | "expired" | string;
  channel: string | null;
  verified_at: string | null;
  transfer_submitted_at: string | null;
  failure_reason: string | null;
  created_at: string;
};

export type OrderItem = { productId: string; name: string; detail: string; quantity: number; unitPriceKobo: number; lineKobo: number };

export type CustomerOrder = {
  orderNumber: string;
  status: OrderStatus;
  statusLabel: string;
  createdAt: string;
  reservationExpiresAt: string | null;
  items: OrderItem[];
  subtotalKobo: number;
  deliveryFeeKobo: number;
  totalKobo: number;
  delivery: { address: string; city: string; state: string; notes: string | null };
  distributor: { businessName: string; pickupState: string };
  payment: PaymentRecord | null;
  payments: PaymentRecord[];
  receiptNumber: string | null;
  /** `outside`: arranged by phone by an admin, no platform account (D-154). */
  driver: { name: string; vehicleType: string | null; phone: string | null; outside?: boolean } | null;
  deliveryCode: string | null;
  timeline: { from: OrderStatus | null; to: OrderStatus; by: string; note: string | null; at: string }[];
  cancelReason: string | null;
};

export type OrderSummary = {
  orderNumber: string;
  status: OrderStatus;
  statusLabel: string;
  totalKobo: number;
  createdAt: string;
  deliveryCity: string;
  deliveryState: string;
  paymentStatus: string | null;
};

export type Paged<T> = { items: T[]; page: number; pageSize: number; total: number };

export type StartedPayment = {
  reference: string;
  provider: PaymentRecord["provider"];
  amountKobo: number;
  authorizationUrl?: string;
  test?: boolean;
  bankDetails?: { bankName: string; accountName: string; accountNumber: string };
  narration?: string;
  instructions?: string;
};

export type Receipt = {
  brand: string;
  test: boolean;
  receiptNumber: string;
  orderNumber: string;
  transactionReference: string;
  issuedAt: string;
  paidAt: string;
  status: string;
  orderStatus: OrderStatus;
  paymentMethod: string;
  customer: { name: string; email: string; phone: string };
  deliveryAddress: string;
  items: { name: string; detail: string; quantity: number; unitPriceKobo: number; lineKobo: number }[];
  subtotalKobo: number;
  deliveryFeeKobo: number;
  totalKobo: number;
  shareUrl: string;
  whatsappShareUrl: string;
  shareMessage: string;
};

export type ApiError = { code: string; message: string; detail?: unknown };
export type ApiResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: ApiError };

const unavailable: ApiError = { code: "service_unavailable", message: "Order services are unavailable. Please try again shortly." };

type CallOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Guest access to one order. */
  orderToken?: string;
  idempotencyKey?: string;
  env?: NodeJS.ProcessEnv;
};

/** One call to the commerce API. Never throws: network and shape problems become `service_unavailable`. */
export async function commerceCall<T>(path: `/${string}`, { method = "GET", body, orderToken, idempotencyKey, env = process.env }: CallOptions = {}): Promise<ApiResult<T>> {
  const base = commerceEnabled(env) ? apiBaseUrl(env) : null;
  if (!base) return { ok: false, status: 503, error: unavailable };
  const outgoing = new Headers({ accept: "application/json" });
  const jar = await cookies();
  const session = sessionCookieHeader(jar.getAll().map(({ name, value }) => `${name}=${value}`).join("; "));
  if (session) outgoing.set("cookie", session);
  if (orderToken) outgoing.set("x-order-token", orderToken);
  if (idempotencyKey) outgoing.set("idempotency-key", idempotencyKey);
  if (method !== "GET") {
    const origin = (await headers()).get("origin");
    if (!origin) return { ok: false, status: 403, error: { code: "origin_forbidden", message: "Please reload the page and try again." } };
    outgoing.set("origin", origin);
  }
  if (body !== undefined) outgoing.set("content-type", "application/json");
  try {
    const response = await fetch(`${base}/api/v1${path}`, {
      method, headers: outgoing, body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10_000),
    });
    const payload = (await response.json().catch(() => null)) as ({ error?: ApiError } & T) | null;
    if (response.ok && payload) return { ok: true, status: response.status, data: payload };
    if (payload?.error?.code) return { ok: false, status: response.status, error: payload.error };
    return { ok: false, status: response.status >= 500 || response.status < 400 ? 503 : response.status, error: unavailable };
  } catch {
    return { ok: false, status: 503, error: unavailable };
  }
}

/** A non-JSON GET (the admin CSV export, D-147), with the same session forwarding. Null when unavailable. */
export async function commerceRaw(path: `/${string}`, env: NodeJS.ProcessEnv = process.env): Promise<Response | null> {
  const base = commerceEnabled(env) ? apiBaseUrl(env) : null;
  if (!base) return null;
  const jar = await cookies();
  const session = sessionCookieHeader(jar.getAll().map(({ name, value }) => `${name}=${value}`).join("; "));
  try {
    return await fetch(`${base}/api/v1${path}`, { headers: session ? { cookie: session } : {}, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(20_000) });
  } catch {
    return null;
  }
}

// ── Guest order access ───────────────────────────────────────────────────────────────────────────────────

const ACCESS_COOKIE = "rt_order_access";
const ORDER_NUMBER = /^RT-ORD-\d{8}-[A-Z0-9]{6}$/;
export const RECEIPT_NUMBER = /^RT-RCT-\d{8}-[A-Z0-9]{6}$/;
export const PAYMENT_REFERENCE = /^RT-PAY-\d{8}-[A-Z0-9]{8}$/;
export const isOrderNumber = (value: string) => ORDER_NUMBER.test(value);
const MAX_REMEMBERED = 10;
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

async function readAccess(): Promise<[string, string][]> {
  try {
    const parsed = JSON.parse((await cookies()).get(ACCESS_COOKIE)?.value ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is [string, string] =>
      Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string" && ORDER_NUMBER.test(entry[0]) && TOKEN.test(entry[1]));
  } catch {
    return [];
  }
}

/** Remembers a guest order's token in this browser (httpOnly, 30 days, last 10 orders). */
export async function rememberOrderToken(orderNumber: string, token: string) {
  if (!ORDER_NUMBER.test(orderNumber) || !TOKEN.test(token)) return;
  const kept = (await readAccess()).filter(([number]) => number !== orderNumber);
  (await cookies()).set(ACCESS_COOKIE, JSON.stringify([[orderNumber, token], ...kept].slice(0, MAX_REMEMBERED)), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 30 * 24 * 60 * 60,
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "enabled",
  });
}

export async function orderTokenFor(orderNumber: string) {
  return (await readAccess()).find(([number]) => number === orderNumber)?.[1];
}

/** Reads one order as its customer: the signed-in owner, or this browser's guest token. */
export async function readOrder(orderNumber: string) {
  if (!ORDER_NUMBER.test(orderNumber)) return { ok: false, status: 404, error: { code: "not_found", message: "Order not found." } } as const;
  return commerceCall<{ order: CustomerOrder }>(`/orders/${orderNumber}`, { orderToken: await orderTokenFor(orderNumber) });
}

export const naira = (kobo: number) =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 2 }).format(kobo / 100);

/** A receipt, readable with its share token or by a signed-in account that may see the order. */
export async function readReceipt(receiptNumber: string, { t, order }: { t?: string | null; order?: string | null } = {}) {
  if (!RECEIPT_NUMBER.test(receiptNumber)) return { ok: false, status: 404, error: { code: "not_found", message: "Receipt not found." } } as const;
  const query = t && TOKEN.test(t) ? `?t=${encodeURIComponent(t)}` : "";
  // A guest's own order token also opens that order's receipt (the API checks it belongs to this receipt).
  const orderToken = order && ORDER_NUMBER.test(order) ? await orderTokenFor(order) : undefined;
  return commerceCall<{ receipt: Receipt }>(`/receipts/${receiptNumber}${query}`, { orderToken });
}

/** Plain-text receipt body shared by the PDF and the printed page. */
export function receiptText(receipt: Receipt) {
  const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(receipt.paidAt));
  return [
    receipt.brand,
    receipt.test ? "TEST PAYMENT - no money was charged" : "",
    "",
    `Receipt number:        ${receipt.receiptNumber}`,
    `Order number:          ${receipt.orderNumber}`,
    `Transaction reference: ${receipt.transactionReference}`,
    `Date paid:             ${when} (WAT)`,
    `Payment method:        ${receipt.paymentMethod}`,
    `Status:                ${receipt.status}`,
    "",
    `Customer: ${receipt.customer.name}`,
    `${receipt.customer.email} | ${receipt.customer.phone}`,
    `Deliver to: ${receipt.deliveryAddress}`,
    "",
    "Items",
    ...receipt.items.map((item) => `${item.quantity} x ${item.name} (${item.detail}) @ ${naira(item.unitPriceKobo)} = ${naira(item.lineKobo)}`),
    "",
    `Subtotal:     ${naira(receipt.subtotalKobo)}`,
    `Delivery fee: ${naira(receipt.deliveryFeeKobo)}`,
    `Total paid:   ${naira(receipt.totalKobo)}`,
  ].filter((line, index, all) => line !== "" || all[index - 1] !== "").join("\n");
}

/** Guest orders placed in this browser, newest first. */
export async function rememberedOrderNumbers() {
  return (await readAccess()).map(([number]) => number);
}

// ── Distributor (D-145) ───────────────────────────────────────────────────────────────────────────────
// PostgreSQL counts and sums arrive as strings; convert with Number() where shown.

export type DistributorOrderSummary = OrderSummary & { customerName: string; needsReview: boolean };

export type DistributorDashboard = {
  ordersByStatus: Record<OrderStatus, number | string>;
  sales: { revenueKobo: number | string; revenueThisMonthKobo: number | string; commissionKobo: number | string; paidOrders: number | string };
  pendingSettlementKobo: number | string;
  inventory: { productId: string; name: string; detail: string; onHand: number; reserved: number; free: number; low: boolean; available: boolean }[];
  ownDrivers: number | string;
  deliveryPerformance: { delivered: number | string; averageMinutesFromAssignment: number | null };
  recentOrders: DistributorOrderSummary[];
};

export type StockRow = {
  productId: string; name: string; detail: string; priceKobo: number | null;
  onHand: number; reserved: number; lowStockThreshold: number; minOrderQty: number; available: boolean; listed: boolean;
};

export type DistributorProfile = {
  businessName: string; pickupAddress: string; pickupState: string; pickupLat: string | null; pickupLng: string | null;
  coverageStates: string[]; settlementBank: string | null; settlementAccountName: string | null;
  /** Masked by the API: only the last four digits. */
  settlementAccountNumber: string | null;
  acceptsOrders: boolean; autoAccept: boolean;
};

export type DistributorOrder = CustomerOrder & {
  customer: { name: string; email: string; phone: string };
  deliveryProof: { assignedAt: string | null; pickedUpAt: string | null; departedAt: string | null; deliveredAt: string | null; photoUrl: string | null; matchAttempts: number } | null;
};

/** Driver API views (D-146). Assigned/On delivery is derived by the API from active orders, never stored. */
export type DriverAvailability = "offline" | "available" | "assigned" | "on_delivery";

export type DriverProfile = {
  name: string; phone: string | null; email: string; vehicleType: string | null; vehicleDetails: string | null; vehicleRegistration: string | null;
  capacityUnits: number; maxActiveOrders: number; serviceStates: string[]; verified: boolean; managedBy: "platform" | "distributor";
  online: boolean; availability: DriverAvailability; location: { lat: string; lng: string; at: string } | null;
};

export type DriverDashboard = {
  profile: DriverProfile;
  deliveries: { delivered: number | string; deliveredToday: number | string; active: number | string };
  earnings: { deliveryFeesKobo: number | string; payRuleConfigured: boolean };
};

export type DriverOrderSummary = {
  orderNumber: string; status: OrderStatus; statusLabel: string;
  pickup: { name: string; address: string }; destination: { address: string; city: string; state: string };
  assignedAt: string | null; deliveredAt: string | null;
};

export type DriverOrder = Omit<CustomerOrder, "payment" | "payments" | "deliveryCode" | "timeline"> & {
  customer: { name: string; phone?: string };
  distributor: { businessName: string; pickupAddress: string; pickupState: string; pickupLat: string | null; pickupLng: string | null };
};

/** Admin API views (D-147). Postgres counts and sums arrive as strings. */
type Count = number | string;
export type AdminOrderRow = { orderNumber: string; status: OrderStatus; statusLabel: string; totalKobo: number; createdAt: string; deliveryCity: string; deliveryState: string; customerName: string; paymentStatus: string | null; needsReview: boolean };
export type AdminOrder = DistributorOrder & {
  customer: { name: string; email: string; phone: string; id: string | null };
  distributor: { id: string; businessName: string; pickupAddress: string; pickupState: string };
  deliveryCodeLocked: boolean; commissionKobo: number; needsReview: boolean;
  audit: { action: string; actor_id: string | null; detail: unknown; created_at: string }[];
};
export type AdminPayment = { reference: string; provider: "paystack" | "test" | "bank_transfer"; amount_kobo: number; status: string; channel: string | null; verified_at: string | null; transfer_narration: string | null; transfer_submitted_at: string | null; failure_reason: string | null; created_at: string; order_number: string; contact_name: string };
export type AdminUser = { id: string; email: string; name: string; company: string | null; phone: string | null; location: string | null; role: "customer" | "driver" | "distributor" | "admin"; status: "pending" | "approved" | "suspended" | "rejected"; vehicleType: string | null; createdAt: string };
export type FinanceSummary = {
  period: { from: string; to: string };
  payments: { successful: Count; failed: Count; invalid: Count; pending: Count; collectedKobo: Count; testCollectedKobo: Count };
  revenue: { productKobo: Count; deliveryFeesKobo: Count; commissionKobo: Count; ordersNeedingReview: Count };
  byDistributor: { distributorId: string; businessName: string; orders: Count; grossKobo: Count; commissionKobo: Count }[];
  reconciliation: { amountMismatches: Count; progressedWithoutPayment: Count; paidWithoutReceipt: Count };
};
export type Settlement = { id: string; business_name: string; period_start: string; period_end: string; order_count: number; gross_kobo: Count; commission_kobo: Count; net_kobo: Count; status: "pending" | "paid"; paid_reference: string | null; paid_at: string | null };
/** GET /admin/dashboard (D-148): live figures for the admin dashboard; money in kobo. */
export type AdminDashboard = {
  days: number;
  sales: { kobo: Count; previousKobo: Count };
  orders: { count: Count; previous: Count };
  customers: { total: Count; new: Count; previousNew: Count };
  pending: { distributors: Count; drivers: Count };
  inventory: { availableUnits: Count };
  daily: { date: string; salesKobo: Count; orders: Count }[];
  channels: { channel: "customer" | "guest" | "distributor"; orders: Count }[];
  lowStock: { businessName: string; productName: string; productDetail: string; units: Count; threshold: number }[];
  topProducts: { productId: string; name: string; detail: string; imagePath: string | null; units: Count; revenueKobo: Count }[];
  recentOrders: AdminOrderRow[];
  attention: { needsReview: Count; transfersToCheck: Count };
};
export type Logistics = {
  drivers: { id: string; name: string; phone: string | null; vehicleType: string | null; accountStatus: string; availability: DriverAvailability; location: { lat: string; lng: string; at: string } | null; managedBy: string; capacityUnits: number; delivered: Count }[];
  queue: { orderNumber: string; deliveryState: string; createdAt: string; matchAttempts: number; nextMatchAt: string | null }[];
  active: { orderNumber: string; status: OrderStatus; statusLabel: string; deliveryCity: string; driverName: string; assignedAt: string }[];
};
export type AdminProduct = { id: string; name: string; detail: string; category: "bottle" | "pack" | "carton"; size_ml: number; bottles_per_unit: number; load_units: number; price_kobo: number | null; image_path: string | null; active: boolean };
/** GET /admin/orders/:number/drivers (D-151): every driver for the admin picker, with the reason when they cannot take it. */
export type DriverProblem =
  | { code: "offline" }
  | { code: "busy"; activeOrders: number; maxActiveOrders: number }
  | { code: "capacity"; capacityUnits: number; loadUnits: number }
  | { code: "vehicle"; vehicleType: string | null; loadUnits: number }
  | { code: "service_area"; deliveryState: string }
  | { code: "too_far"; distanceKm: number; maxDistanceKm: number };
export type DriverOption = {
  id: string; name: string; phone: string | null; vehicleType: string | null; capacityUnits: number; activeOrders: number; maxActiveOrders: number;
  online: boolean; managedBy: "platform" | "distributor";
  /** Matching would pick them. */ eligible: boolean;
  /** An admin may assign them: eligible, or only offline (contact them first). */ assignable: boolean;
  /** An admin may still assign them with a note, waiving every rule but the delivery limit (D-154). */ overridable: boolean;
  problem: DriverProblem | null; score: number | null; distanceKm: number | null; etaMinutes: number | null;
};
export type DriverOptions = { order: { orderNumber: string; status: OrderStatus; loadUnits: number; deliveryState: string; canAssign: boolean }; drivers: DriverOption[] };
