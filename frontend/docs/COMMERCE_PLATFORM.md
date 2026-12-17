# Commerce platform: API, data model and workflow (D-143)

Backend for customers, distributors, drivers and admins: orders, stock, payments, receipts, logistics,
notifications and finance. Express in `backend/src`, PostgreSQL schema `commerce` (migration `007_commerce.sql`).

**Status:** backend implemented and tested against real PostgreSQL. With `COMMERCE_API=enabled` the storefront's
customer journey uses it (D-144: checkout, order tracking, payment, receipts). Role dashboards are not connected yet.

## Running it

The commerce API is mounted only when `COMMERCE_TOKEN_SECRET` (32+ characters) is set. Locally it lives in
`.env.docker` and Compose passes it to the API (`compose.db.yml`). Then:

```bash
npm --prefix backend start                        # db → bootstrap → migrate (007) → api
cd backend && npm test                            # unit tests
npm run test:compose                              # real PostgreSQL, includes test/integration/commerce.test.mjs
```

| Variable | Purpose |
| --- | --- |
| `COMMERCE_TOKEN_SECRET` | Signs guest order tokens and receipt share links. Rotating it invalidates existing links. |
| `PUBLIC_SITE_URL` | Base for receipt links and the Paystack callback. Defaults to the first `AUTH_ORIGIN`. |
| `PAYSTACK_SECRET_KEY` | `sk_test_…` = Paystack sandbox, `sk_live_…` = real money (**owner approval required**). |
| `PAYMENT_TEST_MODE=enabled` | Labelled sandbox gateway when no Paystack key is set. Refused when `DEPLOY_MODE=production`. |
| `NOTIFY_LIVE=enabled`, `RESEND_API_KEY`, `NOTIFY_EMAIL_FROM` | Real email. Without all three, notifications are recorded as `sandbox` and not sent. |
| `WORKER_ENABLED=false` | Turns off the in-process background worker. |
| `BRAND_NAME` | Name printed on receipts. |

## Data model (`commerce` schema)

| Table | Holds | Key rules |
| --- | --- | --- |
| `settings` | delivery fees, commission, matching weights, bank-transfer details, reservation time | JSON validated by the API. Defaults charge **nothing** until the owner configures them. |
| `products` | platform catalogue and prices (kobo) | Seeded from `content/commerce.ts`; the 1.5 L single price is still the owner's placeholder. |
| `distributors` | business, pickup location, coverage states, settlement account | Approval stays on `auth.users.status`. |
| `stock` | per-distributor `on_hand`, `reserved`, low-stock threshold, minimum order quantity, availability | `0 ≤ reserved ≤ on_hand`. |
| `stock_movements` | reserve / deduct / release / adjust history | Unique per order, product and kind, so retries never double-count. |
| `addresses` | customer saved addresses | Soft delete; one default per customer. |
| `orders`, `order_items` | order, contact, delivery address, totals, commission, load units | `total = subtotal + delivery fee`; `line = quantity × unit price`; unique `idempotency_key`. |
| `payments` | each payment attempt | Unique reference; **at most one `paid` payment per order** (partial unique index); `paid` ⇔ `verified_at`. |
| `receipts` | receipt number per paid order | Only created inside payment verification. |
| `drivers` | vehicle, capacity, service states, location, online flag, owner (platform or distributor) | Assigned / On delivery is **derived** from active orders, never stored. |
| `deliveries` | driver assignment, OTP, match attempts, proof (time, photo URL, location) | Progress lives on `orders.status` only, so the two cannot contradict. |
| `order_events`, `audit_log` | timeline and audit trail | Append-only for the API role (no UPDATE/DELETE grant). |
| `notifications`, `notification_preferences` | outbox (in-app, email, SMS, WhatsApp, push) | Unique `dedupe_key`; the worker delivers with retries. |
| `settlements` | what each distributor is owed per period | Generated from delivered, really-paid orders; marked paid manually with a bank reference. |

Account status gains `suspended` and `rejected`. The API role still cannot update `auth.users`: status changes
go through `auth.set_account_status()`, a `SECURITY DEFINER` function that requires an approved admin, refuses
admin targets, ends the target's sessions when not approved, and writes the audit log.

## Order lifecycle

```
received ──pay──▶ paid ──accept──▶ processing ──▶ awaiting_driver ──match──▶ driver_assigned ──▶ picking_up ──▶ out_for_delivery ──OTP──▶ delivered
    │                │                 │                │   ▲                        │
    └──cancel/expire─┴─────cancel──────┴─────cancel─────┘   └───── driver declines ──┘
```

`transitionOrder()` is the only writer of `orders.status`; edges are listed in `backend/src/commerce/status.mjs`.
Each change records an order event. Cancelling an unpaid order releases its reservation. Cancelling a paid order
before pickup returns the stock and flags the order `needs_review` for a **manual refund**: the platform never
moves money on its own.

## Workflow

1. **Quote** (`POST /checkout/quote`): prices from the catalogue, delivery fee from settings, recommended
   distributor = approved, accepting orders, covers the delivery state, can supply every line now (same-state
   pickup first, then most free stock).
2. **Order** (`POST /orders`, `Idempotency-Key` header): re-prices on the server, reserves stock with a
   conditional `UPDATE` (the oversell guard), holds it for `reservation.minutes` (default 60). A replay with the
   same key returns the same order and token.
3. **Pay** (`POST /orders/:number/payments`): `card` → Paystack (or the labelled sandbox); `bank_transfer` →
   bank details + reference to use as narration. Starting a payment extends the hold by 30 minutes.
4. **Verify**: browser return (`POST /payments/:ref/verify`), Paystack webhook, sandbox page, or an admin checking
   a bank transfer. `applyVerification()` marks paid only if the provider says success **and** amount = order
   total **and** currency = NGN **and** the order is still unpaid. Otherwise the payment is `failed` or `invalid`,
   and a payment that may have taken money is flagged for review. Then, in the same transaction: stock deducted,
   receipt issued, notifications queued, the distributor assignment confirmed (D-149: still approved and
   accepting orders → assignment emails to distributor and customer; otherwise the order stays `paid`, is flagged
   for review and admins are emailed), and if the distributor auto-accepts, `processing → awaiting_driver`
   with a delivery record and a 6-digit OTP.
5. **Match**: right after payment, then by the worker on a back-off schedule, and whenever a driver comes online.
6. **Deliver**: the driver starts the pickup and departs, then completes with the customer's OTP (5 wrong codes
   lock the delivery until an admin resets it) and an optional photo URL and location (only with consent).
7. **Settle**: an admin generates settlements for a period and marks each one paid after paying it manually.

### State names (D-150)

Every state the API accepts (delivery, pickup, coverage, addresses, driver service states) goes through `state()`,
which stores Nigerian states by their canonical name from `backend/src/nigerian-states.mjs` ("Lagos State" →
"Lagos", "Abuja" → "FCT"). The storefront's picker sends those names. When no distributor covers the state, or no
approved driver for that distributor serves it (D-152: platform or own driver, online or offline, state listed or none
listed), the order is refused with `no_distributor_available` and checkout points the customer to support.

### Driver matching (`backend/src/logistics/scoring.mjs`)

Candidates: approved drivers who are platform-managed or belong to the order's distributor.
**Eligible only if** the driver is online, below `max_active_orders`, has `capacity_units ≥ load`, a vehicle big
enough for the load (motorcycle ≤ 6 units, tricycle ≤ 40, van ≤ 200, else truck), serves the delivery state (or
lists none) and is within `maxDistanceKm` of the pickup when both locations are known.
**Score** = weighted mean of distance to pickup (1 − d/max), workload (1 − active/max), capacity fit (load/capacity),
vehicle fit (1 for the right size, −0.2 per size larger) and service area (1 explicit, 0.5 "anywhere").
The default weights are 0.45 / 0.2 / 0.15 / 0.1 / 0.1, editable in `PUT /admin/settings/matching`. ETA = distance to
pickup + pickup to drop-off at a per-vehicle speed. Ties go to the nearer driver.
Assignment re-checks eligibility under the driver's row lock, so a driver can never exceed their limit.
**Admin picker (D-151):** `GET /admin/orders/:number/drivers` returns every candidate with the same rules and a reason
(`offline`, `busy`, `capacity`, `vehicle`, `service_area`, `too_far`). An admin may assign an offline driver after
contacting them (all other rules still apply; audited `offline: true`); matching and distributors use online drivers only.
**Override and outside drivers (D-154):** an admin may assign anyway with a note (every rule but the delivery limit waived, audited), or record an outside driver arranged by phone (`deliveries.outside_driver_name/phone`, migration 009) and record pickup/departure for them; delivery still needs the customer's code.
**No driver:** the order stays `awaiting_driver`, the attempt is counted, the next retry follows `retrySeconds`
(60 s, 2, 5, 10, 15 min, then every 15 min), the distributor and admins are notified once, and an admin (any
eligible driver) or the distributor (own drivers) can assign manually.

### Background worker (`backend/src/worker.mjs`)

Every 15 s in each API process: expire unpaid orders, retry matching, deliver notifications (exponential back-off,
`failed` after 6 attempts, or at once when the email provider refuses the message; `sent_at` and the Resend id are
recorded, D-149). Email wording: `backend/src/commerce/email-templates.mjs`. Safe across processes (row locks, `SKIP LOCKED`).

## API (all under `/api/v1`)

All responses are JSON; errors are `{ "error": { "code", "message", "detail"? } }`. State-changing requests need
an allowed `Origin` (same CSRF rule as authentication). Lists take `?page=&pageSize=` (max 100) and return
`{ items, page, pageSize, total }`. Amounts are integers in kobo.

**Storefront (guests allowed; guests use the `X-Order-Token` returned at order creation)**

| Method and path | Purpose |
| --- | --- |
| `GET /catalog/products` | Products on sale |
| `GET /catalog/distributors?state=` | Distributors covering a state |
| `POST /checkout/quote` | `{ lines:[{productId,quantity}], deliveryState, distributorId? }` → totals + recommendation |
| `POST /orders` | `{ lines, delivery:{address,city,state,lat?,lng?,notes?}, contact?, distributorId? }` + `Idempotency-Key` → `{ order, accessToken }` |
| `GET /orders` | Signed-in customer's history |
| `GET /orders/:number` | Order with timeline, payment, receipt number, driver, delivery code (once a driver is on the way) |
| `POST /orders/:number/cancel` | Unpaid orders only |
| `POST /orders/:number/payments` | `{ method: "card" | "bank_transfer" }` → authorization URL, sandbox flag or bank details |
| `POST /payments/:reference/verify` | Re-check with Paystack |
| `POST /payments/:reference/transfer` | `{ narration }`: customer says the transfer was sent (still unpaid) |
| `POST /payments/:reference/test-complete` | Sandbox only: `{ outcome: "success" | "failed" }` |
| `GET /receipts/:number?t=` | Receipt data + `shareUrl`, `whatsappShareUrl`, `shareMessage` (token link, or owner/distributor/admin session) |
| `POST /payments/paystack/webhook` | Paystack only (HMAC-SHA512 signature, then re-verified via API) |

**Account (`/me`, any approved account):** `GET|POST /addresses`, `PATCH|DELETE /addresses/:id`,
`GET /notifications`, `POST /notifications/read` (`{ids:[…]|"all"}`), `GET|PUT /notification-preferences`.

**Distributor (`/distributor`):** `GET|PUT /profile` (also while pending), and after approval: `GET /dashboard`,
`GET /stock`, `PUT /stock/:productId` (`onHand` or `adjustBy`, threshold, min qty, available), `GET /orders`
(`?status=&q=`), `GET /orders/:number`, `POST /orders/:number/accept|reject|assign|request-driver`,
`GET /drivers`, `GET /settlements`.

**Driver (`/driver`):** `GET|PUT /profile` (also while pending), and after approval: `POST /availability`
(`{online, lat?, lng?}`), `POST /location`, `GET /dashboard`, `GET /orders?scope=active|history`,
`GET /orders/:number`, `POST /orders/:number/decline|start-pickup|depart|deliver` (`{otp, photoUrl?, locationConsent?, lat?, lng?}`).

**Admin (`/admin`):** `GET /notifications` (`?status=&channel=&orderNumber=`, external messages only, D-149), `GET /users` (`?role=&status=&q=`), `POST /users/:id/status`, `PUT /drivers/:id/owner`,
`GET /lookup?q=` (order number, receipt number, payment reference, customer id, email or phone → full record with
audit history), `GET /orders` (`?status=&distributorId=&customerId=&driverId=&paymentStatus=&needsReview=`),
`GET /dashboard` (`?days=7–90`, default 30: verified sales and orders vs the previous period, daily series, orders by channel guest/customer/distributor, customers, pending approvals, available stock, low stock, top products, recent orders, items needing attention; D-148),
`GET /orders/:number`, `POST /orders/:number/assign|rematch|cancel|resolve|reset-delivery-code`,
`GET /payments`, `POST /payments/:reference/verify-transfer` (`{amountKobo, bankReference}`) and
`/reject-transfer`, `GET /finance/summary?from=&to=` (with reconciliation checks), `GET /finance/report.csv`,
`GET /settlements`, `POST /settlements/generate`, `POST /settlements/:id/paid`, `GET /logistics`,
`GET /settings`, `PUT /settings/:key`, `GET /products`, `PUT /products/:id`, `GET /audit`.

## Security notes

- Prices, totals, fees, stock, status changes, assignment and authorisation are decided on the server only.
- Distributor and driver routes scope every query by the session's user id (tenant isolation, tested).
- Guest order tokens and receipt links are HMAC-derived capabilities, compared in constant time; only their
  hashes are stored. Unknown and unauthorised lookups both return 404.
- Driver ID numbers stay write-only for the API (D-138). Settlement account numbers are masked in responses.
- CSV exports neutralise spreadsheet formulas. Rate limits cover order creation, payment start and OTP attempts.

## Not done yet

| Item | Status |
| --- | --- |
| Customer pages: checkout → order → pay → track → receipt (D-144) | ✅ with `COMMERCE_API=enabled`; 108 browser checks against the local API |
| Receipt view, PDF, PNG, print, WhatsApp share (D-144) | ✅ `/receipts/<number>`; guest access via the order token (API change in D-144) |
| Distributor dashboard: orders, stock, business profile (D-145) | ✅ with `COMMERCE_API=enabled`; 84 browser checks against the local API |
| Driver dashboard: availability, deliveries, pickup → OTP delivery (D-146) | ✅ with `COMMERCE_API=enabled`; journeys include a full delivery with wrong-code refusal |
| Admin console: dashboard (D-148, D-128 design on live data), lookup, orders, transfer checks, logistics, users, finance/CSV/settlements, settings (D-147) | ✅ with `COMMERCE_API=enabled` and an operator-created admin; journeys include wrong-amount and exact-amount transfers |
| Password recovery, phone/email verification | ❌ needs an email/SMS provider |
| Real email | 🔑 Resend key + `NOTIFY_LIVE=enabled` |
| SMS, WhatsApp Business, push | 🔑 no provider integrated; messages are recorded as `sandbox` |
| Paystack | 🔑 `sk_test_…` key for sandbox testing; live key needs owner approval |
| Maps and navigation | 🟡 distances use coordinates; no map provider or geocoding yet |
| Real-time tracking | 🟡 polling the order endpoint; no WebSocket/SSE yet |
| Proof photo upload | 🟡 accepts an HTTPS URL; no storage bucket yet |
| Driver pay rules | ❌ the dashboard shows delivery fees collected, labelled as not a pay rule |
| Real delivery fees, commission and bank details | 🔑 owner must set them; the defaults charge nothing |

## Storefront pages (D-144)

Enabled with `COMMERCE_API=enabled` (plus `API_URL`) in the frontend. Unset, the earlier cookie checkout runs unchanged.

| Page | What it does |
| --- | --- |
| `/checkout` | Same form. Submitting creates the order (`POST /orders` with a per-attempt `Idempotency-Key`); the API re-prices it, reserves stock and chooses the distributor. |
| `/orders/<number>` | Status tracker, full total with delivery fee, pay by card (Paystack or the labelled sandbox) or bank transfer, cancel while unpaid, delivery code once a driver is on the way. Refreshes every 15 s while open. |
| `/orders` | A signed-in customer's history plus guest orders from this browser. |
| `/receipts/<number>` | Receipt with PDF and PNG downloads, print and WhatsApp share (message + secure link). |
| `/checkout/complete?order=` | Paystack return: sends the customer to the order page; it never decides the outcome. |

How the frontend calls the API: `frontend/lib/server/commerce-api.ts`. Server Components read and Server Actions write;
the browser never calls Express and there is no general proxy. Writes forward the browser's `Origin` (already
checked by Next.js for Server Actions); only the session cookie is forwarded. A guest's order token is kept in the
httpOnly cookie `rt_order_access` (last 10 orders, 30 days) and never appears in a URL.

Local data for trying it: `node backend/scripts/seed-local-commerce.mjs` gives the demo distributor a profile and stock
and puts the demo driver online (local API only). Browser journeys:
`COMMERCE_API=enabled npm run verify:visual -- --kind functional --section commerce-guest-sandbox-paid` (see
`frontend/scripts/commerce-check.config.mjs`).
