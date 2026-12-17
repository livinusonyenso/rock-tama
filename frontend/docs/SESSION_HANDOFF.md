# Session Handoff

**Assignment emails (D-149), 2026-12-17:** after a verified payment the distributor and customer each get one assignment email (`backend/src/commerce/assignment.mjs`, wording in `email-templates.mjs`); if the distributor is suspended or paused the order stays `paid`, is flagged for review and admins are emailed. Migration 008 adds `sent_at`/`provider_message_id`; `GET /api/v1/admin/notifications` lists email status (API only, no console page yet). Real sending needs `NOTIFY_LIVE=enabled`, `RESEND_API_KEY`, `NOTIFY_EMAIL_FROM`. Next options: an admin console page for email status, and reassigning a paid order to another distributor. Local note: port 4000 was taken by another project's API (trivoy) earlier today; the frontend then shows "order could not be placed".

**One admin (D-148), 2026-12-11:** `/admin` is the D-128 design on live API data (`GET /api/v1/admin/dashboard`); sign in at `/account/login` as `admin.demo@example.test`. The demo admin (`/auth/admin`, sample data, `ADMIN_*` env) is gone; `/auth/admin` redirects to the account sign-in. Needs `COMMERCE_API=enabled` (still missing from local `frontend/.env.local`); without it `/admin` says the console is unavailable. Rebuild the API container after backend changes.

**QA 2026-12-10:** backend 37/37 + 46/46, commerce journeys 232/232, lint/tsc/build clean. Browser journeys leave queued orders in the shared local DB; cancel them via the admin API before `npm run test:compose` or the no-driver step fails.

**Admin console (D-147), 2026-12-10:** with `COMMERCE_API=enabled`, `admin.demo@example.test` (created locally with `backend/src/create-admin.mjs`, see README) signs in at `/account/login` and gets the live `/admin` console; the D-128 demo admin is unchanged. Every console page calls `connection()` (otherwise prerendered with a baked-in redirect). Next: final QA and report.

**Driver dashboard (D-146), 2026-12-10:** `/driver` live availability and deliveries; `/driver/deliveries/<number>` start pickup → depart → customer code. Action buttons stay disabled until hydration (`lib/hydrated.ts`): a pre-hydration Server Action POST under PPR renders a blank page. Local rate limits (orders 30/h, registrations 10/window) trip on repeated full test runs; clear `auth.rate_limits` in the **local** DB only. Next: admin console.

**Distributor dashboard (D-145), 2026-12-10:** with `COMMERCE_API=enabled`, approved distributors manage orders (`/account/dashboard/orders`), stock and business profile on the API. Journeys `commerce-distributor-*` in `scripts/commerce-check.config.mjs` (log in as the README demo distributor). Next: driver dashboard, then admin console.

**Commerce storefront (D-144), 2026-12-10:** with `COMMERCE_API=enabled` + `API_URL`, checkout creates real API orders; `/orders/<number>` tracks/pays/cancels; `/receipts/<number>` gives PDF/PNG/WhatsApp. Local data: `node backend/scripts/seed-local-commerce.mjs`. Journeys: `scripts/commerce-check.config.mjs`. Next: distributor, driver and admin dashboards on the API (pages still show sample data).

**Commerce backend (D-143), 2026-12-10:** branch `feat/commerce-platform`. Migration 007 adds the `commerce` schema; `/api/v1` now serves storefront, `/me`, `/distributor`, `/driver` and `/admin` routes when `COMMERCE_TOKEN_SECRET` is set (local `.env.docker` has one). Reference: `docs/COMMERCE_PLATFORM.md`. Tests: `npm test` and `npm run test:compose` in `backend/`. Next: connect Next.js (generic gateway for `/api/v1/*`, checkout on `POST /orders`, tracking, four dashboards, admin console, receipt PDF/PNG from the API). Owner inputs needed: delivery fees, commission, bank details, Paystack test key, email provider.

**Certificates (D-142), 2026-12-10:** homepage `CertificatesSection` shows NAFDAC 01-3901L + two lab Certificates of Analysis from `content/certificates.ts`, gated by verified claims and expiry (`canShowCertificateDocument`). Only redacted image-only copies are public; regenerate with `node scripts/prepare-certificates.mjs` from git-ignored originals in `frontend/certificate/`. Pending: owner visual review; decide which existing lab claims the reports support.

**Account roles (D-137), 2026-11-24:** registration is step-by-step on phones (D-139); nav routes to pages only, with new `/our-story` and `/quality` (D-140), each with a page header and closing panel (D-141). step 1 (backend roles, migration 005) and step 2 (registration picker, role routing, `/driver` and customer dashboards) done and committed; not deployed. Deploy the API (with migration 005) before or together with the web image. Next: `/admin` on Express admin sessions, then step 3 (mock order-to-driver assignment).

_Last updated: 2026-11-20 (DevOps Phase D2 preflight)_

**D2 (D-136):** EC2 staging is prepared but **not created**. `deploy/build-release.sh <registry>` builds four arm64 images tagged with the full SHA. `deploy/compose.staging.yml` and `deploy/ec2/*.sh` run on the instance; `deploy/smoke-staging.mjs` verifies from the Mac. Follow `docs/AWS_STAGING_RUNBOOK.md` steps D2-1 to D2-10, each with owner approval. The account is on the AWS Free plan ($100 credits, expiry 2027-05-18).

**D1 rehearsal (D-135):** `./deploy/d1.sh init`, then `./deploy/d1.sh --profile frontend up -d --wait`, then `./deploy/d1.sh ca`. This starts a separate `rocktama-d1` project: HTTPS on `https://api.rocktama.localhost:8443` and `https://shop.rocktama.localhost:8443` with a local CA, PostgreSQL private, secrets in git-ignored `.d1/`. Verify with `node deploy/verify-d1.mjs` and `node deploy/verify-d1-browser.mjs`. It never touches the development project. D2 (AWS) needs owner approval stage by stage.

**Backend (D-130–D-134):** Express API in `backend/` with Compose PostgreSQL. Start with `docker compose --env-file .env.docker -f compose.yml -f compose.db.yml -f compose.migrate.yml up --build -d --wait` (db → db-bootstrap → migrate → api). The API connects as `rocktama_api` (no DDL), migrations run as `rocktama_migrator`, and `rocktama_app` is the superuser for bootstrap only. Tests: `npm test` (unit) and `npm run test:compose` (real PostgreSQL, reads `.env.docker`) in `backend/`. Routes: `/health`, `/health/ready` and C2 `/api/v1/auth/{register,login,logout,me}` (see `BACKEND_AUTHENTICATION.md`). Registration returns an identical 202 for new and existing emails and creates pending distributors only. Login limits count failures only; `TRUST_PROXY` is an explicit allow-list, empty locally. Approved-distributor routes must use `requireSession` + `requireApprovedDistributor` (`backend/src/auth/access.mjs`). Demo distributor/admin sign-ins fail closed (`frontend/lib/demo-auth.ts`): production servers need `DEMO_AUTH=enabled`, never with `DEPLOY_MODE=production`. C3B: the Next.js login and registration forms use the same-origin gateway `/api/v1/auth/*` (`lib/server/auth-gateway.ts`, server-only `API_URL`; set `API_URL=http://127.0.0.1:4000` in `frontend/.env.local` for `next dev`). The dashboard reads the real account via `lib/server/api.ts` `currentAccount()` and shows a pending-review state. Registration fields phone, location and consent are stored (migration 004). The demo dashboard remains behind a separate button where `DEMO_AUTH` allows it. Checkout prefill still uses the demo session. Never run `down --volumes`.

**Admin (D-128, superseded by D-148):** the demo admin login and sample data were removed on 2026-12-11; see "One admin (D-148)" above.

**One shop UI (D-125):** `/shop` and `/shop/[slug]` render `components/shop/ShopStorefront.tsx`; product URLs preselect their pack.

**Payment page (D-124):** `/checkout` (details) → `/checkout/pay` (card via Paystack, or bank transfer with transaction ID/receipt → `/checkout/transfer`, awaiting confirmation). Pending order in a signed httpOnly cookie. Bank details are demo placeholders in `content/payment.ts`.

**Always pay (D-123):** shop orders must be paid online (no order-request path); unpriced packs hidden until priced (`content/commerce.ts`); custom labels are the only on-request orders.

**Payments (D-122):** checkout → Pay now via Paystack (`PAYSTACK_SECRET_KEY`), verified server-side + webhook; without a key a labelled test gateway is used (staging only). `lib/server/payments/`, `/api/payments/paystack/{callback,webhook}`, `/checkout/pay/test`, `/checkout/complete`.

**Cart/checkout (D-121):** `/checkout` is the one cart page (cart icon + Buy now go there; `/cart` 308-redirects). Product page: Add to cart + Buy now; no-JS keeps Request order.

**Shop selection (D-119):** each pack has its own quantity stepper; selections combine packs and sizes, with a live summary; Add to cart / Request order act on the whole selection.

**Shop imagery (D-118):** Pack of 24 × 750 ml (price on request) added; carton gallery shows only 12 × 1.5 L carton views (+ labelled alternative design).

**Contact / testimonials / socials (D-111, homepage Contact D-117):** `/contact` live and the same cards on the homepage (last section) (WhatsApp + email placeholders, actions inactive until real values in `content/contact.ts`); sample testimonials on the homepage (labelled; 6 in a scroll-snap slider with autoplay, no visible controls, D-112/D-113); footer social icons with `#`. All listed in `content/launch.ts` and launch-blocked.

**Quality & Safety (D-108):** restyled to the owner's supplied image; `WaterBand` wraps Quality + supply banner in `app/page.tsx` with the owner's spring artwork (layered from `xl`, softened below).

**Vercel (D-097):** production builds succeed only with the Vercel env var `DEPLOY_MODE=staging` (noindex, guards warn) until Resend is configured and claims are verified; remove it for launch.

**Where we are:** All nine homepage sections are now present. Owner authorised combined §7–§9 implementation (D-095): QualitySection + WholesaleBanner + shared SiteFooter. `docs/verification/home-7-9-completion/REPORT.md` contains current results/screenshots and limitations. Existing shop, product pages, carousel and enquiry flow retained. No new push/deployment; earlier push ended at `32e826d`. Visual baselines (including §5/§6 and new sections) are not approved by the build instruction. Default Turbopack worker restriction remains; diagnostic styled Webpack used, config restored.

**Code so far:**
- `app/globals.css`: design tokens (source of truth `docs/DESIGN_SYSTEM.md`)
- `app/layout.tsx`: fonts; metadata from `content/site.ts`
- `types/content.ts`: content types
- `content/routes.ts`: route plan + `live`/`planned` status + `homeSections.built` flags
- `content/site.ts`: brand ROCK-TAMA, logo refs (placeholders, `available: false`), interim announcement wording
- `content/navigation.ts`: `mainNav` (Shop dropdown), `headerActions`, "Coming soon" copy
- `lib/navigation.ts`: `resolveHref(key)` → valid href or `null`
- `components/ui/Container.tsx` (`content` 1200 / `wide` 1320), `components/icons/Icon.tsx` (IconName → lucide-react 1.73.0), `components/layout/AnnouncementBar.tsx` (Server; priority-based visibility; wraps only under enlarged text)
- `scripts/visual-check.mjs` + `.config.mjs`: `npm run verify:visual` (run after every UI task; baselines in `docs/verification/baselines/`, update only with `--approve` after owner acceptance)
- `components/layout/SiteHeader.tsx` (Server, `cartCount` prop) + `components/layout/NavLink.tsx` (Client; link or pending text via `resolveHref` output); `focus-ring` utility in `globals.css`
- `components/layout/MobileNav.tsx` (Client, native `<dialog>`) + `MobileNavPanel.tsx` (Server children); `resolveNavItem` (with the temporary Shop guard) in `lib/navigation.ts`; `focus-ring-dark`
- M2.7: `--container-wide` 90rem, fluid `--spacing-header-inset` / `--spacing-bar-inset` (D-064), `components/icons/GlobeFilled.tsx` (MIT notice inside)
- M3: `components/home/HeroSection.tsx`, `HeroWaves.tsx`, `components/ui/ButtonLink.tsx`, `MediaFrame.tsx`, `content/hero.ts`; entrance animation utilities in `globals.css` (ANIMATION_SYSTEM)
- F0/F1: `lib/enquiry.ts`, `lib/server/{env,rate-limit}.ts`, `lib/server/enquiries/{format,deliver}.ts`, `app/wholesale/{page,actions}.ts(x)`, `components/forms/EnquiryForm*.tsx`, `content/{products,wholesale}.ts`, deploy guard in `next.config.ts`
- F2: `app/shop/{page,[slug]/page}.tsx`, `components/layout/ShopMenu.tsx`, `components/home/HeroProductCarousel.tsx`, `components/shop/ShopPageHeader.tsx`, `content/{products,shop}.ts` (catalogue kinds/status), `lib/price.ts`, `resolveNavChildren`/`productHref` in `lib/navigation.ts`
- §5: `components/home/ProductRangeSection.tsx`, `components/ui/{OfferCard,Reveal}.tsx` (ProductCard now adapts to OfferCard), `content/home.ts` (`homeProducts`, Distributor Supply as a `ServiceOffer`), reveal CSS in `globals.css`. Below-the-fold sections reuse `Reveal`; post-navigation checks scope to the visible `<main>` (D-089)
- `components/brand/Logo.tsx`: `variant` header/footer; placeholder until `site.logos.*.available`; no link inside (header adds it via `resolveHref("home")` in M2.4). Swap steps: `docs/ASSET_SPECIFICATIONS.md`

**Rules to remember:** never hard-code internal hrefs; use `resolveHref`. `null` renders as non-interactive text with "Coming soon" (no `#`, no hover, no pointer). Update `content/routes.ts` when a page/section ships. The cart count is a prop (shows 0 now). Announcement wording is interim until services are verified. No unverified claims, no invented URLs, logo placeholders only.

**Animation:** new requirement (D-065). Read `docs/ANIMATION_SYSTEM.md` before planning any visible section; its contents are PROPOSED until the owner approves each storyboard.

**Read next:** `docs/PROGRESS.md` → `docs/DECISIONS.md` (D-058–D-063 newest) → `docs/verification/README.md` (V-log) and `docs/verification/m2.7-after/before-after-1440.png`; verification: `docs/DEVELOPMENT_GUIDELINES.md` → "Visual verification". Visual verification method: `docs/DEVELOPMENT_GUIDELINES.md`.

**Git:** `main`, remote `origin`. Commit after each verified task; **never push without the owner's explicit approval.**

**Current §6 files:** `components/home/OriginSection.tsx`, `components/brand/AfricaMap.tsx`, `homeOrigin` in `content/home.ts`, shared MediaFrame/SectionHeading/IconFeature extensions and map-pin/leaf/layers icons. `origin.built=true`; Our Story and Quality now have their own pages, `/our-story` and `/quality` (D-140). Licensed geometry generator at `scripts/generate-africa-map.py`; exact source and coordinate provenance in ASSET_SPECIFICATIONS.

**Verification recovery:** see `docs/verification/home-6-origin-review/RECOVERY_REPORT.md`. Minimal loopback bind passes escalated but Turbopack worker still EPERM. Plain Webpack output was unstyled and rejected. A temporary Webpack hook using the installed Tailwind loader enabled accurate Chrome checks; `next.config.ts`, package files and default scripts are unchanged. Default Turbopack must still be checked in normal Terminal; commands in report.

**Narrow fixes (D-094):** Origin alone uses `Reveal viewportInset={0}` so final-page indicators cannot remain hidden; default inset stays 10. Compact SectionHeading can wrap long words under 200% text. No changes to normal-size geometry, header, hero/carousel/products or enquiry code. Original `0f8618e` retained; fixes/evidence in new commit `627e42e`.

**Evidence:** final seven-width Origin captures 105/105; inspected reference comparison + mobile/tablet/laptop/desktop. Full visual suite 393 pass / 3 fail: global header overflow at 200% root text (V-013) and intended 320px drawer baseline difference. Header/bar normal comparisons 0.00%. Functional journeys **361/361 dev-file, 40/40 resend-mock, 31/31 unconfigured** on the same diagnostic artifact; map checksum/containment passes. Recovery report has details. §6 visual approval pending; §5 remains provisional (V-011). Source/photo/claim evidence still pending; map denotes approximate town only.

**New source:** `components/home/{QualitySection,WholesaleBanner}.tsx`, `components/layout/SiteFooter.tsx`; `content/footer.ts`, homeQuality/homeSupply and qualityIndicators; `lib/{certification,site-date}.ts`; eight certificate gate checks at `scripts/certification-check.mjs`. IconFeature adds compact/circled variants with previous defaults unchanged. Supply heading uses new 26px token. Footer in root layout; quality/wholesale section flags true; policies remain planned text.

**Current constraints:** 13 unverified claims block production. ISO output disabled with no supplied certificate; requires verified claim + enabled complete current certificate. Newsletter input/button disabled, unknown social URLs omitted; contact/help/policy pages not fabricated. Product/logo/origin imagery still placeholders. `QUALITY_SECTION_BRIEFING.md` and `REMAINING_HOMEPAGE_IMPLEMENTATION.md` record scope/decisions.

**Next:** owner visual feedback and missing official assets/evidence, real newsletter/provider/contact/policy content; M8 broader audit. No additional homepage section remains to build. Do not promote baselines, push or deploy unless separately requested. Preserve existing commits and section defaults; do not bypass environment restrictions by weakening security or claims guards.

**Completion results:** lint/tsc/styled Webpack pass; 8 certificate cases pass; guard rejects 13 claims. Full initial browser run 777 pass/4 known failures, final focused 200 pass/2 existing global header failures; new-section own reflow passes. Mock 40/40, unconfigured 31/31. Current captures/reference sheets at `home-7-9-completion`; all visual approval remains pending.

**Latest image task (D-098/D-099):** Five live supplied images are centralized in `content/media.ts` and served from public/images/products, services, origin. Shared catalogue consumers update together; no duplicate hero file. Nine originals in docs/assets/source/storefront, four prepared future/custom files internal only. Reproduce with `node scripts/prepare-storefront-images.mjs`; manifest/README in docs/assets. Preserve unconfirmed catalogue status, logo placeholders, stage config D-097 and claim rules. Origin art is an illustration, not verified site photography. Product grid two columns below 1400px prevents button overflow; wide-desktop reference layout unchanged. Results/screenshots: `docs/verification/storefront-images/REPORT.md`. No push/deployment or baseline promotion.

**Image results:** lint/tsc + styled diagnostic Webpack build pass; all 9 source/output hashes/dimensions/alpha/location checks pass. Initial carousel/no-JS/enquiry run 307/307, final 7-width image/card containment run 283/283. Full screenshots and source-reference comparisons in `docs/verification/storefront-images/`. Existing staging opt-in D-097 preserved; no push/deployment.

Final homepage column-count/containment verification after rem breakpoint correction: **175/175**, all seven widths; 1440 is four columns, 1024–1366 two, mobile one. Final captures refreshed in storefront-images; prior cross-page 283/283 and carousel/enquiry 307/307 results retained separately.

**Latest deployment change (D-100):** Incomplete deployments automatically stage with warnings/noindex when DEPLOY_MODE is unset. `staging` explicitly stages; `production` explicitly enforces strict delivery + evidence checks. Leave unset/staging for current preview. No credentials/evidence statuses or enquiry runtime changed. Six configuration tests pass and diagnostic Webpack production build succeeds with missing settings; local worker restriction means default Turbopack is not claimed verified. Report: `docs/verification/deployment-auto-staging/REPORT.md`. No push/deploy in this task.

**Latest D-101 — proposed logos/hero integration:** horizontal header artwork (48px mobile/64px wide desktop), stacked footer on ivory backing, static decorative water hero with responsive cover/forest overlay minimum alpha .84. Shared Logo/site.logos and content/media reused; carousel/CTAs/copy/entrance untouched. Three originals in docs/assets/source/branding, live WebPs in public/images/brand and hero, manifest+reproduction script. Dark logo requires true light variant to sit directly on green; no filters. Evidence/commands/remaining differences in docs/verification/hero-brand-integration/REVIEW.md. Final default CSS rebuild worker EPERM remains; styled Webpack diagnostic passes and config restored. Screenshot/branding approval pending, §5/§6 untouched. No push/deploy.

D-101 final results: lint/TypeScript and styled diagnostic Webpack PASS; visual170pass/6 expected placeholder-header baseline differences; functional403/403 dev-file,40/40 mocked delivery,31/31 unconfigured. Contrast≥4.77:1 for gold,9.11:1 off-white under conservative brightest-source test. Final source hashes/dimensions/alpha validated. All comparison screenshots remain pending owner review.

**Latest D-102:** owner requested full five-slide hero (supersedes older three-product controls). HeroCarousel client state/timers/gestures + Server HeroSection slots and typed hero-slides data; static waterfall-bg.webp, five contain alpha bottles in public/images/hero. User explicitly authorised generating missing memorial/coronation; originals/provenance archived, concepts pending approval. /custom-labels?occasion=wedding|memorial|coronation reuses existing enquiry action with safe editable defaultMessage, existing catalogue options/credentials/error handling unchanged. Header/nav/other sections unchanged. Guide: HERO_CAROUSEL_GUIDE.md; evidence: verification/hero-five-slides/REVIEW.md. Diagnostic Webpack15routes pass, config restored; default fails environment fonts/worker bind. Final six-width104checks pass; full journeys/provider results in review. Headless focus emulation is required to exercise actual browser focus events; harness swipe uses real CDP touch. No baseline promotion, push or deploy.

D-102 final verification: full functional507/507; final responsive/contrast/focus/real-touch104/104; full-height five-slide captures78/78; Resend mock40/40 and unconfigured31/31. All five distinct alpha images and original hashes checked; no placeholders remain. Screenshots and generated concepts await owner/client review.

D-103 latest: owner asked to remove hero control strip. Now hidden by default; keyboard-focus-only absolute overlay retains accessible pause/navigation, no row/geometry shift. Autoplay/swipe retained. Evidence: verification/hero-controls-hidden/REVIEW.md. No push/deploy.

D-104 latest:750ml hero uses supplied image copy6 (ROCK-TAMA main wordmark, no AFRICA), served as bottle-750ml-rock-tama.webp; source archived, manifest/generator updated. Current1.5L artwork still needs matching ROCK-TAMA-only label. No carousel/layout/catalogue change, no push/deploy. Evidence: verification/hero-rock-tama-bottle/REVIEW.md.

D-105 latest: hero advances every4seconds, with450ms copy/bottle transitions. Replaces earlier6s/600ms timing; pause/swipe/reduced motion unchanged.

D-106 latest: slide copy now switches visibility with no fade/rise; only bottle transitions animate on changes. Initial intro entrance retained, grid height stable,4s autoplay/450ms bottle unchanged. Evidence: verification/hero-image-only-motion/REVIEW.md.

D-107 latest: all four homepage range cards now have image-only variants from content/media.ts. New closed carton and pallet sources preserved in docs/assets/source/range-variants; optimized public/images/products derivatives and manifest/generator.750ml original glass + newer750ml packaging concept included only after owner selected option2; fixed note, title/SKU/destination unchanged.1.5L reuses matching hero source; carton/distributor use new relevant assets. Shared OfferCard/ProductCard optional mediaVariants/mediaNotice keep other-page defaults static. MediaCarousel handles4s/450ms, decode, hover/focus/visibility pause, real swipe, reduced motion/no-JS and cleanup. New data-claims marks printed pending evidence;15claims now unverified including two pictured pack configurations. Evidence: verification/range-image-variants/REVIEW.md. No push/deploy or baseline promotion.

D-107 source update: owner added6more carton views and2more warehouse views, and replaced image copy.png while implementation was active. All10final packaging sources archived/optimized; prior studio source retained. Final galleries2/2/8/4images(total16), with all carton/warehouse versions available and fixed card content.

D-107 complete: final layout80/80, regression69/69 and final smoke13/13; all16images decode with stable copy/geometry. Main208passing checks plus6test-predicate failures corrected in final layout run, transparently retained. Lint/TypeScript/diagnostic Webpack and6mode cases pass; source hashes/dimensions/alpha checked. Review screenshots in range-image-variants/sections; approval pending, no push/deploy.

D-108: Distributor Supply gallery uses a larger4:3 frame; warehouse photos fill it with cover fit and bottom-centred focal point, keeping the pallet prominent instead of small square letterboxing. Other product media retain contain; original transparent distributor artwork remains contain.

D-109 latest: wholesale hero uses actual saved warehouse-hero..png via optimized warehouse-hero.webp; content/wholesale.ts hero.background is the source config. Scoped wholesale-hero.module.css matches new mockup with left forest shade, bright right pallets, gold rules and fluid desktop spacing. Existing CTAs/enquiry intact; source archive/manifest/preparation script and83/83browser evidence in wholesale-warehouse-background. No push/deploy or visual approval. Unrelated homepage work excluded from this commit.

D-110 latest: wholesale overlay is#052b20 with99/98/94%opacity through0/35/52%desktop width, fading to62%at65%,28%at80%,22%right; mobile94%solid. Prior fade weakened inside copy; new contrast-glyph test passes66/66at six widths, min6.33:1. Layout/image/actions unchanged. Evidence: wholesale-overlay-refinement. No push/deploy or visual approval.


D-114 shop: reference layout + approved draft prices, no paid checkout. Gallery and /cart share typed commerce data; useBasket persists IDs/quantities, quote conversion handles packs/cartons/mixed units. Final170 browser +40 mock +31 unconfigured checks pass. Default Turbopack remains environment restricted; diagnostic Webpack restored config. Review screenshots: verification/shop-reference-final/sections/shop-reference-{small,mobile,tablet,laptop,large,desktop}.png. All visual approval pending. Guide: SHOP_REFERENCE_IMPLEMENTATION.md.


D-115 latest: next.config.ts Tailwind rule MUST target globals.css, not *.css with as:*.css: wildcard removes CSS Module mappings in Turbopack and makes shop fill images viewport-sized. Actual dev route six-width78checks pass; diagnostic Webpack pass. New computed-style/image-bounds regression prevents recurrence. See verification/shop-route-css-fix/REVIEW.md. Separate deployment-config script has stale2-warning expectation (actual3 after launch placeholders), unrelated to this fix.


D-116: shop pack-of-12 selection now has its own gallery key and uses existing /images/products/carton-packs.webp (printed12×750ml), rather than sharing the single-bottle gallery through its catalogue SKU. Gallery remounts on presentation key so stale thumbnail selection resets. Carton retains separate gallery. Pricing, SKU and quotation conversion unchanged. Lint/types pass; mobile/desktop gallery, pack-image and option journeys26/26. Evidence: docs/verification/shop-pack-image. Screenshots remain provisional; no push/deploy.


Latest D-119/D-120: testimonials now CSS continuous left-to-right loop (72s for6cards), two equal groups, hover/focus/hidden pause, direct interaction stops, reduced-motion/no-JS single scrollable list, keyboard-only Pause/Resume. Final60checks pass. Checkout /checkout uses persistent basket, controlled contact/address fields, quantity editing and server-validated enquiry delivery; no paid checkout. Existing prices draft; delivery TBD, unknown items on request.69functional+7unconfigured pass. See CHECKOUT_IMPLEMENTATION.md and verification/testimonials-continuous/REVIEW.md. Checkout full-page captures in verification/checkout-layout. No push/deploy or visual approval.


D-127 latest: owner explicitly wants UI first; auth backend will be their Node.js/Express API. Account icon/mobile menu route now live; /account→/account/login, /account/register. Shared AccountShell server/DistributorAuthForm client. No auth server actions, provider dependencies, sessions or env vars retained; submit disabled/prevented, controlled fields stay in memory only. Do not enable login or claim accounts exist before Express integration.150/150 browserchecks, lint/types/diagnostic Webpack pass. Guide DISTRIBUTOR_ACCOUNT_UI.md and verification/distributor-account. Initial cached-route test mismatch documented. Screenshots provisional; no push/deploy.


Latest distributor demo: owner superseded disabled login with temporary any-email/password dashboard access. /account/login→/account/dashboard; /account routes according to demo cookie. lib/account/demo.ts and demo-actions.ts isolate preview state; only email sent, no password persistence,8h httpOnly cookie, no actual auth/roles. DEPLOY_MODE=production rejects demo. Registration remains pending Express API. Dashboard data clearly sample, basket count real local state.138browserchecks, lint/types/diagnostic Webpack and session checks pass. Evidence verification/distributor-dashboard, guide DISTRIBUTOR_DASHBOARD.md. Do not commit concurrent admin work or raw public/image.png as part of this task.


Latest payment fix: Date.now in token.ts was reached during Next partial prerender. readPendingOrder now awaits connection; TestPayment and PaymentResult do likewise inside their existing Suspense boundaries. Shared signature and expiry checks stay unchanged. Actual dev13checks pass, token boundary/tamper script scripts/payment-token-check.mjs passes, lint/types/diagnostic Webpack pass. Initial test-gateway reproduction retained. See verification/payment-token-runtime/REVIEW.md. Do not remove/cache expiry checks to fix prerender errors.


Latest navbar decision2026-11-18: Search omitted from headerActions until /search works; planned route/icon stays available. Desktop and drawer share data. Keep Wholesale/Contact dedicated; Our Story/Quality are now their own pages (D-140), no nav anchors; no new pages authorised in this cleanup. Menu order retained. Lint/types +82livechecks pass;9old image baselines differ (no automatic approval), screenshots inspected. Evidence verification/navbar-cleanup/REVIEW.md. No push/deploy.


Latest receipt change: receipt.ts builds plaintext/HTML and sends to checkout customer email after verified paid status; complete.ts independently tracks merchant/receipt success and in-flight confirmations. Receipt Idempotency-Key stable per payment, Resend24h protection; no durable outbox yet. Webhook500 triggers retries, payment status stays independent. .data/payment-receipts local previews. User-supplied Paystack test keys only in ignored .env.local; API403 so unverified. Resend credentials/sender missing, real emails not sent. Verifier explicitly blanks PAYSTACK_SECRET_KEY on its managed server to avoid .env.local leaks into tests.19+7 browser checks, logic checks/lint/types/diagnostic build pass. Guide PAYMENT_RECEIPTS.md. No push/deploy.


Latest receipt/prefill: receipt-content.ts shares HTML/text; receipt-pdf.ts creates PDF used in email attachments and POST /api/payments/receipt. Success callback/test action grants signed1h browser proof; endpoint re-verifies payment and serves private/no-store attachment. Checkout identity reader uses current demo email and signed8h profile cookie; first missing details entered once, then editable summary. Schema shared in lib/checkout-details.ts. Logout/new demo login clears profile. No actual account DB/Express integration or card storage.81browserchecks, receipt/profile/access unit checks, PDFKit render/text, lint/types/diagnostic Webpack pass. Guide RECEIPT_DOWNLOAD_AND_CHECKOUT_PREFILL.md. Real Resend config still absent; Paystack403 unverified. No push/deploy.


Latest owner request2026-11-18: guide them through adding Node.js/Express, PostgreSQL, Docker and GitHub Actions. Documentation-only deliverable NODE_EXPRESS_POSTGRES_DOCKER_GITHUB_ACTIONS_GUIDE.md has copyable source/config and commands. Proposed api/ ESM JS package beside current TS Next app; DB private by default, non-superuser app role, one-shot migrations, two Compose configs, standalone frontend and three CI jobs (no deployment).18 complete examples extracted; JS/JSON/shell/YAML checks and base/dev Compose parsing pass using synthetic /tmp config. No actual api/Docker/workflow files installed in repo, dependencies installed or data moved. Do not claim real Express auth/orders/DB exist. Runtime/CI validation still required when user starts implementation.
