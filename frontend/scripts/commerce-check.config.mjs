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
  ];
}
