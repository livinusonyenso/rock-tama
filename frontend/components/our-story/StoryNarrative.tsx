import { Container } from "@/components/ui/Container";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { claims } from "@/content/claims";
import { ourStoryNarrative as story } from "@/content/home";

/** Our Story narrative (D-171): owner positioning copy between the page header and the Origin section. Server Component. */
export function StoryNarrative() {
  return (
    <section id="our-story-standard" aria-labelledby="our-story-standard-heading" data-claim={story.claim} data-claim-status={claims[story.claim].status} className="bg-ivory-50 py-10 lg:py-14">
      <Container size="wide">
        <SectionHeading id="our-story-standard-heading" eyebrow={story.eyebrow} title={story.heading} align="left" size="compact" trailingRule />
        <div className="mt-5 max-w-3xl space-y-4 text-lg leading-relaxed text-ink-700">
          {story.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </Container>
    </section>
  );
}
