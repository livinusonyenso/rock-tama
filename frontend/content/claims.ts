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
  sensoryQuality: { text: "Colourless • Odourless • Unobjectionable taste", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificates of Analysts 0010096309 (table water 75 cl, batch 022) and 0010096308 (raw water), 10 Nov 2026, against NIS 977:2017; owner confirmed the reports are genuine and approved these claims on 2026-12-21 (D-161): colour 0, odour and taste \"Unobjectionable\"" },
  lowTds: { text: "Low TDS (7–8 mg/L)", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificates of Analysts 0010096309 (table water 75 cl, batch 022) and 0010096308 (raw water), 10 Nov 2026, against NIS 977:2017; owner confirmed the reports are genuine and approved these claims on 2026-12-21 (D-161): TDS 7.0 mg/L (table water) and 8.0 mg/L (raw water)" },
  lowTdsAndPh: { text: "Low TDS (7–8 mg/L) • pH 6.6", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificates of Analysts 0010096309 (table water 75 cl, batch 022) and 0010096308 (raw water), 10 Nov 2026, against NIS 977:2017; owner confirmed the reports are genuine and approved these claims on 2026-12-21 (D-161): TDS 7.0/8.0 mg/L, pH 6.57/6.58" },
  heavyMetalsNotDetected: { text: "Heavy Metals Not Detected", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificates of Analysts 0010096309 (table water 75 cl, batch 022) and 0010096308 (raw water), 10 Nov 2026, against NIS 977:2017; owner confirmed the reports are genuine and approved these claims on 2026-12-21 (D-161): heavy-metal panel below 0.0001 mg/L" },
  pathogensAbsent: { text: "Pathogens Absent", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificates of Analysts 0010096309 (table water 75 cl, batch 022) and 0010096308 (raw water), 10 Nov 2026, against NIS 977:2017; owner confirmed the reports are genuine and approved these claims on 2026-12-21 (D-161): E. coli, coliforms, faecal streptococci, Pseudomonas and Clostridium 0" },
  pesticidesNotDetected: { text: "Pesticides Not Detected", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificates of Analysts 0010096309 (table water 75 cl, batch 022) and 0010096308 (raw water), 10 Nov 2026, against NIS 977:2017; owner confirmed the reports are genuine and approved these claims on 2026-12-21 (D-161): pesticides 0" },
  labTested: { text: "Lab Tested", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificates of Analysts 0010096309 (table water 75 cl, batch 022) and 0010096308 (raw water), 10 Nov 2026, against NIS 977:2017; owner confirmed the reports are genuine and approved these claims on 2026-12-21 (D-161): 48 parameters PASS" },
  labTestedAndNafdacRegistered: { text: "Lab Tested • NAFDAC Registered", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificates of Analysts 0010096309 (table water 75 cl, batch 022) and 0010096308 (raw water), 10 Nov 2026, against NIS 977:2017; owner confirmed the reports are genuine and approved these claims on 2026-12-21 (D-161): 48 parameters PASS; NAFDAC Certificate of Registration 01-3901L, valid to 29 May 2027" },
  // Certificates section (2026-12-10): owner-supplied documents; redacted copies in public/certificates (certificates-manifest.json).
  nafdacRegistration: { text: "NAFDAC Registration No. 01-3901L", status: "verified", evidence: "NAFDAC Certificate of Registration 01-3901L (index 454685), ROCK TAMA Natural Spring Water, 50/75/150 cl PET; approved 30 May 2025, expires 29 May 2027. Supersedes the earlier unconfirmed number A1-2462L" },
  labAnalysisTableWater: { text: "ROCK-TAMA Table Water (75 cl): satisfactory against NIS 977:2017", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificate of Analysts 0010096309/10051758/0015 VOL 26.W, 10 Nov 2026, batch 022; 48 parameters PASS" },
  sonMancapAward2026: { text: "SON MANCAP 2026 National Quality Award: ROCK TAMA Table Water (bottled), Pillar Pole Limited", status: "verified", evidence: "Owner-supplied award image (frontend/certificate/image.png, sha256 a6e94128…), owner confirmed it is the official SON document and approved publication on 2026-12-17 (D-155). No certificate number or issue date is printed on it" },
  // D-165: shown on /export. Pillar Pole Limited is the company behind ROCK TAMA (also on the SON award, D-155).
  nepcExporterRegistration: { text: "Pillar Pole Limited: registered exporter with the Nigerian Export Promotion Council (NEPC), RE No. 0046446", status: "verified", evidence: "NEPC Exporters' Registration Certificate RE No. 0046446, Pillar Pole Limited, given 3 Dec 2026, valid till 2 Dec 2028 (frontend/certificate/PILLAR POLE LIMITED-certificate.pdf, sha256 57d04cb3…); owner supplied it and asked for it to be published on 2026-12-23 (D-165)" },
  labAnalysisRawWater: { text: "ROCK-TAMA Raw Water: satisfactory against NIS 977:2017", status: "verified", evidence: "Okeson & Chemical Associates Ltd (IPAN lab reg. 0029) Certificate of Analysts 0010096308/10051757/0015 VOL 26.W, 10 Nov 2026; 48 parameters PASS" },
  labAnalysisTreatedWaterKazlat: { text: "ROCK-TAMA Treated Water: complied with NIS 554:2015, certified of good quality and wholesome for human consumption", status: "verified", evidence: "Kazlat Public Analysts Laboratory (ISO/IEC 17025, IPAN reg. lab 0015) Certificate of Analysis No. 4050, Lab No. 40501126, tested 9-13 Nov 2026, issued 13 Nov 2026; owner-supplied PILLAR POLE WATER REPORTS.pdf pages 3-4 (sha256 1fb1a1a752ec…), published on owner request 2026-12-23 (raw water pages 1-2 kept private)" },
  // D-171: owner-approved positioning on /our-story; the owner accepted these statements without lab evidence.
  ourStoryPositioning: { text: "Among the very few true natural spring waters in the world; in full alignment with WHO parameters and all relevant laboratories and regulators; ultra-pure, crystal clarity, zero turbidity, complete odourlessness, pure neutral taste", status: "verified", evidence: "Owner-supplied copy, approved for publication as written on 2026-12-24 (D-171, option A) after being told these points are not shown by the Okeson or Kazlat reports (tested against NIS 977:2017 / NIS 554:2015, not WHO; no turbidity figure held). Low TDS is backed separately by claim lowTds" },
  // D-172: printed on the owner's sample infant bottle image shown on /shop as a "Coming soon" sample design.
  sampleInfantLabel: { text: "Sample label text on the infant bottle image: For infants • Newborn safe • 0+ months", status: "verified", evidence: "Owner-supplied sample design (docs/assets/source/samples/infant-bottle-screenshot.png), shown only as a sample with the on-page note that the label wording is not final and makes no health or safety claim; owner approved on 2026-12-24 (D-172), saying the real label will be corrected. Not a registered product: no NAFDAC registration or infant suitability evidence held" },
} as const satisfies Record<string, Claim>;

export type ClaimId = keyof typeof claims;

/** Claims that block a production deployment until verified. */
export const unverifiedClaims = (): { id: string; claim: Claim }[] =>
  Object.entries(claims as Record<string, Claim>)
    .filter(([, claim]) => claim.status !== "verified")
    .map(([id, claim]) => ({ id, claim }));
