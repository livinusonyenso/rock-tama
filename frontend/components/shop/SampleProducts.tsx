import { ButtonLink } from "@/components/ui/ButtonLink";
import { Container } from "@/components/ui/Container";
import { MediaFrame } from "@/components/ui/MediaFrame";
import { Reveal } from "@/components/ui/Reveal";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { claims } from "@/content/claims";
import { sampleProducts as samples } from "@/content/samples";
import { resolveHref } from "@/lib/navigation";

/** "Coming soon" sample designs at the end of /shop (D-172): not for sale, so no price or basket action. Server Component. */
export function SampleProducts() {
  const href = resolveHref(samples.action.route);
  return (
    <section id="sample-designs" aria-labelledby="sample-designs-heading" className="border-t border-line-card bg-ivory-50 py-12 lg:py-16">
      <Container size="wide">
        <SectionHeading id="sample-designs-heading" eyebrow={samples.eyebrow} title={samples.heading} description={samples.description} />
        <ul className="mx-auto mt-8 grid max-w-4xl gap-6 sm:grid-cols-2">
          {samples.items.map((item, index) => {
            const claim = "claim" in item ? item.claim : undefined;
            return (
              <li key={item.id} data-sample={item.id} data-claim={claim} data-claim-status={claim ? claims[claim].status : undefined}>
                <Reveal delay={index * 80} className="flex h-full flex-col rounded-card border border-line-card bg-white p-4 shadow-card sm:p-5">
                  <MediaFrame media={item.media} fit="cover" sizes="(min-width: 640px) 420px, calc(100vw - 64px)" className="w-full overflow-hidden rounded-card" />
                  <span className="mt-4 self-start rounded-button bg-forest-850 px-3 py-1 text-xs font-semibold uppercase tracking-eyebrow text-on-dark">{samples.badge}</span>
                  <h3 className="mt-3 font-serif text-2xl font-semibold text-forest-850">{item.title}</h3>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-700">{samples.note}</p>
                  <ButtonLink href={href} variant="outline-light" size="sm" surface="light" className="mt-4 self-start">
                    {samples.action.label}
                  </ButtonLink>
                </Reveal>
              </li>
            );
          })}
        </ul>
      </Container>
    </section>
  );
}
