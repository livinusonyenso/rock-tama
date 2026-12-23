import type { ClaimId } from "@/content/claims";
import type { AbsolutePath } from "@/types/content";

/**
 * Homepage Certificates section (2026-12-10). Owner-supplied documents, published only as redacted, image-only
 * copies (applicant TIN, QR codes and signatures removed) made by scripts/prepare-certificates.mjs; originals are
 * private and git-ignored. Each entry renders only while its claim is verified and, if it expires, before expiry.
 */
export type CertificateDocument = {
  id: string;
  title: string;
  issuer: string;
  /** Wording and evidence for the document live in the claims register (D-078). */
  claim: ClaimId;
  /** Document reference shown on the card. */
  reference: { label: string; value: string };
  /** What the document covers, in plain words. */
  subject: string;
  /** ISO calendar days. Lab reports have no expiry date of their own. */
  issuedOn: string;
  /** Shown instead of the issue date when the document prints only a year (the date then only gates display). */
  issuedYear?: string;
  expiresOn?: string;
  file: AbsolutePath;
  thumbnail: { src: AbsolutePath; width: number; height: number; alt: string };
};

export const homeCertificates = {
  eyebrow: "Certificates",
  heading: "Registered & Independently Tested",
  description: "Our NAFDAC registration, the SON MANCAP quality award and the latest independent laboratory analyses, including an ISO/IEC 17025 accredited lab. Personal and tax details are hidden on the published copies.",
  linkLabel: "View certificate",
  documents: [
    {
      id: "nafdac-registration",
      title: "NAFDAC Certificate of Registration",
      issuer: "National Agency for Food and Drug Administration and Control (NAFDAC)",
      claim: "nafdacRegistration",
      reference: { label: "Registration No.", value: "01-3901L" },
      subject: "ROCK TAMA Natural Spring Water, 50 cl, 75 cl and 150 cl PET bottles",
      issuedOn: "2025-05-30",
      expiresOn: "2027-05-29",
      file: "/certificates/nafdac-registration-01-3901l.pdf",
      thumbnail: { src: "/images/certificates/nafdac-registration-01-3901l.webp", width: 720, height: 1019, alt: "First page of the NAFDAC Certificate of Registration 01-3901L for ROCK TAMA Natural Spring Water" },
    },
    {
      id: "son-mancap-award",
      title: "SON MANCAP National Quality Award 2026",
      issuer: "Standards Organisation of Nigeria (SON), Mandatory Conformity Assessment Programme (MANCAP)",
      claim: "sonMancapAward2026",
      reference: { label: "Company", value: "Pillar Pole Limited, Anambra State" },
      subject: "ROCK TAMA Table Water (bottled): Consistent Quality award",
      // Only the year (2026) is printed: the card shows "Award year"; 1 January only gates display, never shown.
      issuedOn: "2026-01-01",
      issuedYear: "2026",
      file: "/certificates/son-mancap-award-2026.webp",
      thumbnail: { src: "/images/certificates/son-mancap-award-2026.webp", width: 720, height: 785, alt: "SON MANCAP 2026 National Quality Award for Rock Tama Table Water (bottled), Pillar Pole Limited, Anambra State" },
    },
    {
      id: "lab-analysis-table-water",
      title: "Certificate of Analysis: Table Water (75\u00a0cl)",
      issuer: "Okeson & Chemical Associates Ltd, IPAN Registered Laboratory No. 0029",
      claim: "labAnalysisTableWater",
      reference: { label: "Standard", value: "NIS 977:2017" },
      subject: "Bottled 75 cl sample, batch 022: physical, chemical and microbiological results satisfactory",
      issuedOn: "2026-11-10",
      file: "/certificates/lab-analysis-table-water-75cl-2026-11.pdf",
      thumbnail: { src: "/images/certificates/lab-analysis-table-water-75cl-2026-11.webp", width: 720, height: 1018, alt: "First page of the Okeson laboratory Certificate of Analysis for ROCK-TAMA Table Water, 75 cl" },
    },
    {
      id: "lab-analysis-raw-water",
      title: "Certificate of Analysis: Raw Water",
      issuer: "Okeson & Chemical Associates Ltd, IPAN Registered Laboratory No. 0029",
      claim: "labAnalysisRawWater",
      reference: { label: "Standard", value: "NIS 977:2017" },
      subject: "Raw water sample: physical, chemical and microbiological results satisfactory",
      issuedOn: "2026-11-10",
      file: "/certificates/lab-analysis-raw-water-2026-11.pdf",
      thumbnail: { src: "/images/certificates/lab-analysis-raw-water-2026-11.webp", width: 720, height: 1018, alt: "First page of the Okeson laboratory Certificate of Analysis for ROCK-TAMA Raw Water" },
    },
    {
      // D-169: treated (bottling) water from an ISO/IEC 17025 accredited lab.
      id: "lab-analysis-treated-water-kazlat",
      title: "Certificate of Analysis: Treated Water",
      issuer: "Kazlat Public Analysts Laboratory, ISO/IEC 17025 accredited",
      claim: "labAnalysisTreatedWaterKazlat",
      reference: { label: "Cert. No.", value: "4050" },
      subject: "Treated water sample: complied with NIS 554:2015, good quality and wholesome for human consumption",
      issuedOn: "2026-11-13",
      file: "/certificates/lab-analysis-treated-water-kazlat-4050-2026-11.pdf",
      thumbnail: { src: "/images/certificates/lab-analysis-treated-water-kazlat-4050-2026-11.webp", width: 720, height: 1017, alt: "First page of the Kazlat Certificate of Analysis No. 4050 for ROCK-TAMA treated water" },
    },
  ] satisfies CertificateDocument[],
};

/** D-165: shown on /export only. Redacted copy (signature hidden) made by scripts/prepare-certificates.mjs. */
export const exportCertificate = {
  id: "nepc-exporter-registration",
  title: "NEPC Exporters' Registration Certificate",
  issuer: "Nigerian Export Promotion Council (NEPC)",
  claim: "nepcExporterRegistration",
  reference: { label: "RE No.", value: "0046446" },
  subject: "Pillar Pole Limited, the company behind ROCK TAMA, is a registered exporter with the NEPC.",
  issuedOn: "2026-12-03",
  expiresOn: "2028-12-02",
  file: "/certificates/nepc-exporter-registration-0046446.pdf",
  thumbnail: { src: "/images/certificates/nepc-exporter-registration-0046446.webp", width: 720, height: 1018, alt: "NEPC Exporters' Registration Certificate RE No. 0046446 for Pillar Pole Limited" },
} satisfies CertificateDocument;

