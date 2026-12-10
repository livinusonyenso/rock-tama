-- Commerce platform (D-143): catalogue, distributor stock, orders, payments, receipts, drivers, deliveries,
-- notifications, settlements, settings and audit. Forward-only, additive: no existing table or row changes
-- except the widened auth.users.status and auth.rate_limits.scope checks.
--
-- Single source of truth for order progress is commerce.orders.status. Deliveries hold assignment and proof
-- only, and a driver's Assigned / On delivery state is derived from their active orders, so the two can never
-- contradict each other.

-- 1. Account status gains suspended and rejected. Only an approved admin can change it (set_account_status).
ALTER TABLE auth.users DROP CONSTRAINT users_status_check;
ALTER TABLE auth.users ADD CONSTRAINT users_status_check
  CHECK (status IN ('pending', 'approved', 'suspended', 'rejected'));

ALTER TABLE auth.rate_limits DROP CONSTRAINT rate_limits_scope_check;
ALTER TABLE auth.rate_limits ADD CONSTRAINT rate_limits_scope_check
  CHECK (scope IN ('register_ip', 'login_ip', 'login_email', 'login_email_ip', 'order_ip', 'payment_ip', 'otp_order'));

CREATE SCHEMA commerce;
GRANT USAGE ON SCHEMA commerce TO rocktama_api;

-- 2. Settings: delivery fees, commission, matching weights, bank-transfer details. Values are JSON objects
--    validated by the API. Defaults charge nothing until the owner configures real figures.
CREATE TABLE commerce.settings (
  key TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z_]{1,40}$'),
  value JSONB NOT NULL CHECK (jsonb_typeof(value) = 'object'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  updated_by UUID REFERENCES auth.users (id)
);
INSERT INTO commerce.settings (key, value) VALUES
  ('delivery_fee', '{"baseKobo": 0, "perLoadUnitKobo": 0, "byState": {}, "configured": false}'),
  ('commission', '{"percentBasisPoints": 0, "configured": false}'),
  ('matching', '{"weights": {"distance": 0.45, "workload": 0.2, "capacity": 0.15, "vehicle": 0.1, "serviceArea": 0.1}, "maxDistanceKm": 40, "retrySeconds": [60, 120, 300, 600, 900], "notifyAfterAttempts": 1}'),
  ('bank_transfer', '{"bankName": null, "accountName": null, "accountNumber": null, "configured": false}'),
  ('reservation', '{"minutes": 60}');

-- 3. Catalogue (platform-wide brand products and prices). Seeded from frontend/content/commerce.ts.
CREATE TABLE commerce.products (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  detail TEXT NOT NULL CHECK (char_length(btrim(detail)) BETWEEN 1 AND 120),
  category TEXT NOT NULL CHECK (category IN ('bottle', 'pack', 'carton')),
  size_ml INTEGER NOT NULL CHECK (size_ml > 0),
  bottles_per_unit INTEGER NOT NULL CHECK (bottles_per_unit > 0),
  load_units INTEGER NOT NULL DEFAULT 1 CHECK (load_units > 0),
  price_kobo BIGINT CHECK (price_kobo > 0),
  image_path TEXT CHECK (image_path ~ '^/[A-Za-z0-9/_.-]{1,200}$'),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);
INSERT INTO commerce.products (id, name, detail, category, size_ml, bottles_per_unit, load_units, price_kobo) VALUES
  ('750-single', 'Single bottle', '750 ml', 'bottle', 750, 1, 1, 65000),
  ('750-pack12', 'Pack of 12', '12 × 750 ml', 'pack', 750, 12, 6, 750000),
  ('1500-single', 'Single bottle', '1.5 L', 'bottle', 1500, 1, 1, 120000),
  ('1500-carton', 'Carton', '12 × 1.5 L · draft configuration', 'carton', 1500, 12, 10, 1450000);

-- 4. Distributor business details (approval stays on auth.users.status).
CREATE TABLE commerce.distributors (
  user_id UUID PRIMARY KEY REFERENCES auth.users (id) ON DELETE RESTRICT,
  business_name TEXT NOT NULL CHECK (char_length(btrim(business_name)) BETWEEN 2 AND 150),
  pickup_address TEXT NOT NULL CHECK (char_length(btrim(pickup_address)) BETWEEN 5 AND 200),
  pickup_state TEXT NOT NULL CHECK (char_length(btrim(pickup_state)) BETWEEN 2 AND 40),
  pickup_lat NUMERIC(9, 6) CHECK (pickup_lat BETWEEN -90 AND 90),
  pickup_lng NUMERIC(9, 6) CHECK (pickup_lng BETWEEN -180 AND 180),
  coverage_states TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(coverage_states) <= 37),
  settlement_bank TEXT CHECK (char_length(settlement_bank) BETWEEN 2 AND 80),
  settlement_account_name TEXT CHECK (char_length(settlement_account_name) BETWEEN 2 AND 120),
  settlement_account_number TEXT CHECK (settlement_account_number ~ '^[0-9]{10}$'),
  accepts_orders BOOLEAN NOT NULL DEFAULT true,
  auto_accept BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);
CREATE INDEX distributors_coverage_idx ON commerce.distributors USING GIN (coverage_states);

-- 5. Stock per distributor. reserved = held by unpaid orders; on_hand includes reserved units.
CREATE TABLE commerce.stock (
  distributor_id UUID NOT NULL REFERENCES commerce.distributors (user_id) ON DELETE RESTRICT,
  product_id TEXT NOT NULL REFERENCES commerce.products (id) ON DELETE RESTRICT,
  on_hand INTEGER NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  low_stock_threshold INTEGER NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
  min_order_qty INTEGER NOT NULL DEFAULT 1 CHECK (min_order_qty >= 1),
  available BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (distributor_id, product_id),
  CHECK (reserved <= on_hand)
);

-- 6. Customer saved addresses (soft delete keeps historic references readable).
CREATE TABLE commerce.addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 40),
  line1 TEXT NOT NULL CHECK (char_length(btrim(line1)) BETWEEN 5 AND 200),
  city TEXT NOT NULL CHECK (char_length(btrim(city)) BETWEEN 2 AND 60),
  state TEXT NOT NULL CHECK (char_length(btrim(state)) BETWEEN 2 AND 40),
  phone TEXT CHECK (phone ~ '^\+?[0-9 ()-]{7,20}$'),
  lat NUMERIC(9, 6) CHECK (lat BETWEEN -90 AND 90),
  lng NUMERIC(9, 6) CHECK (lng BETWEEN -180 AND 180),
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX addresses_user_idx ON commerce.addresses (user_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX addresses_one_default ON commerce.addresses (user_id) WHERE is_default AND deleted_at IS NULL;

-- 7. Orders. Guests may order: customer_id is then null and access is by the order access token.
CREATE TABLE commerce.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE CHECK (order_number ~ '^RT-ORD-[0-9]{8}-[A-Z0-9]{6}$'),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{16,80}$'),
  access_token_hash BYTEA NOT NULL UNIQUE CHECK (octet_length(access_token_hash) = 32),
  customer_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  contact_name TEXT NOT NULL CHECK (char_length(btrim(contact_name)) BETWEEN 1 AND 100),
  contact_email TEXT NOT NULL CHECK (length(contact_email) BETWEEN 3 AND 254 AND contact_email = lower(contact_email)),
  contact_phone TEXT NOT NULL CHECK (contact_phone ~ '^\+?[0-9 ()-]{7,20}$'),
  distributor_id UUID NOT NULL REFERENCES commerce.distributors (user_id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN (
    'received', 'paid', 'processing', 'awaiting_driver', 'driver_assigned', 'picking_up',
    'out_for_delivery', 'delivered', 'cancelled')),
  delivery_address TEXT NOT NULL CHECK (char_length(btrim(delivery_address)) BETWEEN 5 AND 200),
  delivery_city TEXT NOT NULL CHECK (char_length(btrim(delivery_city)) BETWEEN 2 AND 60),
  delivery_state TEXT NOT NULL CHECK (char_length(btrim(delivery_state)) BETWEEN 2 AND 40),
  delivery_lat NUMERIC(9, 6) CHECK (delivery_lat BETWEEN -90 AND 90),
  delivery_lng NUMERIC(9, 6) CHECK (delivery_lng BETWEEN -180 AND 180),
  delivery_notes TEXT CHECK (char_length(delivery_notes) <= 500),
  subtotal_kobo BIGINT NOT NULL CHECK (subtotal_kobo > 0),
  delivery_fee_kobo BIGINT NOT NULL CHECK (delivery_fee_kobo >= 0),
  total_kobo BIGINT NOT NULL,
  commission_kobo BIGINT NOT NULL DEFAULT 0 CHECK (commission_kobo >= 0 AND commission_kobo <= subtotal_kobo),
  load_units INTEGER NOT NULL CHECK (load_units > 0),
  reservation_expires_at TIMESTAMPTZ NOT NULL,
  cancel_reason TEXT CHECK (char_length(cancel_reason) <= 300),
  needs_review BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  CHECK (total_kobo = subtotal_kobo + delivery_fee_kobo)
);
CREATE INDEX orders_customer_idx ON commerce.orders (customer_id, created_at DESC);
CREATE INDEX orders_distributor_idx ON commerce.orders (distributor_id, status, created_at DESC);
CREATE INDEX orders_status_idx ON commerce.orders (status, created_at DESC);
CREATE INDEX orders_unpaid_expiry_idx ON commerce.orders (reservation_expires_at) WHERE status = 'received';

CREATE TABLE commerce.order_items (
  order_id UUID NOT NULL REFERENCES commerce.orders (id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES commerce.products (id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  product_detail TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10000),
  unit_price_kobo BIGINT NOT NULL CHECK (unit_price_kobo > 0),
  line_kobo BIGINT NOT NULL,
  PRIMARY KEY (order_id, product_id),
  CHECK (line_kobo = quantity * unit_price_kobo)
);

-- Stock movements make reserve / deduct / release idempotent: one row per order, product and kind.
CREATE TABLE commerce.stock_movements (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  distributor_id UUID NOT NULL REFERENCES commerce.distributors (user_id),
  product_id TEXT NOT NULL REFERENCES commerce.products (id),
  order_id UUID REFERENCES commerce.orders (id),
  kind TEXT NOT NULL CHECK (kind IN ('reserve', 'deduct', 'release', 'adjust')),
  quantity INTEGER NOT NULL,
  actor_id UUID REFERENCES auth.users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);
CREATE UNIQUE INDEX stock_movements_once ON commerce.stock_movements (order_id, product_id, kind) WHERE order_id IS NOT NULL;

-- 8. Payments. At most one paid payment per order; references are unique across providers.
CREATE TABLE commerce.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES commerce.orders (id) ON DELETE RESTRICT,
  reference TEXT NOT NULL UNIQUE CHECK (reference ~ '^RT-PAY-[0-9]{8}-[A-Z0-9]{8}$'),
  provider TEXT NOT NULL CHECK (provider IN ('paystack', 'test', 'bank_transfer')),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency TEXT NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'invalid')),
  channel TEXT CHECK (char_length(channel) <= 40),
  provider_paid_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  verified_by UUID REFERENCES auth.users (id),
  transfer_narration TEXT CHECK (char_length(transfer_narration) <= 140),
  transfer_submitted_at TIMESTAMPTZ,
  failure_reason TEXT CHECK (char_length(failure_reason) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  CHECK ((status = 'paid') = (verified_at IS NOT NULL))
);
CREATE UNIQUE INDEX payments_one_paid_per_order ON commerce.payments (order_id) WHERE status = 'paid';
CREATE INDEX payments_order_idx ON commerce.payments (order_id);
CREATE INDEX payments_status_idx ON commerce.payments (status, created_at DESC);

-- 9. Receipts: issued once per order, only for a verified payment.
CREATE TABLE commerce.receipts (
  order_id UUID PRIMARY KEY REFERENCES commerce.orders (id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL UNIQUE REFERENCES commerce.payments (id),
  receipt_number TEXT NOT NULL UNIQUE CHECK (receipt_number ~ '^RT-RCT-[0-9]{8}-[A-Z0-9]{6}$'),
  access_token_hash BYTEA NOT NULL UNIQUE CHECK (octet_length(access_token_hash) = 32),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);

-- 10. Drivers. distributor_id null = platform-managed; otherwise owned by that distributor.
CREATE TABLE commerce.drivers (
  user_id UUID PRIMARY KEY REFERENCES auth.users (id) ON DELETE RESTRICT,
  distributor_id UUID REFERENCES commerce.distributors (user_id) ON DELETE SET NULL,
  online BOOLEAN NOT NULL DEFAULT false,
  vehicle_details TEXT CHECK (char_length(vehicle_details) <= 120),
  vehicle_registration TEXT CHECK (vehicle_registration ~ '^[A-Z0-9 -]{4,15}$'),
  capacity_units INTEGER NOT NULL DEFAULT 10 CHECK (capacity_units BETWEEN 1 AND 10000),
  max_active_orders INTEGER NOT NULL DEFAULT 1 CHECK (max_active_orders BETWEEN 1 AND 10),
  service_states TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(service_states) <= 37),
  lat NUMERIC(9, 6) CHECK (lat BETWEEN -90 AND 90),
  lng NUMERIC(9, 6) CHECK (lng BETWEEN -180 AND 180),
  location_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);
CREATE INDEX drivers_online_idx ON commerce.drivers (online) WHERE online;

-- 11. Deliveries: assignment, OTP and proof. Status lives on the order.
CREATE TABLE commerce.deliveries (
  order_id UUID PRIMARY KEY REFERENCES commerce.orders (id) ON DELETE RESTRICT,
  driver_id UUID REFERENCES commerce.drivers (user_id) ON DELETE RESTRICT,
  otp_code TEXT NOT NULL CHECK (otp_code ~ '^[0-9]{6}$'),
  otp_failures INTEGER NOT NULL DEFAULT 0 CHECK (otp_failures >= 0),
  match_attempts INTEGER NOT NULL DEFAULT 0 CHECK (match_attempts >= 0),
  next_match_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  match_score NUMERIC(6, 4),
  assigned_at TIMESTAMPTZ,
  assigned_by UUID REFERENCES auth.users (id),
  picked_up_at TIMESTAMPTZ,
  departed_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  proof_photo_url TEXT CHECK (proof_photo_url ~ '^https://[^\s]{1,500}$'),
  proof_lat NUMERIC(9, 6) CHECK (proof_lat BETWEEN -90 AND 90),
  proof_lng NUMERIC(9, 6) CHECK (proof_lng BETWEEN -180 AND 180),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  CHECK ((driver_id IS NULL) = (assigned_at IS NULL))
);
CREATE INDEX deliveries_driver_idx ON commerce.deliveries (driver_id);
CREATE INDEX deliveries_unassigned_idx ON commerce.deliveries (next_match_at) WHERE driver_id IS NULL;

-- 12. Append-only history: order timeline and general audit log.
CREATE TABLE commerce.order_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES commerce.orders (id) ON DELETE RESTRICT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id UUID REFERENCES auth.users (id),
  actor_role TEXT NOT NULL CHECK (actor_role IN ('system', 'customer', 'guest', 'distributor', 'driver', 'admin', 'provider')),
  note TEXT CHECK (char_length(note) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);
CREATE INDEX order_events_order_idx ON commerce.order_events (order_id, id);

CREATE TABLE commerce.audit_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id UUID REFERENCES auth.users (id),
  action TEXT NOT NULL CHECK (action ~ '^[a-z_.]{3,60}$'),
  entity_type TEXT NOT NULL CHECK (entity_type ~ '^[a-z_]{3,30}$'),
  entity_id TEXT NOT NULL CHECK (char_length(entity_id) <= 80),
  detail JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(detail) = 'object' AND pg_column_size(detail) <= 8192),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);
CREATE INDEX audit_log_entity_idx ON commerce.audit_log (entity_type, entity_id, id);

-- 13. Notification outbox. dedupe_key makes enqueueing idempotent; the worker sends with retries.
CREATE TABLE commerce.notifications (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE CHECK (char_length(dedupe_key) <= 200),
  user_id UUID REFERENCES auth.users (id) ON DELETE CASCADE,
  address TEXT CHECK (char_length(address) <= 254),
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'email', 'sms', 'whatsapp', 'push')),
  event TEXT NOT NULL CHECK (event ~ '^[a-z_.]{3,60}$'),
  payload JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 8192),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'sandbox', 'failed', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  last_error TEXT CHECK (char_length(last_error) <= 300),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  CHECK (user_id IS NOT NULL OR address IS NOT NULL)
);
CREATE INDEX notifications_due_idx ON commerce.notifications (next_attempt_at) WHERE status = 'pending';
CREATE INDEX notifications_inbox_idx ON commerce.notifications (user_id, id DESC) WHERE channel = 'in_app';

CREATE TABLE commerce.notification_preferences (
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms', 'whatsapp', 'push')),
  enabled BOOLEAN NOT NULL,
  PRIMARY KEY (user_id, channel)
);

-- 14. Settlements: computed per distributor and period; marked paid manually with a bank reference.
CREATE TABLE commerce.settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  distributor_id UUID NOT NULL REFERENCES commerce.distributors (user_id) ON DELETE RESTRICT,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  order_count INTEGER NOT NULL CHECK (order_count >= 0),
  gross_kobo BIGINT NOT NULL CHECK (gross_kobo >= 0),
  commission_kobo BIGINT NOT NULL CHECK (commission_kobo >= 0),
  net_kobo BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  paid_reference TEXT CHECK (char_length(paid_reference) BETWEEN 3 AND 80),
  paid_at TIMESTAMPTZ,
  paid_by UUID REFERENCES auth.users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  CHECK (period_end >= period_start),
  CHECK (net_kobo = gross_kobo - commission_kobo),
  CHECK ((status = 'paid') = (paid_at IS NOT NULL AND paid_reference IS NOT NULL)),
  UNIQUE (distributor_id, period_start, period_end)
);

-- 15. Account status changes go through one audited function. The API role still cannot UPDATE auth.users.
CREATE FUNCTION auth.set_account_status(p_actor UUID, p_target UUID, p_status TEXT, p_reason TEXT)
  RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  previous TEXT;
  target_role TEXT;
BEGIN
  IF p_status NOT IN ('approved', 'suspended', 'rejected') THEN
    RAISE EXCEPTION 'invalid status %', p_status USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_actor AND role = 'admin' AND status = 'approved') THEN
    RAISE EXCEPTION 'only an approved admin can change account status' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT status, role INTO previous, target_role FROM auth.users WHERE id = p_target FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF target_role = 'admin' OR p_target = p_actor THEN
    RAISE EXCEPTION 'admin accounts cannot be changed here' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE auth.users SET status = p_status WHERE id = p_target;
  IF p_status <> 'approved' THEN
    DELETE FROM auth.sessions WHERE user_id = p_target;
  END IF;
  INSERT INTO commerce.audit_log (actor_id, action, entity_type, entity_id, detail)
  VALUES (p_actor, 'account.status', 'user', p_target::text,
          jsonb_build_object('from', previous, 'to', p_status, 'reason', p_reason));
  RETURN previous;
END;
$$;
REVOKE ALL ON FUNCTION auth.set_account_status(UUID, UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.set_account_status(UUID, UUID, TEXT, TEXT) TO rocktama_api;

-- 16. Runtime privileges. History tables are append-only for the API.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA commerce TO rocktama_api;
REVOKE UPDATE, DELETE ON commerce.order_events, commerce.audit_log, commerce.stock_movements FROM rocktama_api;
REVOKE DELETE ON commerce.orders, commerce.payments, commerce.receipts, commerce.order_items, commerce.settlements FROM rocktama_api;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA commerce TO rocktama_api;
