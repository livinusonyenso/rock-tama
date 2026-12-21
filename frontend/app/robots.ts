import type { MetadataRoute } from "next";
import { site } from "@/content/site";

/**
 * robots.txt (D-162). Search engines may crawl the public pages only on a production build
 * (DEPLOY_MODE=production at build time, the same switch that removes the noindex header in next.config.ts).
 * Account, admin, driver, checkout, order and receipt pages are private or per-customer, so they stay out.
 */
export default function robots(): MetadataRoute.Robots {
  if (process.env.DEPLOY_MODE !== "production") return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/account", "/admin", "/driver", "/checkout", "/orders", "/receipts", "/api/", "/auth/"],
    },
    sitemap: `${site.url}/sitemap.xml`,
    host: site.url,
  };
}
