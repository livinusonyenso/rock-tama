/**
 * Email wording for outbox notifications (D-143, D-149). renderEmail() turns a notification row into a plain-text
 * email. Events with a template get full wording; every other event keeps the short generic form. To add a
 * channel later (SMS, WhatsApp), give it its own renderer next to this one; the outbox rows stay the same.
 */

const subjects = {
  "account.welcome": "Welcome",
  "order.received": "We received your order",
  "order.status": "Your order status changed",
  "order.assigned": "New order to deliver",
  "order.distributor_assigned": "Your distributor has been assigned",
  "order.assignment_failed": "Paid order needs a distributor",
  "payment.success": "Payment confirmed: your receipt",
  "payment.failed": "Payment was not completed",
  "delivery.assigned": "New delivery assigned",
  "delivery.no_driver": "Order waiting for a driver",
  "delivery.code_reset": "Your new delivery code",
  "order.paid": "New paid order",
  "order.delivered": "Order delivered",
  "stock.low": "Low stock alert",
  "refund.required": "Refund required",
  "payment.review": "Payment needs review",
  "payment.transfer_submitted": "Bank transfer to verify",
};

const PROBLEMS = {
  distributor_missing: "the distributor account no longer exists",
  distributor_not_approved: "the distributor account is not approved (suspended or rejected)",
  distributor_paused: "the distributor has paused new orders",
};

const TEST_LINE = "TEST PAYMENT: no money was charged. Do not deliver.";

const deliveryLines = (delivery = {}) => [
  `Address: ${[delivery.address, delivery.city, delivery.state].filter(Boolean).join(", ")}`,
  ...(delivery.notes ? [`Delivery notes: ${delivery.notes}`] : []),
];

const ROLE_NAMES = { driver: "delivery driver", distributor: "distributor" };

// D-157: sent once when an account is created. Drivers and distributors start pending until an admin approves them.
function welcome(p) {
  const site = p.siteUrl ?? "";
  const greeting = p.name ? `Hello ${p.name},` : "Hello,";
  const body = p.role === "customer" || p.status === "approved"
    ? [
      "Welcome to ROCK-TAMA Natural Spring Water. Your account is ready.",
      "",
      "Sign in when you shop and your name, email and phone are filled in for you at checkout, and your orders are kept in one place.",
      "",
      `Shop: ${site}/shop`,
      `Your orders: ${site}/orders`,
    ]
    : [
      `Thank you for registering with ROCK-TAMA as a ${ROLE_NAMES[p.role] ?? "partner"}.`,
      "",
      "Our team is reviewing your details. We will contact you when your account is approved; until then you can sign in to see its status.",
      "",
      `Sign in: ${site}/account/login`,
    ];
  return [
    greeting,
    "",
    ...body,
    "",
    `If you did not create this account, please contact us: ${site}/contact`,
  ];
}

const templates = {
  "account.welcome": welcome,
  "order.assigned": (p) => [
    ...(p.test ? [TEST_LINE, ""] : []),
    "You have a new paid order to deliver.",
    "",
    `Order reference: ${p.orderNumber}`,
    "",
    "Items:",
    ...(p.items ?? []).map((item) => `- ${item.quantity} x ${item.name} (${item.detail})`),
    "",
    "Deliver to:",
    ...deliveryLines(p.delivery),
    `Customer: ${p.customer?.name ?? ""}, ${p.customer?.phone ?? ""}`,
    "",
    "Open your ROCK-TAMA distributor dashboard to accept the order and arrange the delivery.",
  ],
  "order.distributor_assigned": (p) => [
    ...(p.test ? [TEST_LINE, ""] : []),
    "Your payment is confirmed and a distributor has been assigned to your order.",
    "",
    `Order reference: ${p.orderNumber}`,
    `Order status: ${p.label ?? p.status}`,
    "",
    `Distributor: ${p.distributor?.businessName ?? "ROCK-TAMA distributor"}`,
    p.distributor?.phone ? `Distributor phone: ${p.distributor.phone}` : "Your distributor will contact you to arrange delivery.",
    "",
    "Delivery:",
    ...deliveryLines(p.delivery),
    "",
    "You can follow your order on the ROCK-TAMA website with your order reference.",
  ],
  "order.assignment_failed": (p) => [
    "A paid order could not be confirmed with its distributor and is waiting in the admin console.",
    "",
    `Order reference: ${p.orderNumber}`,
    `Distributor: ${p.businessName ?? "unknown"}`,
    `Reason: ${PROBLEMS[p.problem] ?? p.problem}`,
    "",
    "The order stays paid and has not been sent for delivery. Resolve it or cancel and refund it.",
  ],
};

function generic(event, payload) {
  const lines = [subjects[event] ?? event];
  if (payload.orderNumber) lines.push(`Order: ${payload.orderNumber}`);
  if (payload.label) lines.push(`Status: ${payload.label}`);
  if (payload.receiptNumber) lines.push(`Receipt: ${payload.receiptNumber}`);
  if (payload.test) lines.push("TEST PAYMENT: no money was charged.");
  return lines;
}

export function renderEmail(notification) {
  const payload = notification.payload ?? {};
  const lines = templates[notification.event]?.(payload) ?? generic(notification.event, payload);
  return {
    subject: `ROCK-TAMA: ${subjects[notification.event] ?? "Update"}${payload.test ? " (TEST)" : ""}`,
    text: lines.join("\n"),
  };
}
