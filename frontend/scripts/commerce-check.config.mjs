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
  const inputs = (values) => Object.entries(values).map(([field, text]) => ({ type: { selector: `#checkout-${field}`, text } }));
  const fill = [next, ...inputs({ name: "Commerce Test", email: "commerce.test@example.com", phone: "+2348031234567" }), next,
    ...inputs({ address: "12 Test Street", city: "Enugu", state: "Enugu", notes: "Gate 2" }), { check: 'input[name="consent"]' }];
  const placeOrder = [seed, ready, ...fill, { click: "[data-checkout-submit]" }, { waitFor: "/^\\/orders\\/RT-ORD-\\d{8}-[A-Z0-9]{6}$/.test(location.pathname) && !!document.querySelector('[data-order-status]')" }];
  const base = { page: "checkout", kind: "functional", selector: "main", viewports: ["mobile", "desktop"] };
  const main = "document.querySelector('main:not([hidden])')";

  return [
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
    ...distributorJourneys(main),
    ...driverJourneys(main),
  ];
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
    { type: { selector: "#auth-email", text: "driver.demo@example.test" } }, { type: { selector: "#auth-password", text: "RockTama-Local-Demo-Only!" } },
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
