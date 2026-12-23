import { CertificateCard } from "@/components/ui/CertificateCard";
import { Container } from "@/components/ui/Container";
import { Reveal } from "@/components/ui/Reveal";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { homeCertificates } from "@/content/certificates";
import { claims } from "@/content/claims";
import { canShowCertificateDocument } from "@/lib/certification";
import { siteDate } from "@/lib/site-date";

/**
 * Homepage Certificates (2026-12-10). Server Component: one card per published certificate with a page-1
 * thumbnail and a link to the redacted PDF. A document shows only while its claim is verified and it has not
 * expired; with none left, the section is omitted entirely.
 */
export async function CertificatesSection() {
  const today = await siteDate();
  const documents = homeCertificates.documents.filter(document => canShowCertificateDocument(document, claims[document.claim].status, today));
  if (documents.length === 0) return null;

  return (
    <section id="certificates" aria-labelledby="certificates-heading" className="bg-ivory-50 py-12 lg:py-16">
      <Container size="wide">
        <Reveal>
          <SectionHeading id="certificates-heading" eyebrow={homeCertificates.eyebrow} title={homeCertificates.heading} description={homeCertificates.description} eyebrowLines />
        </Reveal>
        <ul className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 lg:gap-8">
          {documents.map((document, index) => (
            <li key={document.id} className="min-w-0">
              <Reveal delay={index * 80} className="h-full">
                <CertificateCard document={document} linkLabel={homeCertificates.linkLabel} sizes="(min-width: 1280px) 300px, (min-width: 640px) 45vw, 90vw" />
              </Reveal>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
