import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { capabilityToken, ORDER_NUMBER, orderNumber, otpCode, PAYMENT_REFERENCE, paymentReference, RECEIPT_NUMBER, receiptNumber, sameToken } from "../src/commerce/ids.mjs";
import { commission, deliveryFee, normaliseLines, priceLines } from "../src/commerce/pricing.mjs";
import { canTransition, driverAvailability, ORDER_STATUSES, sourcesOf } from "../src/commerce/status.mjs";
import { settingValidators } from "../src/commerce/settings.mjs";
import { gatewayConfig, validWebhookSignature } from "../src/payments/gateway.mjs";
import { driverProblem, haversineKm, rankDrivers, scoreDriver, vehicleFit } from "../src/logistics/scoring.mjs";
import { createAdapters } from "../src/worker.mjs";
import { renderEmail } from "../src/commerce/email-templates.mjs";
import { assignmentProblem } from "../src/commerce/assignment.mjs";

const matching = { weights: { distance: 0.45, workload: 0.2, capacity: 0.15, vehicle: 0.1, serviceArea: 0.1 }, maxDistanceKm: 40, retrySeconds: [60], notifyAfterAttempts: 1 };
const products = [
  { id: "750-single", name: "Single bottle", detail: "750 ml", price_kobo: 65000, load_units: 1, active: true },
  { id: "1500-carton", name: "Carton", detail: "12 × 1.5 L", price_kobo: 1450000, load_units: 10, active: true },
  { id: "unpriced", name: "Pack", detail: "24", price_kobo: null, load_units: 1, active: true },
];

test("identifiers match the formats the database enforces", () => {
  for (let i = 0; i < 50; i += 1) {
    assert.match(orderNumber(), ORDER_NUMBER);
    assert.match(paymentReference(), PAYMENT_REFERENCE);
    assert.match(receiptNumber(), RECEIPT_NUMBER);
    assert.match(otpCode(), /^\d{6}$/);
  }
});

test("capability tokens are stable per purpose and id and compared safely", () => {
  const secret = "s".repeat(40);
  const token = capabilityToken(secret, "order", "abc");
  assert.equal(token, capabilityToken(secret, "order", "abc"));
  assert.notEqual(token, capabilityToken(secret, "receipt", "abc"));
  assert.ok(sameToken(token, token));
  assert.ok(!sameToken(token, `${token}x`));
  assert.ok(!sameToken(token, undefined));
});

test("order lines are merged, sorted and bounded", () => {
  assert.deepEqual(normaliseLines([{ productId: "750-single", quantity: 2 }, { productId: "1500-carton", quantity: 1 }, { productId: "750-single", quantity: 3 }]),
    [{ productId: "1500-carton", quantity: 1 }, { productId: "750-single", quantity: 5 }]);
  assert.throws(() => normaliseLines([]), { code: "invalid_input" });
  assert.throws(() => normaliseLines([{ productId: "750-single", quantity: 0 }]), { code: "invalid_input" });
  assert.throws(() => normaliseLines([{ productId: "750-single", quantity: 1.5 }]), { code: "invalid_input" });
  assert.throws(() => normaliseLines([{ productId: "750-single", quantity: 6000 }, { productId: "750-single", quantity: 6000 }]), { code: "invalid_input" });
});

test("prices come from the catalogue, never the request", () => {
  const priced = priceLines(products, [{ productId: "1500-carton", quantity: 2 }, { productId: "750-single", quantity: 3, priceKobo: 1 }]);
  assert.equal(priced.subtotalKobo, 2 * 1450000 + 3 * 65000);
  assert.equal(priced.loadUnits, 23);
  assert.throws(() => priceLines(products, [{ productId: "unpriced", quantity: 1 }]), { code: "product_unavailable" });
  assert.throws(() => priceLines(products, [{ productId: "missing", quantity: 1 }]), { code: "product_unavailable" });
});

test("delivery fee uses the state rule when present, else the default; commission excludes the fee", () => {
  const setting = { baseKobo: 100000, perLoadUnitKobo: 1000, byState: { Lagos: { baseKobo: 300000, perLoadUnitKobo: 0 } } };
  assert.equal(deliveryFee(setting, "Anambra", 10), 110000);
  assert.equal(deliveryFee(setting, " lagos ", 10), 300000);
  assert.equal(deliveryFee({ baseKobo: 0, perLoadUnitKobo: 0, byState: {} }, "Enugu", 5), 0);
  assert.equal(commission({ percentBasisPoints: 250 }, 1_000_000), 25_000);
  assert.equal(commission({ percentBasisPoints: 0 }, 1_000_000), 0);
});

test("order statuses only move along allowed edges", () => {
  assert.ok(canTransition("received", "paid"));
  assert.ok(canTransition("awaiting_driver", "driver_assigned"));
  assert.ok(canTransition("driver_assigned", "awaiting_driver"));
  assert.ok(!canTransition("received", "delivered"));
  assert.ok(!canTransition("cancelled", "paid"));
  assert.ok(!canTransition("delivered", "cancelled"));
  assert.ok(!canTransition("out_for_delivery", "cancelled"));
  assert.deepEqual(sourcesOf("paid"), ["received"]);
  for (const status of ORDER_STATUSES) assert.ok(!canTransition(status, status));
});

test("driver availability is derived from active orders", () => {
  assert.equal(driverAvailability(false, []), "offline");
  assert.equal(driverAvailability(true, []), "available");
  assert.equal(driverAvailability(true, ["driver_assigned"]), "assigned");
  assert.equal(driverAvailability(false, ["out_for_delivery"]), "on_delivery");
});

const driver = (overrides) => ({ userId: "a", online: true, vehicleType: "van", capacityUnits: 100, maxActiveOrders: 1, activeOrders: 0, serviceStates: [], lat: 6.2, lng: 7.0, ...overrides });
const order = { loadUnits: 20, deliveryState: "Anambra", pickup: { lat: 6.21, lng: 7.07 }, destination: { lat: 6.15, lng: 6.79 } };

test("haversine distance is accurate enough for matching", () => {
  const km = haversineKm({ lat: 6.2, lng: 7.0 }, { lat: 6.2, lng: 7.1 });
  assert.ok(km > 10.9 && km < 11.2, String(km));
  assert.equal(haversineKm({ lat: null, lng: 1 }, { lat: 1, lng: 1 }), null);
});

test("ineligible drivers are never scored", () => {
  assert.equal(scoreDriver(driver({ online: false }), order, matching), null);
  assert.equal(scoreDriver(driver({ activeOrders: 1 }), order, matching), null);
  assert.equal(scoreDriver(driver({ capacityUnits: 10 }), order, matching), null);
  assert.equal(scoreDriver(driver({ vehicleType: "motorcycle" }), order, matching), null);
  assert.equal(scoreDriver(driver({ serviceStates: ["Lagos"] }), order, matching), null);
  assert.equal(scoreDriver(driver({ lat: 9.0, lng: 7.5 }), order, matching), null);
  assert.equal(vehicleFit("motorcycle", 3), 1);
  assert.equal(vehicleFit("motorcycle", 30), 0);
  assert.ok(vehicleFit("truck", 3) < vehicleFit("van", 3));
});

test("ranking prefers nearer, idle, right-sized drivers in the delivery state", () => {
  const ranked = rankDrivers([
    driver({ userId: "far", lat: 6.45, lng: 7.3 }),
    driver({ userId: "near", serviceStates: ["anambra"] }),
    driver({ userId: "truck", vehicleType: "truck", capacityUnits: 1000 }),
    driver({ userId: "busy", activeOrders: 1, maxActiveOrders: 2 }),
    driver({ userId: "offline", online: false }),
  ], order, matching);
  assert.deepEqual(ranked.map((entry) => entry.userId), ["near", "truck", "busy", "far"]);
  assert.ok(ranked[0].etaMinutes > 0);
});

test("settings validators reject malformed or unknown values", () => {
  assert.deepEqual(settingValidators.commission({ percentBasisPoints: 300 }), { percentBasisPoints: 300, configured: true });
  assert.throws(() => settingValidators.commission({ percentBasisPoints: 9000 }), { code: "invalid_input" });
  assert.throws(() => settingValidators.commission({ percentBasisPoints: 1, extra: true }), { code: "invalid_input" });
  assert.throws(() => settingValidators.bank_transfer({ bankName: "Bank", accountName: "Name", accountNumber: "123" }), { code: "invalid_input" });
  const fee = settingValidators.delivery_fee({ baseKobo: 50000, perLoadUnitKobo: 0, byState: { Lagos: { baseKobo: 1, perLoadUnitKobo: 2 } } });
  assert.equal(fee.byState.Lagos.perLoadUnitKobo, 2);
});

test("payment gateway configuration fails closed", () => {
  assert.equal(gatewayConfig({}).kind, "unavailable");
  assert.equal(gatewayConfig({ PAYMENT_TEST_MODE: "enabled" }).kind, "test");
  assert.equal(gatewayConfig({ PAYMENT_TEST_MODE: "enabled", DEPLOY_MODE: "production" }).kind, "unavailable");
  assert.equal(gatewayConfig({ PAYSTACK_SECRET_KEY: "pk_live_x" }).kind, "unavailable");
  const paystack = gatewayConfig({ PAYSTACK_SECRET_KEY: "sk_test_abc123" });
  assert.equal(paystack.kind, "paystack");
  assert.equal(paystack.live, false);
});

test("webhook signatures are HMAC-SHA512 of the raw body", () => {
  const body = Buffer.from('{"event":"charge.success"}');
  const signature = createHmac("sha512", "sk_test_key").update(body).digest("hex");
  assert.ok(validWebhookSignature("sk_test_key", body, signature));
  assert.ok(!validWebhookSignature("sk_test_other", body, signature));
  assert.ok(!validWebhookSignature("sk_test_key", Buffer.from("{}"), signature));
  assert.ok(!validWebhookSignature("sk_test_key", body, "abc"));
  assert.ok(!validWebhookSignature("sk_test_key", body, undefined));
});

test("notifications stay in the sandbox unless email is explicitly live", async () => {
  let calls = 0;
  const fakeFetch = async () => { calls += 1; return { ok: true }; };
  const note = { dedupe_key: "k", event: "order.received", payload: { orderNumber: "RT-ORD-20261210-ABCDEF" } };
  assert.equal(await createAdapters({ RESEND_API_KEY: "re_x", NOTIFY_EMAIL_FROM: "a@b.test" }, fakeFetch).email(note, "c@d.test"), "sandbox");
  assert.deepEqual(await createAdapters({ NOTIFY_LIVE: "enabled", RESEND_API_KEY: "re_x", NOTIFY_EMAIL_FROM: "a@b.test" }, fakeFetch).email(note, "c@d.test"), { status: "sent", providerId: null });
  assert.equal(calls, 1);
  const adapters = createAdapters({ NOTIFY_LIVE: "enabled" }, fakeFetch);
  assert.equal(await adapters.sms(note, "+2348000000000"), "sandbox");
  assert.equal(await adapters.whatsapp(note, "+2348000000000"), "sandbox");
});

test("assignment emails carry what each recipient needs (D-149)", () => {
  const delivery = { address: "4 Customer Close", city: "Awka", state: "Anambra", notes: "Gate is blue" };
  const toDistributor = renderEmail({ event: "order.assigned", payload: {
    orderNumber: "RT-ORD-20261217-ABCDEF", items: [{ name: "Carton", detail: "12 × 1.5 L", quantity: 2 }], delivery,
    customer: { name: "Ada Buyer", phone: "+234 803 111 2222" }, test: false,
  } });
  assert.equal(toDistributor.subject, "ROCK-TAMA: New order to deliver");
  for (const part of ["RT-ORD-20261217-ABCDEF", "2 x Carton (12 × 1.5 L)", "4 Customer Close, Awka, Anambra", "Gate is blue", "Ada Buyer, +234 803 111 2222"]) {
    assert.ok(toDistributor.text.includes(part), part);
  }
  assert.ok(!toDistributor.text.includes("TEST PAYMENT"));

  const toCustomer = renderEmail({ event: "order.distributor_assigned", payload: {
    orderNumber: "RT-ORD-20261217-ABCDEF", distributor: { businessName: "Test Water Depot", phone: "+234 803 000 0000" }, delivery, status: "paid", label: "Paid", test: true,
  } });
  assert.equal(toCustomer.subject, "ROCK-TAMA: Your distributor has been assigned (TEST)");
  for (const part of ["TEST PAYMENT", "RT-ORD-20261217-ABCDEF", "Order status: Paid", "Distributor: Test Water Depot", "Distributor phone: +234 803 000 0000", "4 Customer Close, Awka, Anambra"]) {
    assert.ok(toCustomer.text.includes(part), part);
  }
  const noPhone = renderEmail({ event: "order.distributor_assigned", payload: { orderNumber: "RT-ORD-20261217-ABCDEF", distributor: { businessName: "Depot", phone: null }, delivery, label: "Paid" } });
  assert.ok(noPhone.text.includes("Your distributor will contact you"));

  const failed = renderEmail({ event: "order.assignment_failed", payload: { orderNumber: "RT-ORD-20261217-ABCDEF", problem: "distributor_paused", businessName: "Depot" } });
  assert.ok(failed.text.includes("paused new orders"));
  // Events without a template keep the short generic form.
  assert.deepEqual(renderEmail({ event: "order.received", payload: { orderNumber: "RT-ORD-20261217-ABCDEF" } }),
    { subject: "ROCK-TAMA: We received your order", text: "We received your order\nOrder: RT-ORD-20261217-ABCDEF" });
});

test("welcome emails fit the account type (D-157)", () => {
  const siteUrl = "https://shop.example";
  const customer = renderEmail({ event: "account.welcome", payload: { name: "Ada Buyer", role: "customer", status: "approved", siteUrl } });
  assert.equal(customer.subject, "ROCK-TAMA: Welcome");
  for (const part of ["Hello Ada Buyer,", "Your account is ready.", "Shop: https://shop.example/shop", "Your orders: https://shop.example/orders",
    "If you did not create this account, please contact us: https://shop.example/contact"]) {
    assert.ok(customer.text.includes(part), part);
  }
  assert.ok(!customer.text.includes("reviewing"));

  for (const [role, label] of [["driver", "delivery driver"], ["distributor", "distributor"]]) {
    const pending = renderEmail({ event: "account.welcome", payload: { name: "Emeka", role, status: "pending", siteUrl } });
    for (const part of [`registering with ROCK-TAMA as a ${label}.`, "Our team is reviewing your details.", "Sign in: https://shop.example/account/login",
      "If you did not create this account"]) {
      assert.ok(pending.text.includes(part), `${role}: ${part}`);
    }
    assert.ok(!pending.text.includes("Your account is ready."), role);
  }
});

test("a paid order keeps its distributor only while the distributor can take orders", () => {
  const ok = { role: "distributor", status: "approved", accepts_orders: true };
  assert.equal(assignmentProblem(ok), null);
  assert.equal(assignmentProblem(null), "distributor_missing");
  assert.equal(assignmentProblem({ ...ok, status: "suspended" }), "distributor_not_approved");
  assert.equal(assignmentProblem({ ...ok, accepts_orders: false }), "distributor_paused");
});

test("email failures: refused messages are permanent, outages are retried, provider ids are kept", async () => {
  const env = { NOTIFY_LIVE: "enabled", RESEND_API_KEY: "re_x", NOTIFY_EMAIL_FROM: "a@b.test" };
  const note = { dedupe_key: "order.assigned:x:email", event: "order.assigned", payload: { orderNumber: "RT-ORD-20261217-ABCDEF" } };
  const failing = (status) => createAdapters(env, async () => ({ ok: false, status })).email(note, "c@d.test");
  await assert.rejects(failing(422), (error) => error.permanent === true);
  for (const status of [429, 500, 503]) await assert.rejects(failing(status), (error) => error.permanent === false);
  let sentBody;
  const ok = createAdapters(env, async (_url, init) => { sentBody = JSON.parse(init.body); return { ok: true, json: async () => ({ id: "re_123" }) }; });
  assert.deepEqual(await ok.email(note, "c@d.test"), { status: "sent", providerId: "re_123" });
  assert.equal(sentBody.subject, "ROCK-TAMA: New order to deliver");
  assert.deepEqual(sentBody.to, ["c@d.test"]);
});

test("delivery states are stored by one canonical name (D-150)", async () => {
  const { canonicalState, NIGERIAN_STATES } = await import("../src/nigerian-states.mjs");
  const { state } = await import("../src/validate.mjs");
  assert.equal(NIGERIAN_STATES.length, 37);
  for (const [input, expected] of [["Lagos", "Lagos"], ["lagos", "Lagos"], ["  Lagos   State ", "Lagos"], ["Cross River State", "Cross River"], ["Abuja", "FCT"],
    ["FCT (Abuja)", "FCT"], ["Federal Capital Territory", "FCT"], ["akwa ibom", "Akwa Ibom"], ["Nassarawa", "Nasarawa"]]) {
    assert.equal(canonicalState(input), expected, input);
    assert.equal(state(input), expected, input);
  }
  assert.equal(canonicalState("Greater Accra"), null);
  assert.equal(state("Teststate abc"), "Teststate abc"); // other regions pass through unchanged
  assert.throws(() => state("<script>"), { code: "invalid_input" });
});

test("the storefront's state picker sends exactly the canonical state names (D-150)", async () => {
  const { readFile } = await import("node:fs/promises");
  const { canonicalState, NIGERIAN_STATES } = await import("../src/nigerian-states.mjs");
  const source = await readFile(new URL("../../frontend/content/accounts.ts", import.meta.url), "utf8").catch(() => null);
  if (!source) return; // backend checked out on its own
  const list = source.match(/export const nigerianStates[^=]*=\s*\[([^\]]+)\]/)?.[1];
  assert.ok(list, "nigerianStates not found in frontend/content/accounts.ts");
  const labels = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  // frontend/content/commerce.ts deliveryStates: value = label, except "FCT (Abuja)" → "FCT".
  const values = labels.map((label) => (label === "FCT (Abuja)" ? "FCT" : label));
  assert.deepEqual([...values].sort(), [...NIGERIAN_STATES].sort());
  for (const value of values) assert.equal(canonicalState(value), value);
});

test("each ineligible driver gets one plain reason; only admins may pass over 'offline' (D-151)", () => {
  assert.equal(driverProblem(driver({}), order, matching), null);
  assert.deepEqual(driverProblem(driver({ online: false }), order, matching), { code: "offline" });
  assert.deepEqual(driverProblem(driver({ activeOrders: "1" }), order, matching), { code: "busy", activeOrders: 1, maxActiveOrders: 1 });
  assert.deepEqual(driverProblem(driver({ capacityUnits: 10 }), order, matching), { code: "capacity", capacityUnits: 10, loadUnits: 20 });
  assert.deepEqual(driverProblem(driver({ vehicleType: "motorcycle" }), order, matching), { code: "vehicle", vehicleType: "motorcycle", loadUnits: 20 });
  assert.deepEqual(driverProblem(driver({ serviceStates: ["Lagos"] }), order, matching), { code: "service_area", deliveryState: "Anambra" });
  assert.equal(driverProblem(driver({ lat: 9.0, lng: 7.5 }), order, matching).code, "too_far");

  // Offline is the only rule an admin may pass over; every other rule still applies to an offline driver.
  assert.equal(driverProblem(driver({ online: false }), order, matching, { allowOffline: true }), null);
  assert.ok(scoreDriver(driver({ online: false }), order, matching, { allowOffline: true }).score > 0);
  for (const overrides of [{ activeOrders: 1 }, { capacityUnits: 10 }, { vehicleType: "motorcycle" }, { serviceStates: ["Lagos"] }, { lat: 9.0, lng: 7.5 }]) {
    assert.equal(scoreDriver(driver({ online: false, ...overrides }), order, matching, { allowOffline: true }), null, JSON.stringify(overrides));
  }
  // Automatic matching never picks an offline driver.
  assert.deepEqual(rankDrivers([driver({ online: false })], order, matching), []);
});
