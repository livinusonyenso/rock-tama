import type { HomeSection, HomeSectionId, RouteDefinition, RouteKey } from "@/types/content";

/**
 * Route plan and current availability (D-015, D-026).
 * When a page ships, change its status to "live" in the same commit.
 * Use `resolveHref` from `@/lib/navigation` to turn a key into a link.
 */
export const routes: Record<RouteKey, RouteDefinition> = {
  home: { status: "live", path: "/" },
  shop: { status: "live", path: "/shop" }, // F2
  product750ml: { status: "live", path: "/shop/750ml-glass-bottle" }, // F2
  product15l: { status: "live", path: "/shop/1-5l-bottle" }, // F2
  productCartons: { status: "live", path: "/shop/carton-packs" }, // F2
  customLabels: { status: "live", path: "/custom-labels" },
  wholesale: { status: "live", path: "/wholesale" }, // F1: working enquiry flow
  franchise: { status: "live", path: "/franchise" },
  insurance: { status: "live", path: "/insurance" }, // D-164: insure your goods + insurer advertising enquiries
  export: { status: "live", path: "/export" }, // D-165: export enquiries + NEPC exporter registration
  partnerWithUs: { status: "live", path: "/partner-with-us" }, // D-165: overview behind the "Partner With Us" dropdown
  ourStory: { status: "live", path: "/our-story" }, // D-140: own page (was the /#origin homepage anchor)
  quality: { status: "live", path: "/quality" }, // D-140: own page (was the /#quality homepage anchor)
  contact: { status: "live", path: "/contact" }, // D-111: WhatsApp + email (placeholders until supplied)
  search: { status: "planned", path: "/search" },
  account: { status: "live", path: "/account" },
  accountDashboard: { status: "live", path: "/account/dashboard" }, // distributor dashboard and customer redirect
  accountDashboardOverview: { status: "live", path: "/account/dashboard/overview" },
  accountDashboardOrders: { status: "live", path: "/account/dashboard/orders" },
  accountDashboardProfile: { status: "live", path: "/account/dashboard/profile" },
  accountDashboardSupport: { status: "live", path: "/account/dashboard/support" },
  accountDashboardStock: { status: "live", path: "/account/dashboard/stock" }, // D-145: distributor stock (commerce API)
  accountDashboardBusiness: { status: "live", path: "/account/dashboard/business" }, // D-145: distributor business profile
  driverDashboard: { status: "live", path: "/driver" }, // D-137
  driverDeliveries: { status: "live", path: "/driver/deliveries" },
  driverProfile: { status: "live", path: "/driver/profile" },
  driverSupport: { status: "live", path: "/driver/support" },
  admin: { status: "live", path: "/admin" },
  deliveryReturns: { status: "planned", path: "/delivery-returns" },
  faqs: { status: "planned", path: "/faqs" },
  terms: { status: "planned", path: "/terms" },
  privacy: { status: "planned", path: "/privacy" },
  checkout: { status: "live", path: "/checkout" }, // D-121: the cart and checkout are one page; /cart redirects here
  orders: { status: "live", path: "/orders" }, // D-144: /orders/<number> tracking + payment (commerce API)
  receipts: { status: "live", path: "/receipts" }, // D-144: /receipts/<number> view, PDF, PNG, WhatsApp share
};

/**
 * Homepage sections usable as interim anchors. Mark a section built only in the
 * change that renders it with the matching id (e.g. <section id="products">).
 */
export const homeSections: Record<HomeSectionId, HomeSection> = {
  products: { built: true }, // §5 Our Products (id="products" on the homepage)
  origin: { built: true }, // §6 Our Origin
  quality: { built: true }, // §7
  wholesale: { built: true }, // §8
};
