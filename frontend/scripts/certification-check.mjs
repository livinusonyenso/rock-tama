import assert from "node:assert/strict";
import { canShowCertificateDocument, canShowCertification } from "../lib/certification.ts";

// Synthetic fixtures only; never alter real claims or certificate configuration.
const active = { enabled: true, certificate: { issuer: "Fixture issuer", number: "TEST-ONLY", entity: "Fixture entity", scope: "Fixture scope", issuedOn: "2026-01-01", expiresOn: "2026-12-31" } };
assert.equal(canShowCertification(active, "verified", "2026-11-16"), true);
assert.equal(canShowCertification(active, "unverified", "2026-11-16"), false);
assert.equal(canShowCertification({ ...active, enabled: false }, "verified", "2026-11-16"), false);
assert.equal(canShowCertification({ enabled: true, certificate: null }, "verified", "2026-11-16"), false);
assert.equal(canShowCertification(active, "verified", "2027-01-01"), false);
assert.equal(canShowCertification(active, "verified", "2025-12-31"), false);
assert.equal(canShowCertification({ ...active, certificate: { ...active.certificate, scope: "" } }, "verified", "2026-11-16"), false);
assert.equal(canShowCertification({ ...active, certificate: { ...active.certificate, expiresOn: "2026-02-30" } }, "verified", "2026-01-16"), false);
console.log("PASS: 8 certification gates (active, unverified, disabled, missing, expired, future, incomplete, invalid date)");

// Certificate documents (homepage Certificates section).
const expiring = { issuedOn: "2025-05-30", expiresOn: "2027-05-29" };
const openEnded = { issuedOn: "2026-11-10" };
assert.equal(canShowCertificateDocument(expiring, "verified", "2026-12-10"), true);
assert.equal(canShowCertificateDocument(expiring, "verified", "2027-05-29"), true);
assert.equal(canShowCertificateDocument(expiring, "verified", "2027-05-30"), false);
assert.equal(canShowCertificateDocument(expiring, "unverified", "2026-12-10"), false);
assert.equal(canShowCertificateDocument(openEnded, "verified", "2026-12-10"), true);
assert.equal(canShowCertificateDocument(openEnded, "verified", "2026-11-09"), false);
assert.equal(canShowCertificateDocument({ issuedOn: "2026-02-30" }, "verified", "2026-12-10"), false);
assert.equal(canShowCertificateDocument({ ...expiring, expiresOn: "2027-13-01" }, "verified", "2026-12-10"), false);
console.log("PASS: 8 certificate document gates (current, expiry day, expired, unverified, open-ended, not yet issued, invalid issue, invalid expiry)");
