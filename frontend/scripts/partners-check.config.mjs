/**
 * D-165: "Partner With Us" nav dropdown (Insurance, Export, Franchise), its /partner-with-us overview page, and
 * /export (page, NEPC certificate, export enquiry end to end: dev-file store, no-JS, Resend mock).
 */
const EXPORT_FORM = 'form[aria-label="Export enquiry"]';
const RESULT = `document.querySelector('#enquiry [data-enquiry-reference]') || document.querySelector('${EXPORT_FORM} [role="alert"]')`;
const REFERENCE = "document.querySelector('#enquiry [data-enquiry-reference]')?.textContent";
const PARTNER_BUTTON = "[...document.querySelectorAll('header nav[aria-label=Main] button[aria-controls]')].find(b=>b.textContent.includes('Partner With Us'))";
const VISIBLE_MAIN = "[...document.querySelectorAll('main')].find(m=>m.checkVisibility())";

const storedEnquiries = async (root) => {
  const { readFile } = await import("node:fs/promises");
  try {
    return (await readFile(`${root}/.data/enquiries.jsonl`, "utf8")).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  } catch {
    return [];
  }
};

const fillExport = (company) => [
  { type: { selector: "#export-company", text: company } },
  { type: { selector: "#export-name", text: "Kofi Mensah" } },
  { type: { selector: "#export-email", text: "imports@example.com" } },
  { type: { selector: "#export-phone", text: "+233 20 123 4567" } },
  { type: { selector: "#export-country", text: "Ghana" } },
  { type: { selector: "#export-collection", text: "Apapa port, Lagos" } },
  { select: { selector: "#export-product", value: "mixed" } },
  { type: { selector: "#export-quantity", text: "1 container" } },
  { type: { selector: "#export-message", text: "Monthly orders for supermarkets in Accra." } },
  { check: `${EXPORT_FORM} input[name="consent"]` },
];

export function partnersJourneys() {
  const stamp = Date.now();
  const company = `Export Journey Ltd ${stamp}`;
  const noJs = `NoJS Export Ltd ${stamp}`;
  const viaResend = `Resend Export Ltd ${stamp}`;
  const fn = { kind: "functional" };
  const journeys = [
    // ---- Nav ----
    {
      ...fn, name: "partners-nav-desktop", page: "home", selector: "body > header", viewports: ["laptop", "large", "hd", "desktop"],
      expect: [
        { name: "header order: Home, Shop, Wholesale, Partner With Us, Our Story, Quality, Contact (no top-level Franchise or Insurance)", js: "[...document.querySelectorAll('header nav[aria-label=Main] > ul > li')].filter(li=>li.checkVisibility()).map(li=>li.querySelector('a,button').textContent.trim()).join('|')==='Home|Shop|Wholesale|Partner With Us|Our Story|Quality|Contact'" },
        { name: "nav items, divider and actions fit on one row inside the header", js: "(()=>{const lis=[...document.querySelectorAll('header nav[aria-label=Main] > ul > li')].filter(li=>li.checkVisibility());const mid=r=>r.top+r.height/2;const c0=mid(lis[0].getBoundingClientRect());const hdr=document.querySelector('body > header').getBoundingClientRect();const cart=document.querySelector('header [href=\"/checkout\"]')?.getBoundingClientRect();return lis.length===7 && lis.every(li=>Math.abs(mid(li.getBoundingClientRect())-c0)<=4 && li.getBoundingClientRect().height<60) && (!cart || cart.right<=hdr.right) && document.documentElement.scrollWidth<=innerWidth+1})()" },
      ],
    },
    {
      ...fn, name: "partners-dropdown-open", page: "home", selector: "body > header", viewports: ["desktop"],
      actions: [{ waitFor: `!!${PARTNER_BUTTON}` }, { evaluate: `${PARTNER_BUTTON}.click();true` }, { waitFor: `${PARTNER_BUTTON}.getAttribute('aria-expanded')==='true'` }],
      expect: [
        { name: "dropdown lists Insurance, Export, Franchise as links in that order", js: `[...document.getElementById(${PARTNER_BUTTON}.getAttribute('aria-controls')).querySelectorAll('a')].map(a=>a.textContent.trim()+'='+a.getAttribute('href')).join()==='Insurance=/insurance,Export=/export,Franchise=/franchise'` },
        { name: "the Shop dropdown stays closed", js: "[...document.querySelectorAll('header nav[aria-label=Main] button[aria-controls]')].filter(b=>!b.textContent.includes('Partner')).every(b=>b.getAttribute('aria-expanded')==='false')" },
      ],
    },
    {
      ...fn, name: "partners-dropdown-keyboard", page: "home", viewports: ["desktop"],
      actions: [
        // Same pattern as the Shop dropdown journey: the harness's Enter key does not activate buttons.
        { waitFor: `!!${PARTNER_BUTTON}` }, { evaluate: `${PARTNER_BUTTON}.click();true` },
        { waitFor: `${PARTNER_BUTTON}.getAttribute('aria-expanded')==='true'` }, { evaluate: `${PARTNER_BUTTON}.focus();true` }, { press: "Tab" },
        { evaluate: "window.__tabbed=document.activeElement?.getAttribute('href');true" }, { press: "Escape" },
      ],
      expect: [{ name: "Tab reaches the first link (Insurance); Escape closes and returns focus to the button", js: `window.__tabbed==='/insurance' && ${PARTNER_BUTTON}.getAttribute('aria-expanded')==='false' && document.activeElement===${PARTNER_BUTTON}` }, ],
    },
    {
      ...fn, name: "partners-dropdown-export", page: "home", viewports: ["desktop"],
      actions: [
        { waitFor: `!!${PARTNER_BUTTON}` }, { evaluate: `${PARTNER_BUTTON}.click();true` }, { waitFor: `${PARTNER_BUTTON}.getAttribute('aria-expanded')==='true'` },
        { click: 'header nav a[href="/export"]' }, { waitFor: `location.pathname==='/export' && !!${VISIBLE_MAIN}?.querySelector('#export-heading')` },
      ],
      expect: [{ name: "Export opens /export; the dropdown closes and Partner With Us is marked current", js: `${PARTNER_BUTTON}.getAttribute('aria-expanded')==='false' && ${PARTNER_BUTTON}.hasAttribute('data-current')` }],
    },
    {
      ...fn, name: "partners-no-javascript", page: "home", viewports: ["desktop"], javascript: false,
      expect: [{ name: "without JS, Partner With Us is a working link to /partner-with-us", js: "[...document.querySelectorAll('header nav[aria-label=Main] a')].some(a=>a.getAttribute('href')==='/partner-with-us' && a.textContent.trim().startsWith('Partner With Us'))" }],
    },
    {
      ...fn, name: "partners-nav-mobile", page: "home", viewports: ["mobile"],
      actions: [
        { click: 'button[aria-controls="mobile-nav"]' }, { click: "#mobile-partnerWithUs-label" },
        { waitFor: "document.getElementById('mobile-partnerWithUs-label').parentElement.open" },
        { click: '#mobile-nav a[href="/insurance"]' }, { waitFor: "location.pathname==='/insurance' && !document.getElementById('mobile-nav').open" },
      ],
      expect: [{ name: "drawer group opens; Insurance opens its page and closes the drawer", js: `!!${VISIBLE_MAIN}?.querySelector('#insurance-heading')` }],
    },
    {
      ...fn, name: "partners-mobile-group", page: "home", viewports: ["mobile"],
      actions: [{ click: 'button[aria-controls="mobile-nav"]' }, { click: "#mobile-partnerWithUs-label" }, { waitFor: "document.getElementById('mobile-partnerWithUs-label').parentElement.open" }],
      expect: [{ name: "drawer group lists Insurance, Export, Franchise", js: "[...document.querySelectorAll('#mobile-nav ul[aria-labelledby=mobile-partnerWithUs-label] a')].map(a=>a.getAttribute('href')).join()==='/insurance,/export,/franchise'" }],
    },
    // ---- /partner-with-us ----
    {
      ...fn, name: "partners-page", page: "partners", selector: "main", viewports: ["small", "mobile", "tablet", "desktop"],
      expect: [
        { name: "one h1 and three cards linking to Insurance, Export, Franchise", js: "document.querySelectorAll('main h1').length===1 && document.querySelector('main h1').textContent==='Partner with ROCK-TAMA' && [...document.querySelectorAll('main article a')].map(a=>a.getAttribute('href')).join()==='/insurance,/export,/franchise'" },
        { name: "no horizontal overflow", js: "document.documentElement.scrollWidth<=innerWidth+1" },
      ],
    },
    // ---- /export ----
    {
      ...fn, name: "export-page", page: "export", selector: "main", viewports: ["small", "mobile", "tablet", "laptop", "desktop"],
      expect: [
        { name: "one visible h1 naming the main landmark", js: "(()=>{const m=document.querySelector('main');const h=m.querySelectorAll('h1');return h.length===1 && h[0].textContent==='Export ROCK-TAMA water' && m.getAttribute('aria-labelledby')===h[0].id})()" },
        { name: "every listed pack shown, each with a working product link; no prices", js: "(()=>{const cards=[...document.querySelectorAll('[aria-labelledby=export-products-heading] li')];return cards.length>=3 && cards.every(li=>li.querySelector('a[href^=\"/shop/\"]')) && !/₦/.test(document.querySelector('[aria-labelledby=export-products-heading]').textContent)})()" },
        { name: "NEPC certificate card: RE No. 0046446, valid until 2 December 2028, opens the redacted PDF", js: "(()=>{const a=document.querySelector('[data-claim=nepcExporterRegistration]');return !!a && a.textContent.includes('0046446') && a.textContent.includes('2 December 2028') && a.querySelector('a').getAttribute('href')==='/certificates/nepc-exporter-registration-0046446.pdf'})()" },
        { name: "no minimum order or shipping terms claimed beyond the owner's facts", js: "document.querySelector('main').textContent.includes('no minimum order') && !/FOB|CIF|lead time|days to ship/i.test(document.querySelector('main').textContent)" },
        { name: "no horizontal overflow", js: "document.documentElement.scrollWidth<=innerWidth+1" },
      ],
    },
    {
      ...fn, name: "export-pdf-served", page: "export", viewports: ["mobile"],
      expect: [{ name: "redacted certificate PDF is served as application/pdf", js: "fetch('/certificates/nepc-exporter-registration-0046446.pdf').then(r=>r.ok && r.headers.get('content-type').includes('application/pdf'))" }],
    },
    {
      ...fn, name: "export-empty", page: "export", viewports: ["mobile"],
      actions: [{ click: `${EXPORT_FORM} button[type=submit]` }, { waitFor: RESULT }],
      expect: [
        { name: "required fields flagged with linked messages; optional ones not", js: `(()=>{const bad=[...document.querySelectorAll('${EXPORT_FORM} [aria-invalid=true]')].map(e=>e.id);return ['export-company','export-name','export-email','export-phone','export-country','export-product','export-quantity','export-consent'].every(id=>bad.includes(id)) && !bad.includes('export-collection') && !bad.includes('export-message')})()` },
        { name: "focus on the first invalid field; no success", js: "document.activeElement?.id==='export-company' && !document.querySelector('[data-enquiry-reference]')" },
      ],
    },
    {
      ...fn, name: "export-success", page: "export", viewports: ["mobile"],
      actions: [...fillExport(company), { click: `${EXPORT_FORM} button[type=submit]` }, { waitFor: RESULT }],
      expect: [
        { name: "success with a reference, announced and focused", js: `/^RT-\\d{8}-[0-9A-F]{6}$/.test(${REFERENCE} ?? '') && document.activeElement?.getAttribute('role')==='status'` },
        {
          name: "enquiry stored with type export and every field",
          server: async ({ evaluate, root }) => {
            const reference = await evaluate(REFERENCE);
            const r = (await storedEnquiries(root)).find((x) => x.reference === reference);
            if (!r) return `no stored record for ${reference}`;
            return (r.type === "export" && r.company === company && r.name === "Kofi Mensah" && r.email === "imports@example.com" && r.country === "Ghana" && r.collection === "Apapa port, Lagos" && r.product === "mixed" && r.quantity === "1 container" && r.message.includes("Accra") && r.consent === "yes") || r;
          },
        },
      ],
    },
    {
      ...fn, name: "export-no-javascript", page: "export", viewports: ["mobile"], javascript: false,
      actions: [...fillExport(noJs), { click: `${EXPORT_FORM} button[type=submit]` }, { waitFor: RESULT }],
      expect: [
        { name: "success rendered by the server without JS", js: "Boolean(document.querySelector('#enquiry [data-enquiry-reference]'))" },
        { name: "no-JS enquiry stored", server: async ({ root }) => (await storedEnquiries(root)).some((r) => r.company === noJs && r.type === "export") || "not stored" },
      ],
    },
    {
      ...fn, name: "export-resend", page: "export", viewports: ["mobile"], deliveries: ["resend-mock"],
      actions: [...fillExport(viaResend), { click: `${EXPORT_FORM} button[type=submit]` }, { waitFor: RESULT }],
      expect: [{
        name: "email sent with the export subject and the buyer's reply-to",
        server: async ({ evaluate, mock }) => {
          const reference = await evaluate(REFERENCE);
          const req = mock.requests.find((r) => r.body?.subject?.includes(reference));
          if (!req) return `no request with ${reference}`;
          return (req.body.subject === `Export enquiry ${reference}: Several products, 1 container to Ghana (${viaResend})` && req.body.to?.[0] === "enquiries@example.com" && req.body.reply_to === "imports@example.com" && req.body.text.includes("Apapa port")) || req.body;
        },
      }],
    },
  ];
  // Own client address per journey, so the per-client rate limit can't make journeys depend on each other.
  return journeys.map((journey, index) => ({ ...journey, headers: { "x-forwarded-for": `192.0.2.${index + 1}` } }));
}
