import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import pg from "pg";
import { createApp } from "../../src/app.mjs";
import { hashValue } from "../../src/auth/security.mjs";
import { expireUnpaidOrders } from "../../src/commerce/orders.mjs";
import { matchDueOrders } from "../../src/logistics/allocation.mjs";
import { createAdapters, dispatchNotifications } from "../../src/worker.mjs";

/**
 * End-to-end commerce flows (D-143) against real PostgreSQL with committed transactions, so concurrency and
 * privileges are real. The API runs as rocktama_api; fixtures are created and removed by rocktama_migrator.
 * Every row this test creates is tied to its own users and removed afterwards; settings are restored.
 */

const apiUrl = process.env.API_DATABASE_URL;
const migratorUrl = process.env.MIGRATOR_DATABASE_URL;
const skip = apiUrl && migratorUrl ? false : "set API_DATABASE_URL and MIGRATOR_DATABASE_URL";
const origin = "http://127.0.0.1:4000";
const letters = () => Array.from(randomBytes(6), (byte) => String.fromCharCode(97 + (byte % 26))).join("");

test("commerce: checkout, payment, receipts, stock, matching, delivery, tenancy and admin", { skip, timeout: 120_000 }, async (t) => {
  const migrator = new pg.Client({ connectionString: migratorUrl });
  await migrator.connect();
  const pool = new pg.Pool({ connectionString: apiUrl, max: 8 });
  const env = { COMMERCE_TOKEN_SECRET: randomBytes(32).toString("hex"), PAYMENT_TEST_MODE: "enabled" };
  const app = createApp({ db: pool, authOrigin: origin, env, commerce: true });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;

  const state = `Teststate ${letters()}`;
  const users = [];
  const { rows: savedSettings } = await migrator.query("SELECT key, value FROM commerce.settings");
  await migrator.query("DELETE FROM auth.rate_limits WHERE scope IN ('order_ip', 'payment_ip', 'otp_order')");

  t.after(async () => {
    server.closeAllConnections();
    server.close();
    try {
      await cleanup();
    } finally {
      await pool.end();
      await migrator.end();
    }
  });

  async function cleanup() {
    const ids = users.map((user) => user.id);
    const orders = (await migrator.query("SELECT id, order_number FROM commerce.orders WHERE distributor_id = ANY($1::uuid[])", [ids])).rows;
    const orderIds = orders.map((row) => row.id);
    const references = (await migrator.query("SELECT reference FROM commerce.payments WHERE order_id = ANY($1::uuid[])", [orderIds])).rows.map((row) => row.reference);
    await migrator.query("DELETE FROM commerce.notifications WHERE user_id = ANY($1::uuid[]) OR payload->>'orderNumber' = ANY($2::text[])", [ids, orders.map((row) => row.order_number)]);
    await migrator.query("DELETE FROM commerce.settlements WHERE distributor_id = ANY($1::uuid[])", [ids]);
    for (const table of ["receipts", "deliveries", "order_events", "stock_movements", "payments", "order_items"]) {
      await migrator.query(`DELETE FROM commerce.${table} WHERE order_id = ANY($1::uuid[])`, [orderIds]);
    }
    await migrator.query("DELETE FROM commerce.stock_movements WHERE distributor_id = ANY($1::uuid[])", [ids]);
    await migrator.query("DELETE FROM commerce.audit_log WHERE actor_id = ANY($1::uuid[]) OR entity_id = ANY($2::text[])", [ids, [...orders.map((row) => row.order_number), ...references, ...ids]]);
    await migrator.query("DELETE FROM commerce.orders WHERE id = ANY($1::uuid[])", [orderIds]);
    await migrator.query("DELETE FROM commerce.stock WHERE distributor_id = ANY($1::uuid[])", [ids]);
    await migrator.query("DELETE FROM commerce.drivers WHERE user_id = ANY($1::uuid[])", [ids]);
    await migrator.query("DELETE FROM commerce.addresses WHERE user_id = ANY($1::uuid[])", [ids]);
    await migrator.query("DELETE FROM commerce.distributors WHERE user_id = ANY($1::uuid[])", [ids]);
    await migrator.query("UPDATE commerce.settings SET updated_by = NULL WHERE updated_by = ANY($1::uuid[])", [ids]);
    await migrator.query("DELETE FROM commerce.notification_preferences WHERE user_id = ANY($1::uuid[])", [ids]);
    await migrator.query("DELETE FROM auth.sessions WHERE user_id = ANY($1::uuid[])", [ids]);
    await migrator.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [ids]);
    for (const { key, value } of savedSettings) await migrator.query("UPDATE commerce.settings SET value = $2, updated_by = NULL WHERE key = $1", [key, value]);
  }

  async function user(role, { status = "approved", vehicleType = null } = {}) {
    const { rows: [row] } = await migrator.query(
      `INSERT INTO auth.users (email, name, company, phone, location, role, status, vehicle_type, password_hash)
       VALUES ($1, $2, $3, '+234 803 000 0000', 'Awka', $4, $5, $6, '$argon2id$v=19$m=19456,t=2,p=1$fixture$fixture') RETURNING id, email, name`,
      [`${randomUUID()}@example.test`, `Test ${role}`, role === "distributor" ? "Test Supplies" : null, role, status, vehicleType],
    );
    users.push(row);
    const token = randomBytes(32).toString("base64url");
    await migrator.query("INSERT INTO auth.sessions (user_id, token_hash) VALUES ($1, $2)", [row.id, hashValue(token)]);
    return { ...row, cookie: `rocktama_session=${token}` };
  }

  async function api(path, { method = "GET", body, as, token, key } = {}) {
    const headers = { origin };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (as) headers.cookie = as.cookie;
    if (token) headers["x-order-token"] = token;
    if (key) headers["idempotency-key"] = key;
    const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text && response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text };
  }

  /** External (non in-app) assignment notification rows for one order, by event. */
  async function outbox(orderNumber, events = ["order.assigned", "order.distributor_assigned", "order.assignment_failed"]) {
    const { rows } = await migrator.query(
      `SELECT n.event, n.channel, n.status, n.attempts, n.last_error, n.sent_at, n.provider_message_id, n.user_id, n.address, n.payload
       FROM commerce.notifications AS n WHERE n.payload->>'orderNumber' = $1 AND n.event = ANY($2::text[]) ORDER BY n.id`,
      [orderNumber, events],
    );
    return rows;
  }

  const admin = await user("admin");
  const distributor = await user("distributor");
  const rival = await user("distributor");
  const driver = await user("driver", { vehicleType: "van" });
  const customer = await user("customer");
  const pendingDistributor = await user("distributor", { status: "pending" });

  await t.test("distributors set up profiles and stock; approval gates operations", async () => {
    const profile = { businessName: "Test Water Depot", pickupAddress: "12 Depot Road, Awka", pickupState: state, pickupLat: 6.21, pickupLng: 7.07, coverageStates: [state] };
    assert.equal((await api("/distributor/profile", { method: "PUT", as: distributor, body: profile })).status, 200);
    assert.equal((await api("/distributor/profile", { method: "PUT", as: rival, body: { ...profile, businessName: "Rival Depot", pickupState: "Elsewhere" } })).status, 200);
    assert.equal((await api("/distributor/profile", { method: "PUT", as: pendingDistributor, body: profile })).status, 200);
    assert.equal((await api("/distributor/stock/1500-carton", { method: "PUT", as: pendingDistributor, body: { onHand: 5 } })).body.error.code, "account_approval_required");
    const stock = await api("/distributor/stock/1500-carton", { method: "PUT", as: distributor, body: { onHand: 10, lowStockThreshold: 3, available: true } });
    assert.equal(stock.status, 200);
    assert.equal(stock.body.stock.onHand, 10);
    assert.equal((await api("/distributor/stock/750-single", { method: "PUT", as: distributor, body: { onHand: 100, available: true } })).status, 200);
    assert.equal((await api("/distributor/stock/750-single", { method: "PUT", as: distributor, body: { onHand: 1, adjustBy: 1 } })).status, 400);
  });

  await t.test("a state with a stocked distributor but no driver is refused before any order or payment", async () => {
    const want = [{ productId: "1500-carton", quantity: 1 }];
    const { body: { quote } } = await api("/checkout/quote", { method: "POST", body: { lines: want, deliveryState: state } });
    assert.equal(quote.available, false);
    assert.equal(quote.distributor, null);
    const contact = { name: "No Driver", email: "nodriver@example.test", phone: "+234 803 000 1111" };
    const refused = await api("/orders", { method: "POST", key: randomUUID(), body: { lines: want, delivery: { address: "1 Nowhere Road", city: "Awka", state }, contact } });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, "no_distributor_available");
    const { rows } = await migrator.query("SELECT count(*)::int AS n FROM commerce.orders WHERE contact_email = 'nodriver@example.test' AND delivery_state = $1", [state]);
    assert.equal(rows[0].n, 0);
  });

  await t.test("driver profile and availability", async () => {
    assert.equal((await api("/driver/orders", { as: driver })).body.error.code, "profile_required");
    assert.equal((await api("/driver/profile", { method: "PUT", as: driver, body: { capacityUnits: 200, serviceStates: [state], vehicleRegistration: "aaa-123-xy" } })).status, 200);
    const online = await api("/driver/availability", { method: "POST", as: driver, body: { online: true, lat: 6.2, lng: 7.0 } });
    assert.equal(online.body.profile.availability, "available");
  });

  const lines = [{ productId: "1500-carton", quantity: 2 }];
  const delivery = { address: "4 Customer Close", city: "Awka", state, lat: 6.22, lng: 7.08 };

  await t.test("quote shows full totals and recommends the in-state distributor", async () => {
    await migrator.query("UPDATE commerce.settings SET value = $1 WHERE key = 'delivery_fee'", [{ baseKobo: 150000, perLoadUnitKobo: 0, byState: {}, configured: true }]);
    const { body: { quote } } = await api("/checkout/quote", { method: "POST", body: { lines, deliveryState: state } });
    assert.equal(quote.subtotalKobo, 2 * 1450000);
    assert.equal(quote.deliveryFeeKobo, 150000);
    assert.equal(quote.totalKobo, 2 * 1450000 + 150000);
    assert.equal(quote.distributor.businessName, "Test Water Depot");
    const none = await api("/checkout/quote", { method: "POST", body: { lines: [{ productId: "1500-carton", quantity: 50 }], deliveryState: state } });
    assert.equal(none.body.quote.available, false);
  });

  let guestOrder;
  await t.test("guest checkout is idempotent and reserves stock", async () => {
    const key = randomUUID();
    const body = { lines, delivery, contact: { name: "Guest Buyer", email: "Guest@Example.test", phone: "+234 803 111 2222" } };
    const first = await api("/orders", { method: "POST", body, key });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.order.status, "received");
    assert.equal(first.body.order.totalKobo, 2 * 1450000 + 150000);
    const replay = await api("/orders", { method: "POST", body, key });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.order.orderNumber, first.body.order.orderNumber);
    assert.equal(replay.body.accessToken, first.body.accessToken);
    assert.equal((await api("/orders", { method: "POST", body, key, as: customer })).body.error.code, "idempotency_conflict");
    assert.equal((await api("/orders", { method: "POST", body })).body.error.code, "idempotency_key_required");
    guestOrder = { number: first.body.order.orderNumber, token: first.body.accessToken };
    const { rows: [stock] } = await migrator.query("SELECT on_hand, reserved FROM commerce.stock WHERE distributor_id = $1 AND product_id = '1500-carton'", [distributor.id]);
    assert.deepEqual(stock, { on_hand: 10, reserved: 2 });
    assert.equal((await api(`/orders/${guestOrder.number}`)).status, 404);
    assert.equal((await api(`/orders/${guestOrder.number}`, { token: "wrong" })).status, 404);
    assert.equal((await api(`/orders/${guestOrder.number}`, { token: guestOrder.token })).status, 200);
  });

  await t.test("concurrent orders cannot oversell", async () => {
    // 8 cartons are free; 6 concurrent orders of 2 → exactly 4 succeed.
    const results = await Promise.all(Array.from({ length: 6 }, () => api("/orders", {
      method: "POST", key: randomUUID(), body: { lines, delivery, contact: { name: "Rush", email: "rush@example.test", phone: "+234 803 111 2222" } },
    })));
    assert.equal(results.filter((result) => result.status === 201).length, 4);
    assert.ok(results.filter((result) => result.status !== 201).every((result) => result.status === 409));
    const { rows: [stock] } = await migrator.query("SELECT on_hand, reserved FROM commerce.stock WHERE distributor_id = $1 AND product_id = '1500-carton'", [distributor.id]);
    assert.deepEqual(stock, { on_hand: 10, reserved: 10 });
    // Release the four rush orders so later steps have stock again.
    for (const result of results.filter((entry) => entry.status === 201)) {
      assert.equal((await api(`/orders/${result.body.order.orderNumber}/cancel`, { method: "POST", token: result.body.accessToken })).status, 200);
    }
    const { rows: [after] } = await migrator.query("SELECT reserved FROM commerce.stock WHERE distributor_id = $1 AND product_id = '1500-carton'", [distributor.id]);
    assert.equal(after.reserved, 2);
  });

  let receiptNumber;
  let paymentReference;
  await t.test("verified test payment pays once, deducts stock, issues a receipt and matches the driver", async () => {
    assert.equal((await outbox(guestOrder.number)).length, 0, "no assignment notice before payment");
    const started = await api(`/orders/${guestOrder.number}/payments`, { method: "POST", token: guestOrder.token, body: { method: "card" } });
    assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.equal(started.body.payment.test, true);
    paymentReference = started.body.payment.reference;
    assert.equal((await api(`/payments/${paymentReference}/test-complete`, { method: "POST", body: { outcome: "success" } })).status, 404);
    const paid = await api(`/payments/${paymentReference}/test-complete`, { method: "POST", token: guestOrder.token, body: { outcome: "success" } });
    assert.equal(paid.body.payment.status, "paid");
    receiptNumber = paid.body.payment.receiptNumber;
    const again = await api(`/payments/${paymentReference}/test-complete`, { method: "POST", token: guestOrder.token, body: { outcome: "success" } });
    assert.equal(again.body.payment.alreadyApplied, true);

    // D-149: one assignment email each to the distributor and the customer, even after the replayed confirmation.
    const notices = await outbox(guestOrder.number);
    const emails = notices.filter((row) => row.channel === "email");
    assert.deepEqual(emails.map((row) => row.event).sort(), ["order.assigned", "order.distributor_assigned"]);
    const toDistributor = emails.find((row) => row.event === "order.assigned");
    assert.equal(toDistributor.user_id, distributor.id);
    assert.equal(toDistributor.payload.items.length, 1);
    assert.deepEqual([toDistributor.payload.items[0].name, toDistributor.payload.items[0].quantity], ["Carton", 2]);
    assert.match(toDistributor.payload.items[0].detail, /^12 × 1\.5 L/);
    assert.equal(toDistributor.payload.delivery.address, "4 Customer Close");
    assert.equal(toDistributor.payload.customer.phone, "+234 803 111 2222");
    assert.equal(toDistributor.payload.test, true);
    const toCustomer = emails.find((row) => row.event === "order.distributor_assigned");
    assert.equal(toCustomer.address, "guest@example.test");
    assert.deepEqual(toCustomer.payload.distributor, { businessName: "Test Water Depot", phone: "+234 803 000 0000" });
    assert.equal(toCustomer.payload.label, "Awaiting driver");
    assert.equal(notices.filter((row) => row.event === "order.assignment_failed").length, 0);
    assert.equal((await outbox(guestOrder.number, ["order.paid"])).length, 0, "the thin order.paid email is replaced");

    const { rows: [stock] } = await migrator.query("SELECT on_hand, reserved FROM commerce.stock WHERE distributor_id = $1 AND product_id = '1500-carton'", [distributor.id]);
    assert.deepEqual(stock, { on_hand: 8, reserved: 0 });
    const { body: { order } } = await api(`/orders/${guestOrder.number}`, { token: guestOrder.token });
    assert.equal(order.status, "driver_assigned");
    assert.equal(order.receiptNumber, receiptNumber);
    assert.match(order.deliveryCode, /^\d{6}$/);
    assert.deepEqual(order.timeline.map((event) => event.to), ["received", "paid", "processing", "awaiting_driver", "driver_assigned"]);

    // A second paid payment for the same order is refused and flagged, never applied twice.
    const { rows: [orderRow] } = await migrator.query("SELECT id FROM commerce.orders WHERE order_number = $1", [guestOrder.number]);
    await migrator.query("INSERT INTO commerce.payments (order_id, reference, provider, amount_kobo) VALUES ($1, 'RT-PAY-20261210-DUPL1CAT', 'test', $2)", [orderRow.id, order.totalKobo]);
    const dup = await api("/payments/RT-PAY-20261210-DUPL1CAT/test-complete", { method: "POST", token: guestOrder.token, body: { outcome: "success" } });
    assert.equal(dup.body.payment.status, "invalid");
  });

  await t.test("receipts: shared link, owner-only access and WhatsApp share text", async () => {
    assert.equal((await api(`/receipts/${receiptNumber}`)).status, 404);
    assert.equal((await api(`/receipts/${receiptNumber}?t=nope`)).status, 404);
    const viaAdmin = await api(`/receipts/${receiptNumber}`, { as: admin });
    assert.equal(viaAdmin.status, 200);
    const link = new URL(viaAdmin.body.receipt.shareUrl);
    const shared = await api(`/receipts/${receiptNumber}?t=${link.searchParams.get("t")}`);
    assert.equal(shared.status, 200);
    assert.equal(shared.body.receipt.totalKobo, 2 * 1450000 + 150000);
    assert.equal(shared.body.receipt.test, true);
    assert.match(shared.body.receipt.whatsappShareUrl, /^https:\/\/wa\.me\/\?text=/);
    assert.match(decodeURIComponent(shared.body.receipt.whatsappShareUrl), /TEST PAYMENT/);
    assert.equal((await api(`/receipts/${receiptNumber}`, { as: rival })).status, 404);
    // D-144: the order's own guest token opens its receipt; a token for another order does not.
    assert.equal((await api(`/receipts/${receiptNumber}`, { token: guestOrder.token })).status, 200);
    assert.equal((await api(`/receipts/${receiptNumber}`, { token: "x".repeat(43) })).status, 404);
  });

  await t.test("tenant isolation between distributors", async () => {
    assert.equal((await api(`/distributor/orders/${guestOrder.number}`, { as: rival })).status, 404);
    assert.equal((await api(`/distributor/orders/${guestOrder.number}`, { as: distributor })).status, 200);
    assert.equal((await api("/distributor/orders", { as: rival })).body.total, 0);
    const dashboard = await api("/distributor/dashboard", { as: distributor });
    assert.equal(dashboard.body.ordersByStatus.driver_assigned, 1);
    assert.equal(dashboard.body.inventory.find((item) => item.productId === "1500-carton").free, 8);
  });

  await t.test("driver completes the delivery only with the customer's code", async () => {
    assert.equal((await api(`/driver/orders/${guestOrder.number}`, { as: driver })).body.order.customer.phone, "+234 803 111 2222");
    assert.equal((await api(`/driver/orders/${guestOrder.number}/deliver`, { method: "POST", as: driver, body: { otp: "000000" } })).body.error.code, "invalid_transition");
    assert.equal((await api(`/driver/orders/${guestOrder.number}/start-pickup`, { method: "POST", as: driver })).status, 200);
    assert.equal((await api(`/driver/orders/${guestOrder.number}/depart`, { method: "POST", as: driver })).status, 200);
    const code = (await api(`/orders/${guestOrder.number}`, { token: guestOrder.token })).body.order.deliveryCode;
    const wrong = code === "123456" ? "654321" : "123456";
    const refused = await api(`/driver/orders/${guestOrder.number}/deliver`, { method: "POST", as: driver, body: { otp: wrong } });
    assert.equal(refused.body.error.code, "otp_incorrect");
    assert.equal(refused.body.error.detail.remainingAttempts, 4);
    const done = await api(`/driver/orders/${guestOrder.number}/deliver`, { method: "POST", as: driver, body: { otp: code, locationConsent: true, lat: 6.22, lng: 7.08 } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.order.status, "delivered");
    const proof = (await api(`/admin/orders/${guestOrder.number}`, { as: admin })).body.order.deliveryProof;
    assert.ok(proof.deliveredAt);
    assert.equal(proof.lat, 6.22);
  });

  let queued;
  await t.test("no driver available: order queues, people are told, and it matches when a driver comes online", async () => {
    await api("/driver/availability", { method: "POST", as: driver, body: { online: false } });
    const created = await api("/orders", { method: "POST", as: customer, key: randomUUID(), body: { lines: [{ productId: "750-single", quantity: 3 }], delivery } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    queued = created.body.order.orderNumber;
    const pay = await api(`/orders/${queued}/payments`, { method: "POST", as: customer, body: { method: "card" } });
    await api(`/payments/${pay.body.payment.reference}/test-complete`, { method: "POST", as: customer, body: { outcome: "success" } });
    let order = (await api(`/orders/${queued}`, { as: customer })).body.order;
    assert.equal(order.status, "awaiting_driver");
    assert.equal(order.deliveryCode, null);
    const logistics = (await api("/admin/logistics", { as: admin })).body;
    assert.equal(logistics.queue.find((entry) => entry.orderNumber === queued).matchAttempts, 1);
    const inbox = (await api("/me/notifications", { as: distributor })).body;
    assert.ok(inbox.items.some((item) => item.event === "delivery.no_driver" && item.payload.orderNumber === queued));
    assert.ok((await api("/me/notifications", { as: admin })).body.items.some((item) => item.event === "delivery.no_driver"));
    await api("/driver/availability", { method: "POST", as: driver, body: { online: true } });
    order = (await api(`/orders/${queued}`, { as: customer })).body.order;
    assert.equal(order.status, "driver_assigned");
    assert.equal((await api("/driver/dashboard", { as: driver })).body.profile.availability, "assigned");
    assert.equal(await matchDueOrders(pool), 0);
  });

  await t.test("customer history, saved addresses and preferences", async () => {
    const history = await api("/orders", { as: customer });
    assert.equal(history.body.total, 1);
    const saved = await api("/me/addresses", { method: "POST", as: customer, body: { label: "Home", line1: "4 Customer Close", city: "Awka", state } });
    assert.equal(saved.body.address.isDefault, true);
    assert.equal((await api(`/me/addresses/${saved.body.address.id}`, { method: "PATCH", as: customer, body: { label: "House" } })).body.address.label, "House");
    assert.equal((await api(`/me/addresses/${saved.body.address.id}`, { method: "DELETE", as: customer })).status, 204);
    assert.equal((await api("/me/addresses", { as: customer })).body.addresses.length, 0);
    assert.equal((await api("/me/notification-preferences", { method: "PUT", as: customer, body: { sms: true } })).status, 204);
    assert.equal((await api("/me/notification-preferences", { as: customer })).body.preferences.sms, true);
  });

  await t.test("admin permissions, purchase lookup and reconciliation", async () => {
    for (const who of [customer, distributor, driver]) assert.equal((await api("/admin/orders", { as: who })).status, 403);
    assert.equal((await api("/admin/orders")).status, 401);
    for (const q of [receiptNumber, paymentReference, guestOrder.number]) {
      const found = await api(`/admin/lookup?q=${q}`, { as: admin });
      assert.equal(found.body.match, "single", q);
      assert.equal(found.body.order.orderNumber, guestOrder.number);
      assert.ok(found.body.order.audit.some((entry) => entry.action === "payment.verified"));
    }
    assert.equal((await api(`/admin/lookup?q=${customer.id}`, { as: admin })).body.order.orderNumber, queued);
    const summary = (await api("/admin/finance/summary", { as: admin })).body;
    assert.equal(summary.reconciliation.amountMismatches, 0);
    assert.equal(summary.reconciliation.progressedWithoutPayment, 0);
    assert.equal(summary.reconciliation.paidWithoutReceipt, 0);
    const csv = await api("/admin/finance/report.csv", { as: admin });
    assert.match(csv.body, /^payment_reference,provider/);
  });

  await t.test("bank transfer is paid only after an admin verifies the exact amount", async () => {
    assert.equal((await api("/admin/settings/bank_transfer", { method: "PUT", as: admin, body: { bankName: "Test Bank", accountName: "Test Account", accountNumber: "0123456789" } })).status, 200);
    const created = await api("/orders", { method: "POST", as: customer, key: randomUUID(), body: { lines: [{ productId: "750-single", quantity: 2 }], delivery } });
    const number = created.body.order.orderNumber;
    const start = await api(`/orders/${number}/payments`, { method: "POST", as: customer, body: { method: "bank_transfer" } });
    assert.equal(start.body.payment.bankDetails.accountNumber, "0123456789");
    const reference = start.body.payment.reference;
    assert.equal((await api(`/payments/${reference}/test-complete`, { method: "POST", as: customer, body: { outcome: "success" } })).status, 404);
    assert.equal((await api(`/payments/${reference}/transfer`, { method: "POST", as: customer, body: { narration: reference } })).body.payment.status, "pending");
    assert.equal((await api(`/orders/${number}`, { as: customer })).body.order.status, "received");
    const short = await api(`/admin/payments/${reference}/verify-transfer`, { method: "POST", as: admin, body: { amountKobo: 1000, bankReference: "BANK-1" } });
    assert.equal(short.body.payment.status, "invalid");
    const order = (await api(`/admin/orders/${number}`, { as: admin })).body.order;
    assert.equal(order.status, "received");
    assert.equal(order.needsReview, true);
    const retry = await api(`/orders/${number}/payments`, { method: "POST", as: customer, body: { method: "bank_transfer" } });
    const before = (await api("/admin/dashboard", { as: admin })).body;
    const exact = await api(`/admin/payments/${retry.body.payment.reference}/verify-transfer`, { method: "POST", as: admin, body: { amountKobo: order.totalKobo, bankReference: "BANK-2" } });
    assert.equal(exact.body.payment.status, "paid");

    // D-148 dashboard: only verified, non-test money counts, and this one transfer moves every figure by exactly its order.
    for (const who of [customer, distributor, driver]) assert.equal((await api("/admin/dashboard", { as: who })).status, 403);
    assert.equal((await api("/admin/dashboard?days=3", { as: admin })).status, 400);
    const after = (await api("/admin/dashboard", { as: admin })).body;
    assert.equal(after.days, 30);
    assert.equal(after.daily.length, 30);
    assert.equal(Number(after.sales.kobo) - Number(before.sales.kobo), Number(order.totalKobo));
    assert.equal(Number(after.orders.count) - Number(before.orders.count), 1);
    const today = (d) => Number(d.daily.at(-1).salesKobo);
    assert.equal(today(after) - today(before), Number(order.totalKobo));
    const channel = (d) => Number(d.channels.find((c) => c.channel === "customer")?.orders ?? 0);
    assert.equal(channel(after) - channel(before), 1);
    const top = (d) => Number(d.topProducts.find((p) => p.productId === "750-single")?.units ?? 0);
    assert.equal(top(after) - top(before), 2);
    assert.ok(after.recentOrders.some((o) => o.orderNumber === number));
    assert.ok(Number(after.customers.total) >= 1);
  });

  await t.test("unpaid reservations expire and release stock", async () => {
    const created = await api("/orders", { method: "POST", as: customer, key: randomUUID(), body: { lines: [{ productId: "750-single", quantity: 5 }], delivery } });
    const number = created.body.order.orderNumber;
    const before = (await migrator.query("SELECT reserved FROM commerce.stock WHERE distributor_id = $1 AND product_id = '750-single'", [distributor.id])).rows[0].reserved;
    await migrator.query("UPDATE commerce.orders SET reservation_expires_at = statement_timestamp() - INTERVAL '1 minute' WHERE order_number = $1", [number]);
    assert.ok(await expireUnpaidOrders(pool) >= 1);
    const order = (await api(`/orders/${number}`, { as: customer })).body.order;
    assert.equal(order.status, "cancelled");
    assert.equal(order.cancelReason, "reservation_expired");
    const after = (await migrator.query("SELECT reserved FROM commerce.stock WHERE distributor_id = $1 AND product_id = '750-single'", [distributor.id])).rows[0].reserved;
    assert.equal(after, before - 5);
    const late = await api(`/orders/${number}/payments`, { method: "POST", as: customer, body: { method: "card" } });
    assert.equal(late.body.error.code, "order_not_payable");
  });

  await t.test("notifications are dispatched in sandbox mode", async () => {
    await dispatchNotifications(pool, createAdapters({}), 500);
    const { rows } = await migrator.query(
      "SELECT DISTINCT status FROM commerce.notifications WHERE channel <> 'in_app' AND (user_id = ANY($1::uuid[]) OR payload->>'orderNumber' = $2)",
      [users.map((entry) => entry.id), guestOrder.number],
    );
    assert.ok(rows.every((row) => ["sandbox", "skipped"].includes(row.status)), JSON.stringify(rows));
  });

  let unassigned;
  await t.test("failed assignment keeps the order paid, flags it and tells admins; accepting later sends the notices once", async () => {
    const contact = { name: "Late Buyer", email: "late@example.test", phone: "+234 803 444 5555" };
    const created = await api("/orders", { method: "POST", key: randomUUID(), body: { lines: [{ productId: "750-single", quantity: 1 }], delivery, contact } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    unassigned = { number: created.body.order.orderNumber, token: created.body.accessToken };
    // The distributor pauses new orders after checkout but before the payment is confirmed.
    await migrator.query("UPDATE commerce.distributors SET accepts_orders = false WHERE user_id = $1", [distributor.id]);
    try {
      const pay = await api(`/orders/${unassigned.number}/payments`, { method: "POST", token: unassigned.token, body: { method: "card" } });
      const reference = pay.body.payment.reference;
      for (let i = 0; i < 2; i += 1) { // the second run stands in for a duplicate webhook
        const done = await api(`/payments/${reference}/test-complete`, { method: "POST", token: unassigned.token, body: { outcome: "success" } });
        assert.equal(done.body.payment.status, "paid");
      }
      const order = (await api(`/admin/orders/${unassigned.number}`, { as: admin })).body.order;
      assert.equal(order.status, "paid");
      assert.equal(order.needsReview, true);
      assert.ok(order.audit.some((entry) => entry.action === "order.assignment_failed" && entry.detail.problem === "distributor_paused"));
      const notices = await outbox(unassigned.number);
      assert.equal(notices.filter((row) => row.event !== "order.assignment_failed").length, 0, "no assignment emails without an assignment");
      const ownAlerts = notices.filter((row) => row.user_id === admin.id);
      assert.deepEqual(ownAlerts.map((row) => row.channel).sort(), ["email", "in_app"]);
      assert.equal(ownAlerts[0].payload.problem, "distributor_paused");
    } finally {
      await migrator.query("UPDATE commerce.distributors SET accepts_orders = true WHERE user_id = $1", [distributor.id]);
    }

    // The distributor takes the order after all: that confirms the assignment, and the notices go out once.
    assert.equal((await api(`/distributor/orders/${unassigned.number}/accept`, { method: "POST", as: distributor })).status, 200);
    assert.equal((await api(`/distributor/orders/${unassigned.number}/accept`, { method: "POST", as: distributor })).status, 409);
    const emails = (await outbox(unassigned.number, ["order.assigned", "order.distributor_assigned"])).filter((row) => row.channel === "email");
    assert.deepEqual(emails.map((row) => row.event).sort(), ["order.assigned", "order.distributor_assigned"]);
    assert.equal(emails.find((row) => row.event === "order.distributor_assigned").address, "late@example.test");
  });

  await t.test("assignment email delivery: outages retry, refusals fail, success is recorded and admins can see it", async () => {
    const ours = (notification) => notification.payload?.orderNumber === unassigned.number && ["order.assigned", "order.distributor_assigned"].includes(notification.event);
    const failing = {
      ...createAdapters({}),
      async email(notification) {
        if (!ours(notification)) return "sandbox";
        if (notification.event === "order.assigned") throw new Error("email provider 503");
        throw Object.assign(new Error("email provider 422"), { permanent: true });
      },
    };
    await dispatchNotifications(pool, failing, 500);
    let emails = (await outbox(unassigned.number, ["order.assigned", "order.distributor_assigned"])).filter((row) => row.channel === "email");
    const retrying = emails.find((row) => row.event === "order.assigned");
    assert.deepEqual([retrying.status, retrying.attempts, retrying.last_error], ["pending", 1, "email provider 503"]);
    const refused = emails.find((row) => row.event === "order.distributor_assigned");
    assert.deepEqual([refused.status, refused.attempts, refused.last_error], ["failed", 1, "email provider 422"]);

    // Not due yet: nothing is sent early. Once due, the retry succeeds and the provider's id is kept.
    const sending = { ...createAdapters({}), email: async (notification) => (ours(notification) ? { status: "sent", providerId: "re_test_1" } : "sandbox") };
    await dispatchNotifications(pool, sending, 500);
    assert.equal((await outbox(unassigned.number, ["order.assigned"])).find((row) => row.channel === "email").status, "pending");
    await migrator.query("UPDATE commerce.notifications SET next_attempt_at = statement_timestamp() WHERE payload->>'orderNumber' = $1 AND status = 'pending'", [unassigned.number]);
    await dispatchNotifications(pool, sending, 500);
    emails = (await outbox(unassigned.number, ["order.assigned", "order.distributor_assigned"])).filter((row) => row.channel === "email");
    const sent = emails.find((row) => row.event === "order.assigned");
    assert.deepEqual([sent.status, sent.attempts, sent.last_error, sent.provider_message_id], ["sent", 2, null, "re_test_1"]);
    assert.ok(sent.sent_at);
    assert.equal(emails.find((row) => row.event === "order.distributor_assigned").status, "failed", "a refused email is not retried");

    const listed = (await api(`/admin/notifications?orderNumber=${unassigned.number}`, { as: admin })).body;
    assert.ok(listed.items.every((item) => item.channel !== "in_app" && item.orderNumber === unassigned.number));
    assert.ok(listed.items.some((item) => item.event === "order.assigned" && item.status === "sent" && item.providerMessageId === "re_test_1" && item.recipientRole === "distributor"));
    assert.ok(listed.items.some((item) => item.event === "order.distributor_assigned" && item.status === "failed" && item.lastError === "email provider 422" && item.recipientRole === "guest"));
    assert.ok(listed.items.every((item) => !("payload" in item)));
    const failedOnly = (await api(`/admin/notifications?status=failed&channel=email&orderNumber=${unassigned.number}`, { as: admin })).body;
    assert.deepEqual(failedOnly.items.map((item) => item.event), ["order.distributor_assigned"]);
    assert.equal((await api("/admin/notifications?orderNumber=nope", { as: admin })).status, 400);
    assert.equal((await api("/admin/notifications?status=lost", { as: admin })).status, 400);
    for (const who of [customer, distributor, driver]) assert.equal((await api("/admin/notifications", { as: who })).status, 403);
  });

  await t.test("admin driver picker: reasons, offline drivers can be assigned by an admin only", async () => {
    const picker = async () => (await api(`/admin/orders/${unassigned.number}/drivers`, { as: admin })).body;
    let options = await picker();
    assert.equal(options.order.canAssign, true);
    let entry = options.drivers.find((d) => d.id === driver.id);
    // The driver is still on the earlier queued order (limit 1): busy, and not assignable even by an admin.
    assert.deepEqual([entry.eligible, entry.assignable, entry.problem.code], [false, false, "busy"]);
    assert.equal((await api(`/admin/orders/${unassigned.number}/assign`, { method: "POST", as: admin, body: { driverId: driver.id } })).body.error.code, "driver_unavailable");

    await migrator.query("UPDATE commerce.drivers SET max_active_orders = 2 WHERE user_id = $1", [driver.id]);
    await api("/driver/availability", { method: "POST", as: driver, body: { online: false } });
    options = await picker();
    entry = options.drivers.find((d) => d.id === driver.id);
    assert.deepEqual([entry.eligible, entry.assignable, entry.problem.code, entry.phone], [false, true, "offline", "+234 803 000 0000"]);
    assert.ok(entry.score > 0 && entry.distanceKm !== null);
    for (const who of [customer, distributor, driver]) assert.equal((await api(`/admin/orders/${unassigned.number}/drivers`, { as: who })).status, 403);

    const assigned = await api(`/admin/orders/${unassigned.number}/assign`, { method: "POST", as: admin, body: { driverId: driver.id } });
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
    const order = (await api(`/admin/orders/${unassigned.number}`, { as: admin })).body.order;
    assert.equal(order.status, "driver_assigned");
    assert.ok(order.audit.some((row) => row.action === "delivery.assign" && row.detail.offline === true));
    assert.equal((await picker()).order.canAssign, false);
    assert.equal((await api(`/admin/orders/RT-ORD-20990101-NOPE00/drivers`, { as: admin })).status, 404);
  });

  /** A paid order (test gateway) that waits for a driver because the test driver is on their limit. */
  async function paidWaitingOrder(as) {
    const contact = { name: "Waiting Buyer", email: "waiting@example.test", phone: "+234 803 666 7777" };
    const created = await api("/orders", { method: "POST", as, key: randomUUID(), body: { lines: [{ productId: "750-single", quantity: 1 }], delivery, contact } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const order = { number: created.body.order.orderNumber, token: created.body.accessToken };
    const pay = await api(`/orders/${order.number}/payments`, { method: "POST", token: order.token, body: { method: "card" } });
    await api(`/payments/${pay.body.payment.reference}/test-complete`, { method: "POST", token: order.token, body: { outcome: "success" } });
    assert.equal((await api(`/admin/orders/${order.number}`, { as: admin })).body.order.status, "awaiting_driver");
    return order;
  }

  await t.test("admin override (D-154): any rule but the delivery limit can be waived, with a note, and it is audited", async () => {
    const farDriver = await user("driver", { vehicleType: "motorcycle" });
    assert.equal((await api("/driver/profile", { method: "PUT", as: farDriver, body: { capacityUnits: 6, serviceStates: ["Lagos"], vehicleRegistration: "FAR-123-XY" } })).status, 200);
    await api("/driver/availability", { method: "POST", as: farDriver, body: { online: false, lat: 6.5, lng: 3.35 } });
    const order = await paidWaitingOrder();
    const options = (await api(`/admin/orders/${order.number}/drivers`, { as: admin })).body;
    const far = options.drivers.find((d) => d.id === farDriver.id);
    assert.deepEqual([far.eligible, far.assignable, far.overridable], [false, false, true]);
    assert.equal(options.drivers.find((d) => d.id === driver.id).overridable, false, "a busy driver is never overridable");

    const assign = (body) => api(`/admin/orders/${order.number}/assign`, { method: "POST", as: admin, body });
    assert.equal((await assign({ driverId: farDriver.id, override: true })).status, 400, "an override needs a note");
    assert.equal((await assign({ driverId: driver.id, override: true, note: "trying the busy one" })).body.error.code, "driver_busy");
    const done = await assign({ driverId: farDriver.id, override: true, note: "Called him; he will drive from Lagos" });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const view = (await api(`/admin/orders/${order.number}`, { as: admin })).body.order;
    assert.equal(view.status, "driver_assigned");
    assert.equal(view.driver.name, farDriver.name);
    const entry = view.audit.find((row) => row.action === "delivery.assign");
    assert.deepEqual([entry.detail.override, entry.detail.note], [true, "Called him; he will drive from Lagos"]);
    assert.ok(["service_area", "too_far", "capacity", "vehicle", "offline"].includes(entry.detail.waived));
  });

  await t.test("outside driver (D-154): arranged by an admin, shown to the customer, delivered only with the customer's code", async () => {
    const order = await paidWaitingOrder();
    const outside = (path, body, as = admin) => api(`/admin/orders/${order.number}/outside-driver${path}`, { method: "POST", as, body });
    assert.equal((await outside("", { name: "Musa Bello", phone: "+234 803 222 3333", note: "x" })).status, 400, "the note is required");
    for (const who of [customer, distributor, driver]) assert.equal((await outside("", { name: "Musa Bello", phone: "+234 803 222 3333", note: "arranged by phone" }, who)).status, 403);
    assert.equal((await outside("", { name: "Musa Bello", phone: "+234 803 222 3333", note: "arranged by phone" })).status, 200);
    assert.equal((await outside("", { name: "Someone Else", phone: "+234 803 222 4444", note: "second try" })).body.error.code, "not_awaiting_driver");

    let mine = (await api(`/orders/${order.number}`, { token: order.token })).body.order;
    assert.equal(mine.status, "driver_assigned");
    assert.deepEqual([mine.driver.name, mine.driver.phone, mine.driver.outside], ["Musa Bello", "+234 803 222 3333", true]);
    assert.match(mine.deliveryCode, /^[0-9]{6}$/);

    // Released before pickup: back to waiting, then arranged again.
    assert.equal((await outside("/release", { note: "he cancelled" })).status, 200);
    assert.equal((await api(`/admin/orders/${order.number}`, { as: admin })).body.order.status, "awaiting_driver");
    assert.equal((await outside("", { name: "Musa Bello", phone: "+234 803 222 3333", note: "available again" })).status, 200);

    assert.equal((await outside("/deliver", { otp: "000000" })).body.error.code, "invalid_transition");
    assert.equal((await outside("/progress", { to: "picking_up" })).status, 200);
    assert.equal((await outside("/release", { note: "too late" })).body.error.code, "invalid_transition", "no release after pickup");
    assert.equal((await outside("/progress", { to: "out_for_delivery" })).status, 200);
    const code = (await api(`/orders/${order.number}`, { token: order.token })).body.order.deliveryCode;
    const wrong = code === "000000" ? "111111" : "000000";
    assert.equal((await outside("/deliver", { otp: wrong })).body.error.code, "otp_incorrect");
    assert.equal((await outside("/deliver", { otp: code })).status, 200);
    const view = (await api(`/admin/orders/${order.number}`, { as: admin })).body.order;
    assert.equal(view.status, "delivered");
    assert.deepEqual(["delivery.assign_outside", "delivery.release_outside", "delivery.outside_progress", "delivery.outside_delivered"].map((a) => view.audit.some((row) => row.action === a)), [true, true, true, true]);
    mine = (await api(`/orders/${order.number}`, { token: order.token })).body.order;
    assert.deepEqual([mine.status, mine.driver.name, mine.driver.phone, mine.deliveryCode], ["delivered", "Musa Bello", null, null]);
  });

  await t.test("purchase history (D-154): any signed-in account sees its own orders, nobody else's", async () => {
    const order = await paidWaitingOrder(admin);
    const history = await api("/orders?pageSize=100", { as: admin });
    assert.equal(history.status, 200, JSON.stringify(history.body));
    assert.ok(history.body.items.some((row) => row.orderNumber === order.number));
    for (const who of [driver, distributor]) {
      const other = await api("/orders?pageSize=100", { as: who });
      assert.equal(other.status, 200);
      assert.ok(!other.body.items.some((row) => row.orderNumber === order.number));
    }
    assert.equal((await api(`/orders/${order.number}`, { as: admin })).status, 200, "the buyer opens it signed in, without the link token");
    assert.equal((await api(`/orders/${order.number}`, { as: driver })).status, 404);
    assert.equal((await api("/orders")).status, 401);
  });

  await t.test("purchases (D-159): pending drivers and distributors buy as themselves; suspended accounts buy as guests", async () => {
    const buy = (as) => api("/orders", { method: "POST", as, key: randomUUID(),
      body: { lines: [{ productId: "750-single", quantity: 1 }], delivery, contact: { name: "Pending Buyer", email: "pending.buyer@example.test", phone: "+234 803 444 5555" } } });
    const linkedTo = async (number) => (await migrator.query("SELECT customer_id FROM commerce.orders WHERE order_number = $1", [number])).rows[0].customer_id;

    for (const pending of [await user("driver", { status: "pending", vehicleType: "van" }), await user("distributor", { status: "pending" })]) {
      const created = await buy(pending);
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const number = created.body.order.orderNumber;
      assert.equal(await linkedTo(number), pending.id, "the order belongs to the pending account");
      const history = await api("/orders?pageSize=100", { as: pending });
      assert.equal(history.status, 200, JSON.stringify(history.body));
      assert.deepEqual(history.body.items.map((row) => row.orderNumber), [number]);
      assert.equal((await api(`/orders/${number}`, { as: pending })).status, 200, "opens it signed in, without the link token");
    }
    const waiting = await user("driver", { status: "pending", vehicleType: "van" });
    assert.equal((await api("/driver/dashboard", { as: waiting })).status, 403, "approval still gates driver work");

    const suspended = await user("customer", { status: "suspended" });
    const created = await buy(suspended);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(await linkedTo(created.body.order.orderNumber), null, "a suspended account buys as a guest");
    assert.equal((await api("/orders", { as: suspended })).status, 403, "no purchase list for a suspended account");
  });

  await t.test("suspension ends sessions and blocks access", async () => {
    const result = await api(`/admin/users/${driver.id}/status`, { method: "POST", as: admin, body: { status: "suspended", reason: "test suspension" } });
    assert.equal(result.body.user.previousStatus, "approved");
    assert.equal((await api("/driver/dashboard", { as: driver })).status, 401);
    assert.equal((await api(`/admin/users/${admin.id}/status`, { method: "POST", as: admin, body: { status: "suspended", reason: "self" } })).status, 403);
  });
});
