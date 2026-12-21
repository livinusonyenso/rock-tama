import { contact } from "@/content/contact";
import { site } from "@/content/site";

/**
 * Structured data for search engines (D-162): the business, its location and contact channels, from content
 * only (no ratings, prices or opening hours we do not have). Rendered on the homepage.
 */
export function OrganizationJsonLd() {
  const data = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: site.title,
    alternateName: site.name,
    url: site.url,
    logo: `${site.url}${site.logos.stacked.src}`,
    description: site.description,
    address: { "@type": "PostalAddress", addressLocality: site.location.locality, addressRegion: site.location.region, addressCountry: "NG" },
    contactPoint: [{ "@type": "ContactPoint", contactType: "customer service", telephone: contact.phone.tel, ...(contact.email.placeholder ? {} : { email: contact.email.address }), areaServed: "NG", availableLanguage: "en" }],
  };
  // JSON.stringify cannot produce "</script"; escaping "<" keeps any future content from closing the tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
