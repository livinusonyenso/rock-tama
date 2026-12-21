import { execFileSync } from "node:child_process";

/**
 * D-144 browser journeys against the real local commerce API (Compose stack + seed-local-commerce.mjs).
 * Included only when the verifier runs with COMMERCE_API=enabled, because they create real (local) orders.
 *   COMMERCE_API=enabled npm run verify:visual -- --kind functional --section commerce-guest-sandbox-paid
 * Payments use the API's labelled sandbox gateway (PAYMENT_TEST_MODE=enabled); no money moves.
 */
export function commerceJourneys() {
  if (process.env.COMMERCE_API !== "enabled") return [];
  const basket = [{ variantId: "750-single", quantity: 2 }, { variantId: "1500-carton", quantity: 1 }];
  const seed = { evaluate: `localStorage.setItem('rocktama.basket.v1',${JSON.stringify(JSON.stringify(basket))});window.dispatchEvent(new Event('rocktama:basket'));true` };
  const ready = { waitFor: "!!document.querySelector('form[aria-label=\"Checkout order request\"]')" };
  const next = { evaluate: "(()=>{const next=document.querySelector('[data-checkout-next]');if(next?.checkVisibility())next.click();return true})()" };
  const inputs = (values) => Object.entries(values).map(([field, text]) => (field === "state" ? { select: { selector: "#checkout-state", value: text } } : { type: { selector: `#checkout-${field}`, text } }));
  const fill = [next, ...inputs({ name: "Commerce Test", email: "commerce.test@example.com", phone: "+2348031234567" }), next,
    ...inputs({ address: "12 Test Street", city: "Enugu", state: "Enugu", notes: "Gate 2" }), { check: 'input[name="consent"]' }];
  const placeOrder = [seed, ready, ...fill, { click: "[data-checkout-submit]" }, { waitFor: "/^\\/orders\\/RT-ORD-\\d{8}-[A-Z0-9]{6}$/.test(location.pathname) && !!document.querySelector('[data-order-status]')" }];
  const base = { page: "checkout", kind: "functional", selector: "main", viewports: ["mobile", "desktop"] };
  const main = "document.querySelector('main:not([hidden])')";

  const uncovered = [seed, ready, next, ...inputs({ name: "Coverage Test", email: "coverage.test@example.com", phone: "+2348031234567" }), next,
    ...inputs({ address: "3 Test Road", city: "Damaturu", state: "Yobe" }), { check: 'input[name="consent"]' }, { click: "[data-checkout-submit]" },
    { waitFor: `!!${main}.querySelector('[data-checkout-error=coverage]')` }];

  return [
    {
      // D-150: Yobe has no demo distributor (backend/scripts/local-demo-distributors.mjs).
      ...base, name: "commerce-no-distributor-support",
      actions: uncovered,
      expect: [
        { name: "no distributor for the state: call and WhatsApp support offered, no order created, basket kept", js: `(()=>{const a=${main}.querySelector('[data-checkout-error=coverage]');return /deliver to Yobe/.test(a.textContent) && /call our support team/.test(a.textContent) && !!a.querySelector('a[href^="tel:+234"]') && !!a.querySelector('a[href*="wa.me"][href*="Yobe"]') && location.pathname==='/checkout' && JSON.parse(localStorage.getItem('rocktama.basket.v1')).length===2})()` },
        { name: "the state is a picker of the 36 states and the FCT with canonical values", js: `(()=>{const s=${main}.querySelector('#checkout-state');const v=[...s.options].map(o=>o.value).filter(Boolean);return s.tagName==='SELECT' && v.length===37 && [...s.options].some(o=>o.value==='FCT'&&o.textContent==='FCT (Abuja)') && s.value==='Yobe'})()` },
      ],
    },
    {
      ...base, name: "commerce-guest-order-created",
      actions: placeOrder,
      expect: [
        { name: "order created in the API: awaiting payment, server-priced total shown before paying", js: `(()=>{const m=${main};const n=t=>Number(t.replace(/[^0-9.]/g,''));const dd=[...m.querySelectorAll('aside dl dd')].map(d=>n(d.textContent));return !!m.querySelector('[data-order-status=received]') && dd.length===3 && dd[0]===15800 && dd[2]===dd[0]+dd[1] && m.querySelector('[data-payment-panel] button[value=card]').textContent.includes(m.querySelector('[data-order-total]').textContent)})()` },
        { name: "guest access kept in an httpOnly cookie, never in the URL", js: "!location.search && !document.cookie.includes('rt_order_access')" },
        { name: "nothing is marked paid and no receipt exists yet", js: `!${main}.querySelector('[data-receipt-link]') && ${main}.querySelector('[data-order-tracker=received] [data-step=paid][data-state=upcoming]') !== null` },
        { name: "card and bank transfer choices offered", js: `!!${main}.querySelector('[data-payment-panel] button[value=card]') && !!${main}.querySelector('[data-payment-panel] button[value=bank_transfer]')` },
      ],
    },
    {
      ...base, name: "commerce-guest-sandbox-failed",
      actions: [...placeOrder, { click: "[data-payment-panel] button[value=card]" }, { waitFor: "/no money is charged/i.test(document.querySelector('[data-test-gateway]')?.textContent ?? '')" },
        { click: "[data-test-gateway] button[value=failed]" }, { waitFor: "!!document.querySelector('[data-payment-panel] [role=alert]')" }],
      expect: [
        { name: "failed payment leaves the order unpaid and offers payment again", js: `!!${main}.querySelector('[data-order-status=received]') && /did not go through/.test(${main}.querySelector('[data-payment-panel] [role=alert]').textContent) && !!${main}.querySelector('button[value=card]') && !${main}.querySelector('[data-receipt-link]')` },
      ],
    },
    {
      ...base, name: "commerce-guest-sandbox-paid",
      actions: [...placeOrder, { click: "[data-payment-panel] button[value=card]" }, { waitFor: "!!document.querySelector('[data-test-gateway]') && /no money is charged/i.test(document.querySelector('[data-test-gateway]').textContent)" },
        { click: "[data-test-gateway] button[value=success]" }, { waitFor: "!!document.querySelector('[data-receipt-link]')" }],
      expect: [
        { name: "verified payment moves the order on (paid → processing → awaiting or assigned driver)", js: `['awaiting_driver','driver_assigned','processing','paid'].includes(${main}.querySelector('[data-order-status]').dataset.orderStatus) && ${main}.querySelector('[data-step=paid]').dataset.state==='done'` },
        { name: "basket cleared after payment", js: "JSON.parse(localStorage.getItem('rocktama.basket.v1')??'[]').length===0" },
        { name: "receipt page: numbers, items, totals, paid status, test label", server: async ({ evaluate }) => {
          const ok = await evaluate(`(async()=>{const href=${main}.querySelector('[data-receipt-link]').getAttribute('href');const html=await (await fetch(href)).text();const d=new DOMParser().parseFromString(html,'text/html');const r=d.querySelector('[data-receipt]');return !!r && /RT-RCT-/.test(r.dataset.receipt) && d.querySelector('[data-receipt-status]').textContent==='Paid' && d.querySelector('[data-receipt-total]').textContent===${main}.querySelector('[data-order-total]').textContent && !!d.querySelector('[data-test-receipt]') && d.querySelector('[data-receipt-whatsapp]').getAttribute('href').startsWith('https://wa.me/?text=')})()`);
          return ok === true;
        } },
        { name: "receipt downloads: real PDF and PNG with private no-store headers", server: async ({ evaluate }) => {
          const ok = await evaluate(`(async()=>{const href=${main}.querySelector('[data-receipt-link]').getAttribute('href');const d=new DOMParser().parseFromString(await (await fetch(href)).text(),'text/html');const pdf=await fetch(d.querySelector('[data-receipt-pdf]').getAttribute('href'));const png=await fetch(d.querySelector('[data-receipt-png]').getAttribute('href'));const pb=new Uint8Array(await pdf.arrayBuffer());const ib=new Uint8Array(await png.arrayBuffer());return pdf.ok && pdf.headers.get('content-type')==='application/pdf' && pdf.headers.get('cache-control').includes('no-store') && String.fromCharCode(...pb.slice(0,5))==='%PDF-' && png.ok && png.headers.get('content-type')==='image/png' && ib[1]===0x50 && ib[2]===0x4e && ib[3]===0x47})()`);
          return ok === true;
        } },
      ],
    },
    {
      ...base, name: "commerce-guest-cancel",
      actions: [...placeOrder, { evaluate: "window.confirm=()=>true;true" }, { click: "[data-payment-panel] form:last-of-type button" }, { waitFor: "!!document.querySelector('[data-order-status=cancelled]')" }],
      expect: [{ name: "unpaid order cancelled by the customer; no payment possible afterwards", js: `!!${main}.querySelector('[data-order-tracker=cancelled]') && !${main}.querySelector('[data-payment-panel]')` }],
    },
    {
      ...base, name: "commerce-order-access", page: "home", selector: "body",
      actions: [{ evaluate: "location.href='/orders/RT-ORD-20261210-ZZZZZZ';true" }, { waitFor: "document.readyState==='complete' && /not found|could not be found|404/i.test(document.body.innerText)" }],
      expect: [{ name: "someone else's (or a made-up) order number is not found without its token", js: "!document.querySelector('[data-order]')" }],
    },
    ...accountPrefillJourneys({ seed, ready, next, inputs, main }),
    ...pendingDriverPurchaseJourneys({ seed, ready, next, inputs, main }),
    ...distributorJourneys(main),
    ...driverJourneys(main),
    ...adminJourneys(placeOrder),
  ];
}

/**
 * D-156: a signed-in account fills in checkout's name, email and phone (editable); never the delivery address,
 * even though the seeded customer has one on their account ("1 Demo Test Street, Enugu").
 */
function accountPrefillJourneys({ seed, ready, next, inputs, main }) {
  const login = [{ clearCookies: true }, { navigate: "/account/login" }, { waitFor: "!!document.querySelector('form[aria-label=\"Account login\"] button[type=submit]:not([disabled])')" },
    { type: { selector: "#auth-email", text: "customer.demo@example.test" } }, { type: { selector: "#auth-password", text: "RockTama-Local-Demo-Only!" } },
    { click: "form[aria-label=\"Account login\"] button[type=submit]" }, { waitFor: "location.pathname.startsWith('/account/dashboard')", timeout: 30000 },
    { navigate: "/checkout" }, seed, ready, { waitFor: "document.querySelector('#checkout-email')?.value==='customer.demo@example.test'" }];
  // Replace a controlled input's value the way typing would, so React sees the change.
  const replace = (selector, text) => ({ evaluate: `(()=>{const i=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(text)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()` });
  const value = (id) => `document.querySelector('#checkout-${id}').value`;
  const base = { page: "checkout", kind: "functional", selector: "main", viewports: ["mobile", "desktop"] };
  return [
    {
      ...base, name: "commerce-account-contact-prefill", actions: [...login, next],
      expect: [
        { name: "name, email and phone come from the account", js: `${value("name")}==='Demo Customer' && ${value("email")}==='customer.demo@example.test' && ${value("phone")}==='+234 000 000 0000'` },
        { name: "delivery address, city, state and notes are left for the customer", js: `${value("address")}==='' && ${value("city")}==='' && ${value("state")}==='' && ${value("notes")}===''` },
        { name: "the signed-in note says contact details came from the account", js: "/contact details are filled in from your account\\. Add your delivery address\\./.test(document.querySelector('p[data-checkout-panel=contact]').textContent)" },
        { name: "filled fields stay editable", js: "['name','email','phone'].every(f=>{const i=document.querySelector('#checkout-'+f);return !i.readOnly && !i.disabled})" },
      ],
    },
    {
      ...base, name: "commerce-account-contact-edited-order",
      actions: [...login, next, replace("#checkout-name", "Edited Buyer"), replace("#checkout-phone", "+2348031234567"), next,
        ...inputs({ address: "7 Gift Avenue", city: "Enugu", state: "Enugu" }), { check: 'input[name="consent"]' }, { click: "[data-checkout-submit]" },
        { waitFor: "/^\\/orders\\/RT-ORD-\\d{8}-[A-Z0-9]{6}$/.test(location.pathname) && !!document.querySelector('[data-order-status]')", timeout: 30000 }],
      expect: [
        { name: "the order is delivered to the address typed at checkout, not the account address", js: `!!${main}.querySelector('[data-order-status=received]') && /7 Gift Avenue/.test(${main}.textContent) && !/1 Demo Test Street/.test(${main}.textContent)` },
        { name: "the order stores the edited name and phone, still linked to the signed-in account", server: async ({ evaluate }) => {
          const orderNumber = await evaluate("location.pathname.split('/').pop()");
          if (!/^RT-ORD-\d{8}-[A-Z0-9]{6}$/.test(orderNumber)) return false;
          const row = execFileSync("docker", ["exec", "rocktama-db-1", "psql", "-U", "rocktama_app", "-d", "rocktama", "-Atc",
            `SELECT o.contact_name, o.contact_phone, o.contact_email, u.email FROM commerce.orders o LEFT JOIN auth.users u ON u.id = o.customer_id WHERE o.order_number = '${orderNumber}'`], { encoding: "utf8" }).trim();
          return row === "Edited Buyer|+2348031234567|customer.demo@example.test|customer.demo@example.test";
        } },
      ],
    },
    {
      ...base, name: "commerce-guest-checkout-empty", actions: [{ clearCookies: true }, { navigate: "/checkout" }, seed, ready, next],
      expect: [
        { name: "address and city show example hints (placeholders, labels kept)", js: "document.querySelector('#checkout-address').placeholder==='House number, street and nearest landmark' && document.querySelector('#checkout-city').placeholder==='Town or city, e.g. Awka' && /Address/.test(document.querySelector('label[for=checkout-address]').textContent)" },
        { name: "a guest starts with an empty form and no signed-in note", js: `['name','email','phone','address','city'].every(f=>document.querySelector('#checkout-'+f).value==='') && !document.querySelector('p[data-checkout-panel=contact]')` },
      ],
    },
  ];
}

/**
 * D-159: a newly registered driver (pending approval) buys while signed in; the order is theirs and appears under
 * My purchases. Registers one fresh driver per run through the site's own gateway (counts towards register_ip).
 */
function pendingDriverPurchaseJourneys({ seed, ready, next, inputs, main }) {
  const email = `rocktama-d159-${Date.now().toString(36)}@example.test`;
  const password = "D159 browser test passphrase";
  const driver = { accountType: "driver", email, password, name: "Pending Driver", phone: "+234 803 765 4321", street: "1 Test Road", city: "Enugu", state: "Enugu", consent: true,
    dateOfBirth: "1990-05-17", idType: "drivers_licence", idNumber: "AKW06968AA2", licenceExpiry: "2030-01-31", vehicleType: "van", plateNumber: "ABC-123DE", operatingArea: "Enugu", availability: "weekends" };
  const register = { evaluate: `fetch('/api/v1/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:${JSON.stringify(JSON.stringify(driver))}}).then(r=>r.status===202)` };
  const login = [{ clearCookies: true }, { navigate: "/account/login" }, register, { waitFor: "!!document.querySelector('form[aria-label=\"Account login\"] button[type=submit]:not([disabled])')" },
    { type: { selector: "#auth-email", text: email } }, { type: { selector: "#auth-password", text: password } },
    { click: "form[aria-label=\"Account login\"] button[type=submit]" }, { waitFor: "location.pathname!=='/account/login'", timeout: 30000 }];
  const buy = [{ navigate: "/checkout" }, seed, ready, { waitFor: `document.querySelector('#checkout-email')?.value===${JSON.stringify(email)}` }, next, next,
    ...inputs({ address: "9 Purchase Street", city: "Enugu", state: "Enugu" }), { check: 'input[name="consent"]' }, { click: "[data-checkout-submit]" },
    { waitFor: "/^\\/orders\\/RT-ORD-\\d{8}-[A-Z0-9]{6}$/.test(location.pathname) && !!document.querySelector('[data-order-status]')", timeout: 30000 },
    { evaluate: "window.sessionStorage.setItem('d159-order',location.pathname.split('/').pop());true" }];
  return [{
    page: "checkout", kind: "functional", selector: "main", viewports: ["desktop"], name: "commerce-pending-driver-purchase",
    actions: [...login, ...buy, { navigate: "/orders" }, { waitFor: "!!document.querySelector('main h1')" }],
    expect: [
      { name: "the pending driver's purchase is linked to their account", server: async () => {
        const row = execFileSync("docker", ["exec", "rocktama-db-1", "psql", "-U", "rocktama_app", "-d", "rocktama", "-Atc",
          `SELECT u.email, u.status FROM commerce.orders o JOIN auth.users u ON u.id = o.customer_id WHERE o.contact_email = '${email}'`], { encoding: "utf8" }).trim();
        return row === `${email}|pending`;
      } },
      { name: "My purchases lists it for the signed-in pending driver", js: `${main}.textContent.includes(sessionStorage.getItem('d159-order'))` },
    ],
  }];
}

/** D-145: the seeded local distributor (README demo account) works orders and stock through the real API. */
function distributorJourneys(main) {
  const login = [{ clearCookies: true }, { navigate: "/account/login" }, { waitFor: "!!document.querySelector('form[aria-label=\"Account login\"] button[type=submit]:not([disabled])')" },
    { type: { selector: "#auth-email", text: "distributor.demo@example.test" } }, { type: { selector: "#auth-password", text: "RockTama-Local-Demo-Only!" } },
    { click: "form[aria-label=\"Account login\"] button[type=submit]" }, { waitFor: "location.pathname==='/account/dashboard' && !!document.querySelector('[data-distributor-workspace]')" }];
  const base = { page: "home", kind: "functional", selector: "main", viewports: ["mobile", "desktop"] };
  const status = (scope) => `${scope}.querySelector('[data-form-result]')?.textContent ?? ''`;
  return [
    {
      ...base, name: "commerce-distributor-workspace", actions: login,
      expect: [
        { name: "approved distributor sees live statistics and Orders, Stock and Business links", js: `!!${main}.querySelector('[data-distributor-workspace]') && ['/account/dashboard/orders','/account/dashboard/stock','/account/dashboard/business'].every(h=>!!document.querySelector('nav[aria-label=Dashboard] a[href="'+h+'"]'))` },
      ],
    },
    {
      ...base, name: "commerce-distributor-orders",
      actions: [...login, { navigate: "/account/dashboard/orders" }, { waitFor: "!!document.querySelector('[data-distributor-orders] a')" },
        { evaluate: "location.href=document.querySelector('[data-distributor-orders] a').getAttribute('href');true" }, { waitFor: "!!document.querySelector('[data-distributor-order]')" }],
      expect: [
        { name: "order detail shows customer, items, total and progress from the API", js: `(()=>{const a=${main}.querySelector('[data-distributor-order]');return /^RT-ORD-/.test(a.dataset.distributorOrder) && !!a.querySelector('#customer-heading') && !!a.querySelector('#items-heading') && !!a.querySelector('[data-order-tracker]')})()` },
      ],
    },
    {
      ...base, name: "commerce-distributor-request-driver", viewports: ["desktop"],
      actions: [...login, { navigate: "/account/dashboard/orders?status=awaiting_driver" }, { waitFor: "!!document.querySelector('[data-distributor-orders] a')" },
        { evaluate: "location.href=document.querySelector('[data-distributor-orders] a').getAttribute('href');true" }, { waitFor: "document.querySelector('[data-distributor-order]')?.dataset.orderStatus==='awaiting_driver'" },
        { click: "section[aria-labelledby=actions-heading] .flex form button[type=submit]" }, { waitFor: "!!document.querySelector('[data-form-result=saved],[data-form-result=error]') || document.querySelector('[data-distributor-order]')?.dataset.orderStatus!=='awaiting_driver'" }],
      expect: [{ name: "Find a driver now reports an honest result (queued again or driver assigned)", js: "!document.querySelector('[data-form-result=error]')" }],
    },
    {
      ...base, name: "commerce-distributor-other-order", actions: [...login, { navigate: "/account/dashboard/orders/RT-ORD-20261210-ZZZZZZ" }, { waitFor: "document.readyState==='complete' && /not found|could not be found|404/i.test(document.body.innerText)" }],
      selector: "body",
      expect: [{ name: "an order outside this distributor is not found", js: "!document.querySelector('[data-distributor-order]')" }],
    },
    {
      ...base, name: "commerce-distributor-stock-save",
      actions: [...login, { navigate: "/account/dashboard/stock" }, { waitFor: "!!document.querySelector('[data-stock] input[name=onHand]')" },
        { evaluate: "const i=document.querySelector('[data-stock] input[name=lowStockThreshold]');window.__threshold=i.value;i.focus();i.select();true" }, { type: { selector: "[data-stock] input[name=lowStockThreshold]", text: "20" } },
        { click: "[data-stock] button[type=submit]" }, { waitFor: `/Stock updated|error|could not/i.test(${status("document.querySelector('[data-stock]')")})` },
        { navigate: "/account/dashboard/stock" }, { waitFor: "!!document.querySelector('[data-stock] input[name=lowStockThreshold]')" }],
      expect: [{ name: "stock change saved in the API and shown after reload", js: "document.querySelector('[data-stock] input[name=lowStockThreshold]').value==='20'" }],
    },
    {
      ...base, name: "commerce-distributor-stock-invalid",
      actions: [...login, { navigate: "/account/dashboard/stock" }, { waitFor: "!!document.querySelector('[data-stock] input[name=onHand]')" },
        { evaluate: "const f=document.querySelector('[data-stock] form');f.noValidate=true;f.querySelector('input[name=onHand]').value='2.5';f.requestSubmit();true" },
        { waitFor: `/whole numbers/i.test(${status("document.querySelector('[data-stock]')")})` }],
      expect: [{ name: "invalid quantity is refused with a clear message", js: `/whole numbers/i.test(${status("document.querySelector('[data-stock]')")})` }],
    },
    {
      ...base, name: "commerce-distributor-business",
      actions: [...login, { navigate: "/account/dashboard/business" }, { waitFor: "!!document.querySelector('input[name=businessName]')" },
        { click: "main form button[type=submit]" }, { waitFor: `/saved|error|could not|invalid/i.test(${status("document.querySelector('main form')")})` }],
      expect: [
        { name: "profile saves through the API and the account number is masked", js: `/Business profile saved/.test(${status("document.querySelector('main form')")}) && !/^\\d{10}$/.test(document.querySelector('input[name=settlementAccountNumber]').value)` },
      ],
    },
    {
      ...base, name: "commerce-distributor-guard", actions: [{ clearCookies: true }, { navigate: "/account/dashboard/stock" }, { waitFor: "document.readyState==='complete'" }],
      expect: [{ name: "signed-out visitor never sees stock", js: "!document.querySelector('[data-stock]')" }],
    },
  ];
}

/**
 * D-146: the seeded local driver works a real delivery through the API. The customer's delivery code is
 * read from the local database only by this test (standing in for the customer reading it out); the app
 * itself never shows the code to drivers.
 */
function localDeliveryCode(orderNumber) {
  if (!/^RT-ORD-\d{8}-[A-Z0-9]{6}$/.test(orderNumber)) throw new Error(`bad order number ${orderNumber}`);
  return execFileSync("docker", ["exec", "rocktama-db-1", "psql", "-U", "rocktama_app", "-d", "rocktama", "-Atc",
    `SELECT dl.otp_code FROM commerce.deliveries dl JOIN commerce.orders o ON o.id = dl.order_id WHERE o.order_number = '${orderNumber}'`], { encoding: "utf8" }).trim();
}

function driverJourneys(main) {
  const login = [{ clearCookies: true }, { navigate: "/account/login" }, { waitFor: "!!document.querySelector('form[aria-label=\"Account login\"] button[type=submit]:not([disabled])')" },
    { type: { selector: "#auth-email", text: "emeka.ugwu@yopmail.com" } }, { type: { selector: "#auth-password", text: "RockTama-Local-Demo-Only!" } },
    { click: "form[aria-label=\"Account login\"] button[type=submit]" }, { waitFor: "location.pathname==='/driver' && !!document.querySelector('[data-driver-workspace]')" }];
  const base = { page: "home", kind: "functional", selector: "main", viewports: ["desktop"] };
  const toggle = "document.querySelector('section[aria-labelledby=availability-heading] form button[type=submit]')";
  const status = () => "document.querySelector('[data-driver-order]')?.dataset.orderStatus";
  const nextStep = "section[aria-labelledby=next-step] > form";
  const submitIf = (state) => ({ evaluate: `${status()}==='${state}' && document.querySelector('${nextStep} button[type=submit]').click();true` });
  return [
    {
      ...base, name: "commerce-driver-workspace", viewports: ["mobile", "desktop"], actions: login,
      expect: [
        { name: "driver overview shows live availability, numbers and active deliveries", js: `!!${main}.querySelector('[data-availability]') && ${main}.querySelectorAll('section[aria-label="Delivery numbers"] > div').length===4 && !!${main}.querySelector('#active-heading')` },
        { name: "no sample deliveries when the live API is on", js: `!${main}.textContent.includes('sample stops')` },
      ],
    },
    {
      ...base, name: "commerce-driver-availability",
      actions: [...login, { evaluate: `${toggle}.textContent==='Go offline' && ${toggle}.click();true` }, { waitFor: "document.querySelector('[data-online]')?.dataset.online==='false'" },
        { evaluate: `${toggle}.click();true` }, { waitFor: "document.querySelector('[data-online]')?.dataset.online==='true'" }, { navigate: "/driver" }, { waitFor: "!!document.querySelector('[data-online]')" }],
      expect: [{ name: "going offline and online again is saved by the API", js: "document.querySelector('[data-online]').dataset.online==='true' && !!document.querySelector('[data-availability]')" }],
    },
    {
      ...base, name: "commerce-driver-delivery",
      actions: [...login, { navigate: "/driver/deliveries" }, { waitFor: "!!document.querySelector('section[aria-labelledby=active-deliveries] [data-driver-orders] a')", timeout: 30000 },
        { evaluate: "location.href=document.querySelector('section[aria-labelledby=active-deliveries] [data-driver-orders] a').getAttribute('href');true" }, { waitFor: "!!document.querySelector('[data-driver-order]')" },
        { waitFor: `!!document.querySelector('${nextStep} button[type=submit]:not([disabled])')` }, submitIf("driver_assigned"), { waitFor: `['picking_up','out_for_delivery'].includes(${status()})`, timeout: 30000 },
        { waitFor: `${status()}!=='picking_up' || !!document.querySelector('${nextStep} button[type=submit]:not([disabled])')`, timeout: 30000 },
        submitIf("picking_up"), { waitFor: `${status()}==='out_for_delivery' && !!document.querySelector('input[name=otp]')`, timeout: 30000 },
        { type: { selector: "input[name=otp]", text: "000000" } }, { click: `${nextStep} button[type=submit]` }, { waitFor: `/not correct/.test(document.querySelector('${nextStep} [data-form-result]')?.textContent ?? '')` },
        { evaluate: "window.__wrongCodeRefused=document.querySelector('[data-driver-order]').dataset.orderStatus==='out_for_delivery';true" },
        { run: async ({ evaluate }) => {
          const code = localDeliveryCode(await evaluate("document.querySelector('[data-driver-order]').dataset.driverOrder"));
          return `(()=>{const i=document.querySelector('input[name=otp]');i.value=${JSON.stringify(code)};document.querySelector('${nextStep}').requestSubmit();return true})()`;
        } },
        { waitFor: `${status()}==='delivered'` }],
      expect: [
        { name: "a wrong delivery code is refused and the order stays out for delivery", js: "window.__wrongCodeRefused===true" },
        { name: "pickup → depart → correct code completes the delivery", js: "document.querySelector('[data-driver-order]').dataset.orderStatus==='delivered' && !!document.querySelector('[data-delivered]')" },
      ],
    },
    {
      ...base, name: "commerce-driver-other-order", selector: "body",
      actions: [...login, { navigate: "/driver/deliveries/RT-ORD-20261210-ZZZZZZ" }, { waitFor: "document.readyState==='complete' && /not found|could not be found|404/i.test(document.body.innerText)" }],
      expect: [{ name: "an order not assigned to this driver is not found", js: "!document.querySelector('[data-driver-order]')" }],
    },
    {
      ...base, name: "commerce-driver-settings",
      actions: [...login, { navigate: "/driver/profile" }, { waitFor: "!!document.querySelector('input[name=capacityUnits]')" },
        { type: { selector: "input[name=capacityUnits]", text: "200" } }, { click: "section[aria-labelledby=delivery-settings] button[type=submit]" },
        { waitFor: "/saved|error|invalid/i.test(document.querySelector('section[aria-labelledby=delivery-settings] [data-form-result]')?.textContent ?? '')" }],
      expect: [{ name: "delivery settings save through the API", js: "/Vehicle details saved/.test(document.querySelector('section[aria-labelledby=delivery-settings] [data-form-result]').textContent)" }],
    },
  ];
}

/** D-147: the local operator-created admin (admin.demo@example.test) runs the live console against the API. */
function adminJourneys(placeOrder) {
  const login = [{ navigate: "/account/login" }, { waitFor: "!!document.querySelector('form[aria-label=\"Account login\"] button[type=submit]:not([disabled])')" },
    { type: { selector: "#auth-email", text: "admin.demo@example.test" } }, { type: { selector: "#auth-password", text: "RockTama-Local-Demo-Only!" } },
    { click: "form[aria-label=\"Account login\"] button[type=submit]" }, { waitFor: "location.pathname==='/admin' && !!document.querySelector('[data-admin-dashboard]')", timeout: 30000 }];
  const base = { page: "home", kind: "functional", selector: "main", viewports: ["desktop"] };
  const result = (scope) => `document.querySelector('${scope} [data-form-result]')?.dataset.formResult`;
  // Guest places an order, chooses bank transfer and reports it as sent; the order number is kept for the admin.
  const guestTransfer = [...placeOrder,
    { waitFor: "!!document.querySelector('[data-payment-panel]:not([disabled]) button[value=bank_transfer]')" }, { click: "[data-payment-panel] button[value=bank_transfer]" },
    { waitFor: "!!document.querySelector('#transfer-narration')" }, { click: "[data-transfer-details] button" }, { waitFor: "!!document.querySelector('[data-transfer-submitted]')" },
    { evaluate: "sessionStorage.setItem('transferOrder',location.pathname.split('/').pop());sessionStorage.setItem('transferTotal',document.querySelector('[data-order-total]').textContent);true" }];
  const openTransferOrder = [{ evaluate: "location.href='/admin/orders/'+sessionStorage.getItem('transferOrder');true" }, { waitFor: "!!document.querySelector('[data-transfer-review] button[type=submit]:not([disabled])')" }];
  return [
    {
      ...base, name: "commerce-admin-overview", selector: "body", viewports: ["mobile", "desktop"], actions: [{ clearCookies: true }, ...login],
      expect: [
        { name: "one admin: the D-128 design (waterfall sidebar, greeting header) with the admin's own name and no demo notice", js: "!!document.querySelector('[data-admin-console] aside img[src*=waterfall]') && /Demo Admin/.test(document.querySelector('header').textContent) && !document.querySelector('[data-demo-notice]') && !/demo data/i.test(document.querySelector('main').textContent)" },
        { name: "every sidebar item is a real page, with Customers, Wholesalers and Drivers under Users", js: "(()=>{const nav=document.querySelector(innerWidth>=768?'aside[aria-label=\"Admin navigation\"]':'nav[aria-label=\"Admin navigation (compact)\"]');const hrefs=[...nav.querySelectorAll('a')].map(a=>a.getAttribute('href'));return ['/admin','/admin/orders','/admin/payments','/admin/logistics','/admin/users','/admin/finance','/admin/settings','/admin/users?role=customer','/admin/users?role=distributor','/admin/users?role=driver'].every(h=>hrefs.includes(h)) && !nav.querySelector('[data-coming-soon]')})()" },
        { name: "dashboard sections: 5 KPIs, sales chart, channels, recent orders, low stock, top products, quick actions, review queues and logistics", js: "document.querySelectorAll('[data-kpi]').length===5 && !!document.querySelector('[data-sales-chart] svg') && ['#channel-heading','#orders-heading','#stock-heading','#top-heading','#actions-heading','#money-heading','#transfers-heading','#review-heading','#logistics-heading'].every(s=>!!document.querySelector(s))" },
        { name: "figures agree: Total Sales = chart total; channel orders add up to Total Orders; recent orders are real order numbers", js: "(()=>{const num=t=>Number(t.replace(/[^0-9.]/g,''));const sales=Math.round(num(document.querySelector('[data-kpi=sales] p:nth-of-type(2)').textContent));const chart=num(document.querySelector('[data-chart-total]').textContent);const orders=num(document.querySelector('[data-kpi=orders] p:nth-of-type(2)').textContent);const ch=[...document.querySelectorAll('[data-channel]')].reduce((a,e)=>a+num(e.querySelector('title').textContent.split(':')[1].split('orders')[0]),0);return sales===chart && ch===orders && [...document.querySelectorAll('[data-order]')].every(r=>/^RT-ORD-/.test(r.dataset.order))})()" },
        { name: "Log out is reachable at every width (header)", js: "document.querySelector('header [data-logout]').checkVisibility()" },
      ],
    },
    {
      ...base, name: "commerce-admin-lookup",
      actions: [{ clearCookies: true }, ...login, { navigate: "/admin/orders" }, { waitFor: "!!document.querySelector('[data-order-row]')" },
        { evaluate: "sessionStorage.setItem('lookup',document.querySelector('[data-order-row]').dataset.orderRow);true" },
        { evaluate: "const i=document.querySelector('form[role=search] input[name=q]');i.value=sessionStorage.getItem('lookup');i.form.requestSubmit();true" },
        { waitFor: "location.pathname==='/admin/orders/'+sessionStorage.getItem('lookup') && !!document.querySelector('[data-admin-order]')" }],
      expect: [{ name: "lookup by order number opens that order with payments and audit trail", js: "!!document.querySelector('#payments-heading') && !!document.querySelector('#audit-heading') && !!document.querySelector('[data-admin-total]')" }],
    },
    {
      // D-154, read-only: opens an order waiting for a driver and checks the override and outside-driver forms
      // without submitting them (local waiting orders are real test data).
      ...base, name: "commerce-admin-no-driver-options",
      actions: [{ clearCookies: true }, ...login, { navigate: "/admin/orders?status=awaiting_driver" }, { waitFor: "!!document.querySelector('[data-order-row]')" },
        { evaluate: "location.href='/admin/orders/'+document.querySelector('[data-order-row]').dataset.orderRow;true" }, { waitFor: "!!document.querySelector('[data-driver-picker]')" },
        { evaluate: "document.querySelector('[data-driver-picker] details:not([data-outside-driver])')?.setAttribute('open','');document.querySelector('[data-override]')?.setAttribute('open','');document.querySelector('[data-outside-driver]').setAttribute('open','');true" }],
      expect: [
        { name: "drivers blocked only by waivable rules offer 'Assign anyway' with a required note; busy drivers never do", js: "(()=>{const o=[...document.querySelectorAll('[data-override]')];return o.every(d=>d.querySelector('input[name=override][value=yes]') && d.querySelector('input[name=note][required]')) && [...document.querySelectorAll('[data-driver-state=unable]')].filter(r=>/Busy/.test(r.textContent)).every(r=>!r.querySelector('[data-override]'))})()" },
        { name: "an outside driver can be recorded: name, phone and note, all required", js: "['name','phone','note'].every(n=>!!document.querySelector(`[data-outside-driver] input[name=${n}][required]`))" },
      ],
    },
    {
      // Needs a local delivered order (a driver finishes a delivery with the customer's code).
      ...base, name: "commerce-admin-delivered-tracker",
      actions: [{ clearCookies: true }, ...login, { navigate: "/admin/orders?status=delivered" }, { waitFor: "!!document.querySelector('[data-order-row]')" },
        { evaluate: "location.href='/admin/orders/'+document.querySelector('[data-order-row]').dataset.orderRow;true" }, { waitFor: "!!document.querySelector('[data-order-tracker=delivered]')" }],
      expect: [{ name: "a delivered order shows every step done with a tick, Delivered included, and no current step", js: "(()=>{const s=[...document.querySelectorAll('[data-order-tracker=delivered] [data-step]')];return s.length===8 && s.every(e=>e.dataset.state==='done' && e.textContent.includes('✓')) && !document.querySelector('[data-order-tracker] [aria-current]')})()" }],
    },
    {
      ...base, page: "checkout", name: "commerce-admin-transfer-wrong-amount",
      actions: [{ clearCookies: true }, ...guestTransfer, ...login, ...openTransferOrder,
        { type: { selector: "[data-transfer-review] input[name=amount]", text: "100" } }, { type: { selector: "[data-transfer-review] input[name=bankReference]", text: "TEST-WRONG-1" } },
        { click: "[data-transfer-review] form button[type=submit]" }, { waitFor: `!!${result("[data-transfer-review] form")} && ${result("[data-transfer-review] form")}!=='idle' || !document.querySelector('[data-transfer-review]')` },
        { evaluate: `sessionStorage.setItem('wrongResult',${result("[data-transfer-review] form")} ?? 'gone');true` },
        { evaluate: "location.reload();true" }, { waitFor: "!!document.querySelector('[data-admin-order]')" }],
      expect: [
        { name: "a transfer amount that differs from the total is NOT marked paid", js: "document.querySelector('[data-admin-order]').dataset.orderStatus==='received' && !document.querySelector('[data-payment=paid]') && !!document.querySelector('[data-payment=invalid]')" },
        { name: "the order is flagged for review", js: "!!document.querySelector('#review-heading')" },
      ],
    },
    {
      ...base, page: "checkout", name: "commerce-admin-transfer-verified",
      actions: [{ clearCookies: true }, ...guestTransfer, ...login, ...openTransferOrder,
        { evaluate: "const i=document.querySelector('[data-transfer-review] input[name=amount]');i.value=sessionStorage.getItem('transferTotal');true" },
        { type: { selector: "[data-transfer-review] input[name=bankReference]", text: "TEST-EXACT-1" } },
        { click: "[data-transfer-review] form button[type=submit]" }, { waitFor: "!!document.querySelector('[data-payment=paid]')", timeout: 30000 }],
      expect: [
        { name: "exact amount + bank reference marks the order paid and issues a receipt", js: "document.querySelector('[data-admin-order]').dataset.orderStatus!=='received' && !!document.querySelector('[data-admin-order] a[href^=\"/receipts/RT-RCT-\"]')" },
        { name: "the check is in the audit trail", js: "/payment\\.transfer_check/.test(document.querySelector('#audit-heading').parentElement.textContent)" },
      ],
    },
    {
      // D-151: needs a local order waiting for a driver (pay for an order when no free driver serves its state).
      ...base, name: "commerce-admin-driver-picker", viewports: ["desktop"],
      actions: [{ clearCookies: true }, ...login, { navigate: "/admin/orders?status=awaiting_driver" }, { waitFor: "!!document.querySelector('[data-order-row]')" },
        { evaluate: "location.href='/admin/orders/'+document.querySelector('[data-order-row]').dataset.orderRow;true" }, { waitFor: "!!document.querySelector('[data-driver-picker]')" },
        { waitFor: "[...document.querySelectorAll('[data-driver-picker] button[type=submit]')].every(b=>!b.disabled)" },
        { evaluate: "(()=>{const rows=[...document.querySelectorAll('[data-driver-picker] [data-driver-state]')];sessionStorage.setItem('picker',JSON.stringify({total:rows.length,eligible:rows.filter(r=>r.dataset.driverState==='eligible').length,offline:rows.filter(r=>r.dataset.driverState==='offline').length,unable:rows.filter(r=>r.dataset.driverState==='unable').length,offlineNote:[...document.querySelectorAll('[data-driver-state=offline]')].every(r=>/Offline: call [+]?[0-9 ]+ before assigning/.test(r.textContent)),reasons:[...document.querySelectorAll('[data-driver-state=unable]')].every(r=>/Offline|Busy|Carries|too small|serve|km from pickup/.test(r.textContent))}));return true})()" },
        { evaluate: "(()=>{const b=document.querySelector('[data-driver-picker] [data-driver-state=eligible] button[type=submit],[data-driver-picker] [data-driver-state=offline] button[type=submit]');sessionStorage.setItem('assigned',b?'yes':'none');b?.click();return true})()" },
        { waitFor: "sessionStorage.getItem('assigned')==='none' || document.querySelector('[data-admin-order]')?.dataset.orderStatus==='driver_assigned'", timeout: 30000 }],
      expect: [
        { name: "the plain driver dropdown is gone; the picker lists drivers with Assign buttons or reasons", js: "(()=>{const p=JSON.parse(sessionStorage.getItem('picker'));return !document.querySelector('select[name=driverId]') && p.total>0 && p.total===p.eligible+p.offline+p.unable && p.offlineNote && p.reasons})()" },
        { name: "assigning a driver from the picker moves the order to Driver assigned (when one could be assigned)", js: "sessionStorage.getItem('assigned')==='none' || (document.querySelector('[data-admin-order]').dataset.orderStatus==='driver_assigned' && /delivery\.assign/.test(document.querySelector('#audit-heading').parentElement.textContent))" },
      ],
    },
    {
      ...base, name: "commerce-admin-finance",
      actions: [{ clearCookies: true }, ...login, { navigate: "/admin/finance" }, { waitFor: "!!document.querySelector('[data-reconciliation]')" }],
      expect: [
        { name: "finance shows verified totals and reconciliation", js: "!!document.querySelector('[data-reconciliation]') && /Collected \\(verified\\)/.test(document.querySelector('main').textContent)" },
        { name: "CSV export downloads a real CSV with no-store", server: async ({ evaluate }) => (await evaluate("(async()=>{const r=await fetch(document.querySelector('[data-finance-csv]').getAttribute('href'));const t=await r.text();return r.ok && r.headers.get('content-type').startsWith('text/csv') && r.headers.get('cache-control').includes('no-store') && t.startsWith('payment_reference,')})()")) === true },
      ],
    },
    {
      ...base, name: "commerce-admin-pages",
      actions: [{ clearCookies: true }, ...login,
        { navigate: "/admin/payments" }, { waitFor: "!!document.querySelector('[data-admin-payments]')" }, { evaluate: "sessionStorage.setItem('p1',String(!!document.querySelector('[data-payment-row]')));true" },
        { navigate: "/admin/logistics" }, { waitFor: "!!document.querySelector('[data-logistics-drivers]')" },
        { navigate: "/admin/users?role=distributor" }, { waitFor: "!!document.querySelector('[data-admin-users]')" }, { evaluate: "sessionStorage.setItem('u1',String(!!document.querySelector('[data-user=\"distributor.demo@example.test\"]')));true" },
        { navigate: "/admin/settings" }, { waitFor: "!!document.querySelector('[data-setting=delivery_fee]')" }],
      expect: [
        { name: "payments, logistics, accounts and settings load from the API", js: "sessionStorage.getItem('p1')==='true' && sessionStorage.getItem('u1')==='true' && !!document.querySelector('[data-product]') && !!document.querySelector('[data-payment-gateway]')" },
        { name: "the loading state keeps the sidebar (highlighted page) and shows a labelled spinner", server: async ({ evaluate }) => (await evaluate("(async()=>{const t=await (await fetch('/admin/orders')).text();const d=new DOMParser().parseFromString(t,'text/html');const l=d.querySelector('[data-admin-loading]');return !!l && !!d.querySelector('aside[aria-label=\\'Admin navigation\\'] a[href=\\'/admin/orders\\'][aria-current=page]') && /Loading orders/.test(l.querySelector('[role=status]')?.textContent ?? '')})()")) === true },
      ],
    },
    {
      ...base, name: "commerce-admin-signed-out", selector: "body", viewports: ["mobile", "desktop"],
      actions: [{ clearCookies: true }, { navigate: "/admin/orders" }, { waitFor: "location.pathname==='/account/login'" }],
      expect: [
        { name: "signed out: /admin answers with a redirect to the account sign-in (no admin HTML)", server: async ({ baseUrl }) => { const r = await fetch(`${baseUrl}/admin`, { redirect: "manual" }); return r.status >= 300 && r.status < 400 && (r.headers.get("location") ?? "").endsWith("/account/login"); } },
        { name: "the old demo sign-in address /auth/admin leads to the account sign-in", server: async ({ baseUrl }) => { const r = await fetch(`${baseUrl}/auth/admin`, { redirect: "manual" }); return r.status >= 300 && r.status < 400 && (r.headers.get("location") ?? "").endsWith("/account/login"); } },
        { name: "no admin console is shown", js: "!document.querySelector('[data-admin-console]')" },
      ],
    },
    {
      ...base, name: "commerce-admin-users-nav", viewports: ["mobile", "desktop"],
      actions: [{ clearCookies: true }, ...login, { navigate: "/admin/users?role=driver" }, { waitFor: "!!document.querySelector('[data-admin-users]') || /No accounts/.test(document.querySelector('main').textContent)" }],
      expect: [
        { name: "Drivers is the current page and the list shows drivers only", js: "(()=>{const nav=document.querySelector(innerWidth>=768?'aside[aria-label=\"Admin navigation\"]':'nav[aria-label=\"Admin navigation (compact)\"]');return nav.querySelector('a[aria-current=page]').getAttribute('href')==='/admin/users?role=driver' && document.querySelector('main h1').textContent==='Drivers' && [...document.querySelectorAll('[data-user]')].every(u=>/driver/.test(u.textContent))})()" },
      ],
    },
    {
      ...base, name: "commerce-admin-guard", selector: "body",
      actions: [{ clearCookies: true }, { navigate: "/account/login" }, { waitFor: "!!document.querySelector('form[aria-label=\"Account login\"] button[type=submit]:not([disabled])')" },
        { type: { selector: "#auth-email", text: "customer.demo@example.test" } }, { type: { selector: "#auth-password", text: "RockTama-Local-Demo-Only!" } },
        { click: "form[aria-label=\"Account login\"] button[type=submit]" }, { waitFor: "location.pathname.startsWith('/account/dashboard')", timeout: 30000 },
        { navigate: "/admin/orders" }, { waitFor: "document.readyState==='complete' && location.pathname!=='/admin/orders'", timeout: 30000 }],
      expect: [
        { name: "a signed-in customer is sent away from the console", js: "!document.querySelector('[data-admin-console]') && location.pathname!=='/admin/orders'" },
      ],
    },
  ];
}
