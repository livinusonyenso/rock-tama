import { Icon } from "@/components/icons/Icon";
import { ShopPageHeader } from "@/components/shop/ShopPageHeader";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Container } from "@/components/ui/Container";
import { partners } from "@/content/partners";
import { resolveHref } from "@/lib/navigation";

/** /partner-with-us (D-165): one card per partner page that is live. Server Component, no client JavaScript. */
export function PartnersLanding() {
  const cards = partners.cards.flatMap((card) => {
    const href = resolveHref(card.route);
    return href ? [{ ...card, href }] : [];
  });

  return (
    <main id="main" aria-labelledby="partners-heading" className="flex-1 bg-ivory-50 wrap-anywhere">
      <ShopPageHeader id="partners-heading" eyebrow={partners.header.eyebrow} title={partners.header.title} description={partners.header.description} />
      <Container size="wide" className="py-section-sm lg:py-section">
        <ul className="grid gap-6 md:grid-cols-3">
          {cards.map((card) => (
            <li key={card.route}>
              <article aria-labelledby={`partner-${card.route}`} className="flex h-full flex-col items-center rounded-card border border-line-card bg-cream-200 p-8 text-center shadow-card">
                <Icon name={card.icon} strokeWidth={1.5} className="size-10 text-gold-700" />
                <h2 id={`partner-${card.route}`} className="mt-4 font-serif text-3xl font-bold text-ink-900">{card.title}</h2>
                <p className="mt-3 text-base text-ink-700">{card.text}</p>
                <div className="mt-auto pt-6">
                  <ButtonLink href={card.href} variant="outline-light" size="sm" surface="light">
                    {card.action}
                  </ButtonLink>
                </div>
              </article>
            </li>
          ))}
        </ul>
      </Container>
    </main>
  );
}
