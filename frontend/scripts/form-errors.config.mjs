/**
 * D-160: failing fields show a red label and border in every form (app/globals.css), and the account forms also put
 * the message under the field. These journeys send nothing that creates data: every form is stopped by its checks.
 * The distributor stock journey signs in to the local commerce API, so it runs only with COMMERCE_API=enabled.
 */
const RED = "rgb(163, 38, 27)"; // --color-error
// Bracketed, so `!${red(...)}` negates the whole comparison.
const red = (selector) => `(getComputedStyle(document.querySelector(${JSON.stringify(selector)})).color===${JSON.stringify(RED)})`;
const redBorder = (selector) => `(getComputedStyle(document.querySelector(${JSON.stringify(selector)})).borderTopColor===${JSON.stringify(RED)})`;
const label = (id) => `label[for=${id}]`;
const setValue = (selector, value) => ({ evaluate: `(()=>{const e=document.querySelector(${JSON.stringify(selector)});const proto=e instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e instanceof HTMLSelectElement?'change':'input',{bubbles:true}));return true})()` });

export function formErrorJourneys() {
  const ready = { waitFor: "document.querySelector('main button[type=submit]')?.disabled===false" };
  const account = { kind: "functional", page: "accountLogin", selector: "main" };
  const journeys = [
    {
      ...account, name: "form-errors-register-step", viewports: ["mobile"],
      actions: [{ clearCookies: true }, { navigate: "/account/register" }, ready, { click: "[data-step-next]" }, { waitFor: "!!document.querySelector('#auth-name-error')" },
        { evaluate: `window.__before={name:${red(label("auth-name"))},phone:${red(label("auth-phone"))},border:${redBorder("#auth-name")},focus:document.activeElement?.id};true` },
        { type: { selector: "#auth-name", text: "Chidi Eze" } }, { wait: 100 }],
      expect: [
        { name: "Next with empty fields turns every failing label and border red at once", js: "window.__before.name && window.__before.phone && window.__before.border" },
        { name: "the message sits under each field and the summary says what to do", js: "document.querySelector('#auth-phone-error').textContent==='This field is required.' && document.querySelector('#auth-phone').getAttribute('aria-describedby').includes('auth-phone-error') && document.querySelector('main [role=alert]').textContent==='Please check the fields marked in red.'" },
        { name: "focus moves to the first failing field", js: "window.__before.focus==='auth-name'" },
        { name: "editing a field clears its red; the others stay red", js: `!${red(label("auth-name"))} && !document.querySelector('#auth-name-error') && document.querySelector('#auth-name').getAttribute('aria-invalid')==='false' && ${red(label("auth-phone"))}` },
      ],
    },
    {
      ...account, name: "form-errors-register-desktop", viewports: ["desktop"],
      actions: [{ clearCookies: true }, { navigate: "/account/register?type=driver" }, ready, { click: "main button[type=submit]" }, { waitFor: "!!document.querySelector('#auth-name-error')" }],
      expect: [
        { name: "sending an empty driver form marks every required field, dropdowns and consent included", js: `['auth-name','auth-phone','auth-dateOfBirth','auth-street','auth-city','auth-state','auth-email','auth-password','auth-confirmPassword'].every(id=>getComputedStyle(document.querySelector('label[for='+id+']')).color===${JSON.stringify(RED)}) && ${red("label:has(#auth-consent)")} && document.querySelector('#auth-state-error').textContent==='Choose an answer.' && !document.querySelector('[data-registration-received]')` },
      ],
    },
    {
      ...account, name: "form-errors-register-format", viewports: ["mobile"],
      actions: [{ clearCookies: true }, { navigate: "/account/register" }, ready, ...["name", "phone"].map((f) => ({ type: { selector: `#auth-${f}`, text: f === "name" ? "Chidi Eze" : "0803" } })),
        { click: "[data-step-next]" }, { waitFor: "!!document.querySelector('#auth-phone-error')" }],
      expect: [
        { name: "our own format check (phone) marks that field, not the others", js: `${red(label("auth-phone"))} && !${red(label("auth-name"))} && document.querySelector('#auth-phone-error').textContent==='Enter a valid phone number with country code.'` },
      ],
    },
    {
      ...account, name: "form-errors-login", viewports: ["mobile", "desktop"],
      actions: [{ clearCookies: true }, { navigate: "/account/login" }, ready, { click: "main button[type=submit]" }, { waitFor: "!!document.querySelector('#auth-email-error')" }],
      expect: [{ name: "signing in with empty fields marks email and password red", js: `${red(label("auth-email"))} && ${red(label("auth-password"))} && ${redBorder("#auth-password")}` }],
    },
    {
      kind: "functional", page: "checkout", selector: "main", viewports: ["desktop"], name: "form-errors-checkout",
      // Signed out, so no contact details are filled in from an account (D-156).
      actions: [{ clearCookies: true }, { navigate: "/checkout" },
        { evaluate: "localStorage.setItem('rocktama.basket.v1',JSON.stringify([{variantId:'750-single',quantity:1}]));window.dispatchEvent(new Event('rocktama:basket'));true" },
        { waitFor: "!!document.querySelector('#checkout-email')" }, { type: { selector: "#checkout-email", text: "not-an-email" } }, { click: "#checkout-name" }, { wait: 100 },
        { evaluate: `window.__typed=${red(label("checkout-email"))}&&${redBorder("#checkout-email")}&&!${red(label("checkout-name"))};true` },
        { check: 'input[name="consent"]' }, { click: "[data-checkout-submit]" }, { waitFor: "['name','address','city'].every(f=>document.querySelector('#checkout-'+f)?.getAttribute('aria-invalid')==='true')" }, { wait: 100 }],
      expect: [
        { name: "a malformed email turns red as soon as the person moves on", js: "window.__typed===true" },
        { name: "after sending, the rejected name, address and city labels are red", js: `${red(label("checkout-name"))} && ${red(label("checkout-address"))} && ${red(label("checkout-city"))}` },
        { name: "after sending, the rejected address has a red border", js: redBorder("#checkout-address") },
        { name: "the optional delivery notes stay as they were", js: `!${red(label("checkout-notes"))}` },
      ],
    },
    {
      kind: "functional", page: "wholesale", selector: "main", viewports: ["mobile"], name: "form-errors-enquiry",
      actions: [{ waitFor: "!!document.querySelector('#name')" }, { evaluate: "document.querySelector('#name').form.querySelector('button[type=submit]').click();true" },
        { waitFor: "document.querySelector('#name')?.getAttribute('aria-invalid')==='true'" }],
      expect: [{ name: "the wholesale enquiry marks its failing fields red (label beside the field)", js: `${red(label("name"))} && ${red(label("email"))} && ${redBorder("#name")} && ${red(label("product"))}` }],
    },
  ];
  if (process.env.COMMERCE_API === "enabled") journeys.push({
    kind: "functional", page: "accountLogin", selector: "main", viewports: ["desktop"], name: "form-errors-dashboard-stock",
    actions: [{ clearCookies: true }, { navigate: "/account/login" }, { waitFor: "!!document.querySelector('form[aria-label=\"Account login\"] button[type=submit]:not([disabled])')" },
      { type: { selector: "#auth-email", text: "distributor.demo@example.test" } }, { type: { selector: "#auth-password", text: "RockTama-Local-Demo-Only!" } },
      { click: "form[aria-label=\"Account login\"] button[type=submit]" }, { waitFor: "location.pathname==='/account/dashboard'", timeout: 30000 },
      { navigate: "/account/dashboard/stock" }, { waitFor: "!!document.querySelector('input[name=onHand]')" }, setValue("input[name=onHand]", ""),
      { evaluate: "document.querySelector('input[name=onHand]').form.requestSubmit();true" }, { wait: 200 }],
    expect: [{ name: "a dashboard form the browser stops (empty On hand) shows a red label and border", js: `${red("label:has(input[name=onHand])")} && ${redBorder("input[name=onHand]")}` }],
  });
  return journeys;
}
