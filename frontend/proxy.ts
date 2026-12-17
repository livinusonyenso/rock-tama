import { NextResponse, type NextRequest } from "next/server";
import { listedProducts } from "@/content/products";

const knownProducts = new Set(listedProducts.map((product) => product.slug));

/**
 * 1. Admin protection (D-148): /admin needs an account session (HTTP redirect to /account/login before any admin
 *    HTML is sent). The pages confirm the admin role with the API, which checks it again on every call. The old
 *    demo sign-in address /auth/admin now leads to the same sign-in page.
 * 2. Real 404 status for unknown /wholesale/<product> and /shop/<slug> URLs. With Cache Components, notFound()
 *    inside the page runs after the static shell has started a 200 response, so the check happens here, before
 *    streaming. Unknown slugs are rewritten to a path with no route (served as the 404 page).
 */
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/auth/admin") return NextResponse.redirect(new URL("/account/login", request.url));
  if (path === "/admin" || path.startsWith("/admin/")) {
    // Without the order API, /admin itself explains that the console is unavailable (no session to check).
    if (process.env.COMMERCE_API !== "enabled") return path === "/admin" ? NextResponse.next() : NextResponse.redirect(new URL("/admin", request.url));
    // Cookie names as in lib/server/api.ts SESSION_COOKIE_NAMES (not imported: that module is server-only).
    const session = ["__Host-rocktama_session", "rocktama_session"].some((name) => request.cookies.has(name));
    return session ? NextResponse.next() : NextResponse.redirect(new URL("/account/login", request.url));
  }
  const slug = path.split("/")[2];
  if (slug && !knownProducts.has(slug)) {
    return NextResponse.rewrite(new URL("/_unknown-product", request.url));
  }
}

export const config = {
  matcher: ["/wholesale/:product", "/shop/:slug", "/admin", "/admin/:path*", "/auth/admin"],
};
