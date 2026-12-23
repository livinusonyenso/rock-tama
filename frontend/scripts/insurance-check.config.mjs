/**
 * D-164: /insurance ("Insure your goods") and the Insurance nav link. Page structure at every width, nav fit on the
 * desktop widths where the full nav shows, both enquiry forms end to end (dev-file store, no-JS, Resend mock).
 */
const COVER = 'form[aria-label="Insurance request"]';
const ADVERTISE = 'form[aria-label="Insurance company enquiry"]';
const result = (section) => `document.querySelector('${section} [data-enquiry-reference]') || document.querySelector('${section} form [role="alert"]')`;
const REFERENCE = (section) => `document.querySelector('${section} [data-enquiry-reference]')?.textContent`;
const REF_PATTERN = "/^RT-\\d{8}-[0-9A-F]{6}$/";

const storedEnquiries = async (root) => {
  const { readFile } = await import("node:fs/promises");
  try {
    return (await readFile(`${root}/.data/enquiries.jsonl`, "utf8")).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  } catch {
    return [];
  }
};

const fillCover = (name) => [
  { type: { selector: "#cover-name", text: name } },
  { type: { selector: "#cover-email", text: "shop@example.com" } },
  { type: { selector: "#cover-phone", text: "+234 803 123 4567" } },
  { select: { selector: "#cover-cover", value: "transit" } },
  { type: { selector: "#cover-value", text: "₦2,000,000" } },
  { type: { selector: "#cover-location", text: "Awka, Anambra" } },
  { type: { selector: "#cover-message", text: "Weekly deliveries by van." } },
  { check: `${COVER} input[name="consent"]` },
];
const fillAdvertise = (name) => [
  { type: { selector: "#advertise-company", text: name } },
  { type: { selector: "#advertise-name", text: "Ada Obi" } },
  { type: { selector: "#advertise-email", text: "partners@example.com" } },
  { type: { selector: "#advertise-phone", text: "+234 803 765 4321" } },
  { type: { selector: "#advertise-message", text: "Goods-in-transit cover for distributors; banner on the insurance page." } },
  { check: `${ADVERTISE} input[name="consent"]` },
];

export function insuranceJourneys() {
  const stamp = Date.now();
  const coverName = `Insurance Shop ${stamp}`;
  const advertiseName = `Journey Insurance Co ${stamp}`;
  const noJsName = `NoJS Insurance Shop ${stamp}`;
  const resendName = `Resend Insurance Shop ${stamp}`;
  const fn = { kind: "functional", page: "insurance" };
  const journeys = [
    {
      ...fn, name: "insurance-page", selector: "main", viewports: ["small", "mobile", "tablet", "laptop", "desktop"],
      expect: [
        { name: "one visible h1 'Insure your goods' naming the main landmark", js: "(()=>{const m=document.querySelector('main');const h=m.querySelectorAll('h1');return h.length===1 && h[0].textContent==='Insure your goods' && h[0].checkVisibility() && m.getAttribute('aria-labelledby')===h[0].id})()" },
        { name: "three kinds of goods, three steps, both forms", js: "document.querySelectorAll('[aria-labelledby=insurance-cover-heading] li').length===3 && document.querySelectorAll('[aria-labelledby=insurance-process-heading] li').length===3 && !!document.querySelector('#request " + COVER + "') && !!document.querySelector('#advertise " + ADVERTISE + "')" },
        { name: "partners section says Coming soon and names no insurer or link", js: "(()=>{const p=document.querySelector('[data-insurance-partners=coming-soon]');return !!p && p.textContent.includes('Coming soon') && !p.querySelector('a,img')})()" },
        { name: "disclaimer: ROCK-TAMA is not an insurance company", js: "document.querySelector('[data-insurance-disclaimer]')?.textContent.includes('not an insurance company')" },
        { name: "field ids unique across both forms", js: "(()=>{const ids=[...document.querySelectorAll('main [id]')].map(e=>e.id);return ids.length===new Set(ids).size})()" },
        { name: "no horizontal overflow", js: "document.documentElement.scrollWidth<=innerWidth+1" },
      ],
    },
    {
      // The full nav shows from lg when the header is at least 58rem wide; check the new item fits on one row.
      kind: "functional", name: "insurance-nav-desktop", page: "home", selector: "body > header", viewports: ["laptop", "large", "hd", "desktop"],
      expect: [
        { name: "header nav has Insurance after Franchise", js: "[...document.querySelectorAll('header nav[aria-label=Main] > ul > li')].map(li=>li.textContent.trim()).join('|').includes('Franchise|Insurance|Our Story')" },
        { name: "nav items, divider and actions fit on one row inside the header (no wrap, no overflow)", js: "(()=>{const lis=[...document.querySelectorAll('header nav[aria-label=Main] > ul > li')].filter(li=>li.checkVisibility());if(lis.length!==8)return 'expected 8 visible nav items, got '+lis.length;const mid=r=>r.top+r.height/2;const c0=mid(lis[0].getBoundingClientRect());const oneRow=lis.every(li=>Math.abs(mid(li.getBoundingClientRect())-c0)<=4);const hdr=document.querySelector('body > header').getBoundingClientRect();const last=document.querySelector('header [href=\"/checkout\"]')?.getBoundingClientRect();const ok=oneRow && lis.every(li=>li.getBoundingClientRect().height<60) && (!last || last.right<=hdr.right) && document.documentElement.scrollWidth<=innerWidth+1;return ok || JSON.stringify({mids:lis.map(li=>mid(li.getBoundingClientRect())),h:lis.map(li=>li.getBoundingClientRect().height),last:last&&last.right,hdr:hdr.right})})()" },
      ],
    },
    {
      kind: "functional", name: "insurance-nav-click", page: "home", viewports: ["desktop"],
      actions: [{ click: 'header nav a[href="/insurance"]' }, { waitFor: "location.pathname==='/insurance' && [...document.querySelectorAll('main')].some(m=>m.checkVisibility() && m.querySelector('#insurance-heading'))" }],
      expect: [{ name: "Insurance link opens /insurance and is marked current", js: "document.querySelector('header nav a[href=\"/insurance\"]')?.getAttribute('aria-current')==='page'" }],
    },
    {
      kind: "functional", name: "insurance-nav-mobile", page: "home", viewports: ["mobile"],
      actions: [{ click: 'button[aria-controls="mobile-nav"]' }, { click: '#mobile-nav a[href="/insurance"]' }, { waitFor: "location.pathname==='/insurance' && !document.getElementById('mobile-nav').open" }],
      expect: [{ name: "drawer Insurance opens the page and closes the drawer", js: "[...document.querySelectorAll('main')].some(m=>m.checkVisibility() && m.querySelector('#insurance-heading'))" }],
    },
    {
      ...fn, name: "insurance-cover-empty", viewports: ["mobile"],
      actions: [{ click: `${COVER} button[type=submit]` }, { waitFor: result("#request") }],
      expect: [
        { name: "required fields flagged with linked messages", js: `(()=>{const bad=[...document.querySelectorAll('${COVER} [aria-invalid=true]')];return bad.length>=6 && bad.every(el=>(el.getAttribute('aria-describedby')||'').split(' ').some(id=>document.getElementById(id)?.textContent.trim()))})()` },
        { name: "optional value and details not flagged", js: "document.querySelector('#cover-value').getAttribute('aria-invalid')==='false' && document.querySelector('#cover-message').getAttribute('aria-invalid')==='false'" },
        { name: "focus on the first invalid field; the other form untouched; no success", js: `document.activeElement?.id==='cover-name' && !document.querySelector('${ADVERTISE} [aria-invalid=true]') && !document.querySelector('[data-enquiry-reference]')` },
      ],
    },
    {
      ...fn, name: "insurance-cover-success", viewports: ["mobile"],
      actions: [...fillCover(coverName), { click: `${COVER} button[type=submit]` }, { waitFor: result("#request") }],
      expect: [
        { name: "success with a reference, announced and focused", js: `${REF_PATTERN}.test(${REFERENCE("#request")} ?? '') && document.activeElement?.getAttribute('role')==='status'` },
        {
          name: "request stored with the shown reference, type cover and every field",
          server: async ({ evaluate, root }) => {
            const reference = await evaluate(REFERENCE("#request"));
            const r = (await storedEnquiries(root)).find((x) => x.reference === reference);
            if (!r) return `no stored record for ${reference}`;
            return (r.type === "cover" && r.name === coverName && r.email === "shop@example.com" && r.cover === "transit" && r.value === "₦2,000,000" && r.location === "Awka, Anambra" && r.message.includes("van") && r.consent === "yes") || r;
          },
        },
      ],
    },
    {
      ...fn, name: "insurance-advertise-success", viewports: ["desktop"],
      actions: [...fillAdvertise(advertiseName), { click: `${ADVERTISE} button[type=submit]` }, { waitFor: result("#advertise") }],
      expect: [
        { name: "success with a reference", js: `${REF_PATTERN}.test(${REFERENCE("#advertise")} ?? '')` },
        {
          name: "enquiry stored with type advertise, company and contact",
          server: async ({ evaluate, root }) => {
            const reference = await evaluate(REFERENCE("#advertise"));
            const r = (await storedEnquiries(root)).find((x) => x.reference === reference);
            if (!r) return `no stored record for ${reference}`;
            return (r.type === "advertise" && r.company === advertiseName && r.name === "Ada Obi" && r.email === "partners@example.com" && r.message.includes("transit") && r.consent === "yes") || r;
          },
        },
      ],
    },
    {
      ...fn, name: "insurance-advertise-short-message", viewports: ["mobile"],
      actions: [...fillAdvertise(`Short ${stamp}`), { evaluate: "document.querySelector('#advertise-message').value='Hi';true" }, { click: `${ADVERTISE} button[type=submit]` }, { waitFor: result("#advertise") }],
      expect: [{ name: "a too-short message is refused with its own message; typed company kept", js: "document.getElementById('advertise-message-error')?.textContent.includes('Tell us briefly') && document.getElementById('advertise-company').value.startsWith('Short') && !document.querySelector('[data-enquiry-reference]')" }],
    },
    {
      ...fn, name: "insurance-cover-no-javascript", viewports: ["mobile"], javascript: false,
      actions: [...fillCover(noJsName), { click: `${COVER} button[type=submit]` }, { waitFor: result("#request") }],
      expect: [
        { name: "success rendered by the server without JS", js: "Boolean(document.querySelector('#request [data-enquiry-reference]'))" },
        { name: "no-JS request stored", server: async ({ root }) => (await storedEnquiries(root)).some((r) => r.name === noJsName && r.type === "cover") || "not stored" },
      ],
    },
    {
      ...fn, name: "insurance-cover-resend", viewports: ["mobile"], deliveries: ["resend-mock"],
      actions: [...fillCover(resendName), { click: `${COVER} button[type=submit]` }, { waitFor: result("#request") }],
      expect: [{
        name: "email sent to the enquiries address with the insurance subject and the customer's reply-to",
        server: async ({ evaluate, mock }) => {
          const reference = await evaluate(REFERENCE("#request"));
          const req = mock.requests.find((r) => r.body?.subject?.includes(reference));
          if (!req) return `no request with ${reference}`;
          return (req.body.subject.startsWith(`Goods insurance request ${reference}: Goods in transit`) && req.body.to?.[0] === "enquiries@example.com" && req.body.reply_to === "shop@example.com" && req.body.text.includes(resendName) && req.body.text.includes("share these details with an insurance company")) || req.body;
        },
      }],
    },
  ];
  // Own client address per journey, so the per-client rate limit can't make journeys depend on each other.
  return journeys.map((journey, index) => ({ ...journey, headers: { "x-forwarded-for": `203.0.113.${index + 1}` } }));
}
