import type { IconName } from "@/types/content";

/**
 * Admin navigation and copy (D-128 design, live data D-148). Every item is a real page (My purchases is the shop's own history page, D-154). `badge` names a
 * live count the sidebar shows (items waiting for a person). `children` are filtered views of the parent page.
 */
export type AdminBadge = "orders" | "users";
export type AdminNavItem = { label: string; icon: IconName; href: string; badge?: AdminBadge; children?: readonly { label: string; href: string }[] };

export const adminNav: readonly AdminNavItem[] = [
  { label: "Dashboard", icon: "house", href: "/admin" },
  { label: "Orders", icon: "shopping-cart", href: "/admin/orders", badge: "orders" },
  { label: "Payments", icon: "credit-card", href: "/admin/payments" },
  { label: "Logistics", icon: "truck", href: "/admin/logistics" },
  {
    label: "Users", icon: "users", href: "/admin/users", badge: "users",
    children: [
      { label: "Customers", href: "/admin/users?role=customer" },
      { label: "Wholesalers", href: "/admin/users?role=distributor" },
      { label: "Drivers", href: "/admin/users?role=driver" },
    ],
  },
  { label: "Finance", icon: "chart-column", href: "/admin/finance" },
  { label: "Settings", icon: "settings", href: "/admin/settings" },
  // D-154: orders the admin bought while signed in (the shop's own order history page, outside the console).
  { label: "My purchases", icon: "shopping-cart", href: "/orders" },
];

export const adminCopy = {
  portal: "Admin portal",
  welcome: "Welcome back,",
  title: "Rock Tama Admin",
  subtitle: "Manage sales, orders, inventory and wholesale for Rock Tama Natural Spring Water.",
  search: "Find an order, receipt or payment reference",
  unavailable: "The admin console needs the order system. Set COMMERCE_API=enabled and API_URL, then sign in with an admin account.",
} as const;

/** Orders by channel: who placed the order (D-148). Validated D-128 palette; identity is never colour alone. */
export const adminChannels = {
  customer: { label: "Customer accounts", color: "#0f7d4a" },
  guest: { label: "Guest checkout", color: "#4b84e0" },
  distributor: { label: "Wholesale (distributors)", color: "#cf8a10" },
} as const;

/** Product pictures for the dashboard's top-selling list, by API product id (existing catalogue images). */
export const adminProductImages: Partial<Record<string, string>> = {
  "750-single": "/images/products/750ml-glass-bottle.webp",
  "750-pack12": "/images/products/carton-packs.webp",
  "1500-single": "/images/products/1-5l-bottle.webp",
  "1500-carton": "/images/products/carton-closed-front.webp",
};
