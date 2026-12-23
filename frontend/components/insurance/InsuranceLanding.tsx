import { InsuranceEnquiryForm } from "@/components/insurance/InsuranceEnquiryForm";
import { Icon } from "@/components/icons/Icon";
import { ShopPageHeader } from "@/components/shop/ShopPageHeader";
import { Container } from "@/components/ui/Container";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { insurance } from "@/content/insurance";

/**
 * /insurance (D-164): header → what you can insure → how it works → request form → partners (coming soon)
 * → insurance companies' advertising enquiry → disclaimer. Server Component; the two forms are the only
 * client islands. No motion beyond the shared page-header entrance.
 */
export function InsuranceLanding() {
  return (
    <main id="main" aria-labelledby="insurance-heading" className="flex-1 bg-ivory-50 wrap-anywhere">
      <ShopPageHeader id="insurance-heading" eyebrow={insurance.header.eyebrow} title={insurance.header.title} description={insurance.header.description} />

      {/* What you can insure */}
      <section aria-labelledby="insurance-cover-heading" className="py-section-sm lg:py-section">
        <Container size="wide">
          <SectionHeading id="insurance-cover-heading" eyebrow={insurance.cover.eyebrow} title={insurance.cover.heading} />
          <ul className="mt-10 grid gap-6 md:grid-cols-3 lg:mt-12">
            {insurance.cover.items.map((item) => (
              <li key={item.title} className="rounded-card border border-line-card bg-cream-200 p-8 text-center shadow-card">
                <Icon name={item.icon} strokeWidth={1.5} className="mx-auto size-10 text-gold-700" />
                <h3 className="mt-4 font-serif text-2xl font-bold text-ink-900">{item.title}</h3>
                <p className="mt-3 text-base text-ink-700">{item.text}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* How it works */}
      <section aria-labelledby="insurance-process-heading" className="bg-forest-850 py-section-sm text-on-dark lg:py-section">
        <Container size="wide">
          <SectionHeading id="insurance-process-heading" tone="dark" eyebrow={insurance.process.eyebrow} title={insurance.process.heading} />
          <ol className="mt-10 grid gap-8 md:grid-cols-3 lg:mt-12">
            {insurance.process.steps.map((step, index) => (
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

      {/* Request form: customers */}
      <section id="request" aria-labelledby="insurance-request-heading" className="bg-sage-100 py-section-sm lg:py-section">
        <Container size="wide" className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
          <SectionHeading id="insurance-request-heading" align="left" eyebrow={insurance.request.eyebrow} title={insurance.request.heading} description={insurance.request.description} />
          <div className="rounded-card border border-line-card bg-cream-200 p-6 shadow-card sm:p-10">
            <InsuranceEnquiryForm type="cover" />
          </div>
        </Container>
      </section>

      {/* Partners: coming soon (owner decision, D-164) */}
      <Container className="py-12 md:py-16">
        <section
          aria-labelledby="insurance-partners-heading"
          data-insurance-partners="coming-soon"
          className="mx-auto max-w-3xl rounded-card border border-line-light bg-ivory-100 px-5 py-8 text-center sm:p-10"
        >
          <p className="text-eyebrow font-semibold uppercase tracking-eyebrow text-gold-700">{insurance.partners.eyebrow}</p>
          <h2 id="insurance-partners-heading" className="mt-2 font-serif text-3xl font-semibold text-forest-850 sm:text-4xl">
            {insurance.partners.heading}
          </h2>
          <p className="mt-4 inline-block rounded-full border border-gold-600 px-4 py-1 text-sm font-semibold uppercase tracking-eyebrow text-gold-700">
            {insurance.partners.badge}
          </p>
          <p className="mx-auto mt-4 max-w-xl text-lg leading-relaxed">{insurance.partners.text}</p>
        </section>
      </Container>

      {/* Insurance companies: advertising enquiry */}
      <section id="advertise" aria-labelledby="insurance-advertise-heading" className="bg-sage-100 py-section-sm lg:py-section">
        <Container size="wide" className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
          <SectionHeading id="insurance-advertise-heading" align="left" eyebrow={insurance.insurers.eyebrow} title={insurance.insurers.heading} description={insurance.insurers.description} />
          <div className="rounded-card border border-line-card bg-cream-200 p-6 shadow-card sm:p-10">
            <InsuranceEnquiryForm type="advertise" />
          </div>
        </Container>
      </section>

      <Container className="py-10">
        <p data-insurance-disclaimer className="mx-auto max-w-3xl text-center text-sm leading-relaxed text-ink-700">
          {insurance.disclaimer}
        </p>
      </Container>
    </main>
  );
}
