import type { ClaimStatus } from "@/content/claims";

export type Certification = {
  enabled: boolean;
  certificate: {
    issuer: string;
    number: string;
    entity: string;
    scope: string;
    issuedOn: string;
    expiresOn: string;
  } | null;
};

const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

/** A display flag alone never establishes certification. Dates use ISO calendar days. */
export function canShowCertification(config: Certification, claimStatus: ClaimStatus, asOf: string) {
  const certificate = config.certificate;
  if (!config.enabled || claimStatus !== "verified" || !certificate) return false;
  if (![certificate.issuer, certificate.number, certificate.entity, certificate.scope].every(value => value.trim().length > 0)) return false;
  return validDate(asOf) && validDate(certificate.issuedOn) && validDate(certificate.expiresOn)
    && certificate.issuedOn <= asOf && asOf <= certificate.expiresOn;
}

/**
 * Published certificate documents (homepage Certificates section): shown only with a verified claim, a valid
 * issue date that has passed and, when the document expires (e.g. NAFDAC registration), before expiry.
 * Lab reports have no expiry date of their own, so `expiresOn` is optional here.
 */
export function canShowCertificateDocument(document: { issuedOn: string; expiresOn?: string }, claimStatus: ClaimStatus, asOf: string) {
  if (claimStatus !== "verified" || !validDate(asOf) || !validDate(document.issuedOn) || document.issuedOn > asOf) return false;
  return document.expiresOn === undefined || (validDate(document.expiresOn) && asOf <= document.expiresOn);
}
