import type { MetadataRoute } from "next";
import { routes } from "@/content/routes";
import { site } from "@/content/site";
import type { RouteKey } from "@/types/content";

/** Public, live pages for search engines (D-162). Private and per-customer pages are left out (see robots.ts). */
const publicPages: readonly { key: RouteKey; priority: number }[] = [
  { key: "home", priority: 1 },
  { key: "shop", priority: 0.9 },
  { key: "product750ml", priority: 0.8 },
  { key: "product15l", priority: 0.8 },
  { key: "productCartons", priority: 0.8 },
  { key: "wholesale", priority: 0.7 },
  { key: "quality", priority: 0.7 },
  { key: "ourStory", priority: 0.6 },
  { key: "customLabels", priority: 0.6 },
  { key: "franchise", priority: 0.5 },
  { key: "insurance", priority: 0.5 },
  { key: "export", priority: 0.6 },
  { key: "partnerWithUs", priority: 0.5 },
  { key: "contact", priority: 0.6 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return publicPages
    .filter(({ key }) => routes[key].status === "live")
    .map(({ key, priority }) => ({ url: `${site.url}${routes[key].path === "/" ? "" : routes[key].path}`, priority }));
}
