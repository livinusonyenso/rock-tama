import { ExportEnquiryForm } from "@/components/export/ExportEnquiryForm";
import { Icon } from "@/components/icons/Icon";
import { ShopPageHeader } from "@/components/shop/ShopPageHeader";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { CertificateCard } from "@/components/ui/CertificateCard";
import { Container } from "@/components/ui/Container";
import { ProductCard } from "@/components/ui/ProductCard";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { exportCertificate } from "@/content/certificates";
import { claims } from "@/content/claims";
import { exportPage } from "@/content/export";
import { listedProducts } from "@/content/products";
import { canShowCertificateDocument } from "@/lib/certification";
import { productHref } from "@/lib/navigation";
import { siteDate } from "@/lib/site-date";

/**
 * /export (D-165): header → every listed pack → how it works → NEPC certificate (while verified and in date)
 * → export enquiry form. Server Component; the form is the only client island. No motion beyond the shared
 * page-header entrance.
 */
export async function ExportLanding() {
  const showCertificate = canShowCertificateDocument(exportCertificate, claims[exportCertificate.claim].status, await siteDate());

  return (
    <main id="main" aria-labelledby="export-heading" className="flex-1 bg-ivory-50 wrap-anywhere">
      <ShopPageHeader id="export-heading" eyebrow={exportPage.header.eyebrow} title={exportPage.header.title} description={exportPage.header.description} />

      {/* Every listed pack */}
      <section aria-labelledby="export-products-heading" className="py-section-sm lg:py-section">
        <Container size="wide">
          <SectionHeading id="export-products-heading" eyebrow={exportPage.products.eyebrow} title={exportPage.products.heading} description={exportPage.products.description} />
          <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:mt-12 lg:grid-cols-3">
            {listedProducts.map((product) => {
              const href = productHref(product);
              return (
                <li key={product.slug}>
                  <ProductCard
                    product={product}
                    action={
                      href && (
                        <ButtonLink href={href} variant="outline-light" size="sm" surface="light">
                          {exportPage.products.actionLabel}
                          <span className="sr-only">: {product.name}</span>
                        </ButtonLink>
                      )
                    }
                  />
                </li>
              );
            })}
          </ul>
        </Container>
      </section>

      {/* How it works */}
      <section aria-labelledby="export-process-heading" className="bg-forest-850 py-section-sm text-on-dark lg:py-section">
        <Container size="wide">
          <SectionHeading id="export-process-heading" tone="dark" eyebrow={exportPage.process.eyebrow} title={exportPage.process.heading} />
          <ol className="mt-10 grid gap-8 md:grid-cols-3 lg:mt-12">
            {exportPage.process.steps.map((step, index) => (
              <li key={step.title} className="text-center">
                <Icon name={step.icon} strokeWidth={1.5} className="mx-auto size-10 text-gold-500" />
                <p className="mt-4 text-sm font-semibold uppercase tracking-eyebrow text-gold-500">Step {index + 1}</p>
                <h3 className="mt-1 font-serif text-2xl font-semibold">{step.title}</h3>
                <p className="mt-2 text-base text-on-dark-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      {/* NEPC exporter registration (claim nepcExporterRegistration) */}
      {showCertificate && (
        <section aria-labelledby="export-certificate-heading" className="py-section-sm lg:py-section">
          <Container size="wide" className="grid items-center gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-16">
            <SectionHeading id="export-certificate-heading" align="left" eyebrow={exportPage.certificate.eyebrow} title={exportPage.certificate.heading} description={claims.nepcExporterRegistration.text} />
            <CertificateCard document={exportCertificate} linkLabel={exportPage.certificate.linkLabel} sizes="(min-width: 768px) 352px, 90vw" />
          </Container>
        </section>
      )}

      {/* Export enquiry */}
      <section id="enquiry" aria-labelledby="export-enquiry-heading" className="bg-sage-100 py-section-sm lg:py-section">
        <Container size="wide" className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
          <SectionHeading id="export-enquiry-heading" align="left" eyebrow={exportPage.enquiry.eyebrow} title={exportPage.enquiry.heading} description={exportPage.enquiry.description} />
          <div className="rounded-card border border-line-card bg-cream-200 p-6 shadow-card sm:p-10">
            <ExportEnquiryForm />
          </div>
        </Container>
      </section>
    </main>
  );
}
