/**
 * Register of product, process and quality claims shown on the site (D-013, D-068, D-078).
 * Every claim rendered anywhere must reference an entry here. A claim stays "unverified" until the
 * client supplies evidence (lab report, certificate, survey). Strict public-launch builds
 * (DEPLOY_MODE=production) reject unverified claims; incomplete automatic deployments
 * warn and remain noindex staging (next.config.ts, D-100).
 *
 * Self-contained on purpose (no path aliases): next.config.ts imports this file.
 */
export type ClaimStatus = "unverified" | "verified";

export type Claim = {
  /** Wording as it appears on the site. */
  text: string;
  status: ClaimStatus;
  /** Evidence required (unverified) or held (verified): document, issuer, date. */
  evidence: string;
};

export const claims = {
  cartonPackConfiguration: { text: "12 × 1.5 L bottles per pictured carton", status: "unverified", evidence: "Client-confirmed packaging specification for the supplied closed-carton illustration; not established by artwork alone" },
  palletPackConfiguration: { text: "24 × 750 ml bottles per pictured pack", status: "unverified", evidence: "Client-confirmed packaging specification for packs in the supplied pallet/open-carton illustrations; not established by artwork alone" },
  qualityPurityTrust: { text: "Purity You Can Trust", status: "unverified", evidence: "Owner-approved purity assurance wording supported by current analyses" },
  undistilled: { text: "Undistilled (Natural State)", status: "unverified", evidence: "Documented process confirmation that the water is not distilled; reference typo corrected under the approved Quality briefing" },
  odourlessTastelessAtSource: { text: "Odourless & Tasteless at Source", status: "unverified", evidence: "Current sensory and relevant laboratory evidence at the source" },
  iso22000: { text: "ISO 22000 Food Safety Management", status: "unverified", evidence: "Valid applicable certificate with certifying body, certificate number, entity/site, scope and issue/expiry dates; badge hidden until verified" },
  naturallyProtectedSource: { text: "Naturally Protected Source", status: "unverified", evidence: "Site or hydrogeological evidence establishing natural protection of the Nanka source; rendered in homepage origin, evidence pending" },
  preservedNaturalPurity: { text: "Preserved Natural Purity", status: "unverified", evidence: "Documented handling/process and relevant current analyses supporting preservation of natural purity; rendered in homepage origin, evidence pending" },
  ultraPure: { text: "Ultra Pure", status: "unverified", evidence: "Lab analysis supporting a purity claim; owner approval of the marketing wording" },
  bottledAtSource: { text: "Bottled at Source", status: "unverified", evidence: "Confirmation that bottling takes place at the spring site" },
  naturalSpringWaterBottledAtSource: { text: "Natural Spring Water • Bottled at Source", status: "unverified", evidence: "Source documentation and confirmation that bottling takes place at the spring site" },
  sensoryQuality: { text: "Colourless • Odourless • Pure Taste", status: "unverified", evidence: "Current sensory and laboratory evidence supporting the colour, odour and taste claims" },
  lowTds: { text: "Low TDS (6–8 mg/L)", status: "unverified", evidence: "Current lab report showing total dissolved solids of 6–8 mg/L" },
  lowTdsAndPh: { text: "Low TDS (8 mg/L) • pH 6.58", status: "unverified", evidence: "Current lab report showing 8 mg/L total dissolved solids and pH 6.58" },
  heavyMetalsNotDetected: { text: "Heavy Metals Not Detected", status: "unverified", evidence: "Lab report covering the heavy-metal panel with detection limits" },
  pathogensAbsent: { text: "Pathogens Absent", status: "unverified", evidence: "Microbiological lab report" },
  pesticidesNotDetected: { text: "Pesticides Not Detected", status: "unverified", evidence: "Lab report covering the pesticide panel with detection limits" },
  labTested: { text: "Lab Tested", status: "unverified", evidence: "Name/accreditation of the testing laboratory and test frequency" },
  labTestedAndNafdacRegistered: { text: "Lab Tested • NAFDAC Registered", status: "unverified", evidence: "Testing laboratory, accreditation and frequency, and a current NAFDAC registration covering this product" },
  // Certificates section (2026-12-10): owner-supplied documents; redacted copies in public/certificates (certificates-manifest.json).
  nafdacRegistration: { text: "NAFDAC Registration No. 01-3901L", status: "verified", evidence: "NAFDAC Certificate of Registration 01-3901L (index 454685), ROCK TAMA Natural Spring Water, 50/75/150 cl PET; approved 30 May 2025, expires 29 May 2027. Supersedes the earlier unconfirmed number A1-2462L" },
  labAnalysisTableWater: { text: "ROCK-TAMA Table Water (75 cl): satisfactory against NIS 977:2017", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificate of Analysts 0010096309/10051758/0015 VOL 26.W, 10 Nov 2026, batch 022; 48 parameters PASS" },
  sonMancapAward2026: { text: "SON MANCAP 2026 National Quality Award: ROCK TAMA Table Water (bottled), Pillar Pole Limited", status: "verified", evidence: "Owner-supplied award image (frontend/certificate/image.png, sha256 a6e94128…), owner confirmed it is the official SON document and approved publication on 2026-12-17 (D-155). No certificate number or issue date is printed on it" },
  labAnalysisRawWater: { text: "ROCK-TAMA Raw Water: satisfactory against NIS 977:2017", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificate of Analysts 0010096308/10051757/0015 VOL 26.W, 10 Nov 2026; 48 parameters PASS" },
  rockFiltered: { text: "Naturally filtered through ancient rock formations", status: "unverified", evidence: "Hydrogeological survey or equivalent (hero description)" },
} as const satisfies Record<string, Claim>;

export type ClaimId = keyof typeof claims;

/** Claims that block a production deployment until verified. */
export const unverifiedClaims = (): { id: string; claim: Claim }[] =>
  Object.entries(claims as Record<string, Claim>)
    .filter(([, claim]) => claim.status !== "verified")
    .map(([id, claim]) => ({ id, claim }));
