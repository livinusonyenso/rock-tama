# Project Overview — ROCK-TAMA Natural Spring Water

## Status labels used across all docs

| Label | Meaning |
|---|---|
| **[CONFIRMED]** | Stated by the project owner or verified in the repository. |
| **[OBSERVED]** | Seen in the reference screenshot. Visual fact, not a business fact. |
| **[PROPOSED]** | Engineering recommendation awaiting owner approval. |
| **[ASSUMPTION]** | Working guess that must be confirmed before it is relied on. |
| **[APPROVED]** | Proposal the owner has explicitly approved (record the date in `DECISIONS.md`). |
| **[VERIFIED]** | Implemented and checked (lint/type-check/build/visual review as stated). |

## Identity [CONFIRMED]

- **Brand name:** **ROCK-TAMA** (official spelling; use it for title, metadata, brand references and docs). The hero headline may display "ROCK TAMA" without the hyphen as a visual treatment (D-017).
- **Project:** ROCK-TAMA Natural Spring Water website
- **Type:** Premium natural spring water e-commerce and wholesale website
- **Origin of product:** Nanka, Anambra State, Nigeria
- **Design reference:** [`docs/reference/homepage-reference.png`](reference/homepage-reference.png) (homepage, desktop only). This is the primary visual specification. Do not redesign it without approval.

## Customers [CONFIRMED]

Individual retail buyers · hotels and hospitality · offices and workplaces · supermarkets and retail distributors · wholesale/bulk purchasers · international export customers.

## Business objectives [CONFIRMED]

1. Establish a premium online brand presence.
2. Showcase natural spring water products.
3. Support online shopping and product discovery.
4. Generate wholesale and distributor enquiries.
5. Present the water's origin, purity and quality information.
6. Support customer engagement through contact channels.
7. Build a scalable foundation for future e-commerce capabilities.

## Scopes

- **Scope A — Screenshot-defined homepage.** Nine sections, see [`UI_BREAKDOWN.md`](UI_BREAKDOWN.md).
- **Scope B — Additional e-commerce functionality.** Not approved. See the checklist in [`ECOMMERCE_REQUIREMENTS.md`](ECOMMERCE_REQUIREMENTS.md).

## Content that needs business evidence before publication [ASSUMPTION]

**Enforced (D-078):** claims rendered on the site are registered in `content/claims.ts`; Vercel production builds fail while any is unverified.

The reference contains product and quality claims. They are **supplied visual content, not verified facts**. Each must be backed by documentation held by the business before the site goes live:

| Claim (as shown in the reference) | Evidence needed |
|---|---|
| "Ultra Pure", "Pure by Nature" | Marketing language. Confirm the owner is comfortable with it alongside lab data. |
| "Bottled at Source" | Confirmation that bottling happens at the spring site. |
| "Low TDS (6–8 mg/L)" | Current laboratory analysis report showing the TDS range. |
| "Heavy Metals Not Detected" | Lab report covering heavy-metal panel and detection limits. |
| "Pathogens Absent" | Microbiological lab report. |
| "Lab Tested" / "rigorously tested" | Name/accreditation of the testing lab, test frequency. |
| "Undistilled (Natural State)" (reference reads "Unstilled") | Process confirmation; spelling to be corrected. |
| "Odourless & Tasteless at Source" | Sensory/lab evidence. |
| "Naturally protected source", "filtered through ancient rock formations" | Hydrogeological survey or similar. |
| "ISO 22000" badge and "Manufactured under ISO 22000 Food Safety Management" | **Valid ISO 22000 certificate** (certifying body, number, expiry). Do not display a badge without it. |
| "International quality standards" | Which standards specifically. |
| "Nationwide Delivery", "Export Supply", "International Enquiries Welcome" | Confirmation that these services exist operationally. |
| NAFDAC registration **01-3901L** (D-142; earlier docs said A1-2462L) | **Verified 2026-12-10** from the supplied certificate (expires 29 May 2027); shown in the homepage Certificates section. |

**Owner direction (2026-11-14, D-013):** keep the visual layout of the quality section, but do not publish unsupported technical or scientific claims. The ISO 22000 badge must not appear as a verified claim until the certificate and its applicability are confirmed; its layout space may be reserved.

## §7 planning ledger — 2026-11-16

`QUALITY_SECTION_BRIEFING.md` maps each reference label to existing `content/claims.ts` IDs or explicitly proposed unverified IDs. This expands no displayed quality/certification claims. “Undistilled” spelling, sensory wording and ISO scope still need confirmation/evidence. Register proposed IDs before rendering during approved implementation; no badge without applicable verified certification. The interim description uses only owner-supplied origin facts. §7 UI/content implementation remains unapproved.

§7 implementation update (D-095): `qualityPurityTrust`, `undistilled`, `odourlessTastelessAtSource` and `iso22000` now registered **unverified**; total 13 production-blocking entries. ISO remains unrendered. Supply banner uses enquiry wording and Events & Institutions rather than unsupported export fulfilment claims. No new geological, mineral-profile or standards assertion in descriptive copy.
