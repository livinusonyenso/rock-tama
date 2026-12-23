import Image from "next/image";
import { Icon } from "@/components/icons/Icon";
import type { CertificateDocument } from "@/content/certificates";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const formatDate = (isoDay: string) => dateFormat.format(new Date(`${isoDay}T00:00:00Z`));

type CertificateCardProps = {
  document: CertificateDocument;
  linkLabel: string;
  /** `sizes` for the thumbnail, matching the grid it sits in. */
  sizes: string;
};

/**
 * One published certificate: page-1 thumbnail, issuer, reference, dates and a link to the redacted file.
 * Shared by the homepage Certificates section and /export (D-165). Callers decide whether it may show
 * (canShowCertificateDocument). Server Component.
 */
export function CertificateCard({ document, linkLabel, sizes }: CertificateCardProps) {
  return (
    <article data-claim={document.claim} aria-labelledby={`certificate-${document.id}`} className="flex h-full flex-col rounded-card border border-line-card bg-cream-200 p-5 shadow-card">
      <div className="overflow-hidden rounded-sm border border-line-card bg-white" style={{ aspectRatio: `${document.thumbnail.width} / ${document.thumbnail.height}` }}>
        <Image src={document.thumbnail.src} alt={document.thumbnail.alt} width={document.thumbnail.width} height={document.thumbnail.height}
          sizes={sizes} className="size-full object-contain object-top" />
      </div>
      <h3 id={`certificate-${document.id}`} className="mt-5 font-serif text-2xl leading-tight font-bold text-forest-heading">{document.title}</h3>
      <p className="mt-1 text-sm text-ink-500">{document.issuer}</p>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm text-ink-700">
        <dt className="font-semibold">{document.reference.label}</dt>
        <dd className="min-w-0 wrap-anywhere">{document.reference.value}</dd>
        <dt className="font-semibold">{document.issuedYear ? "Award year" : document.expiresOn ? "Approved" : "Issued"}</dt>
        <dd>{document.issuedYear ? <time dateTime={document.issuedYear}>{document.issuedYear}</time> : <time dateTime={document.issuedOn}>{formatDate(document.issuedOn)}</time>}</dd>
        {document.expiresOn && (
          <>
            <dt className="font-semibold">Valid until</dt>
            <dd><time dateTime={document.expiresOn}>{formatDate(document.expiresOn)}</time></dd>
          </>
        )}
      </dl>
      <p className="mt-3 text-sm text-ink-700">{document.subject}</p>
      <a href={document.file} target="_blank" rel="noopener" className="focus-ring mt-auto inline-flex min-h-11 items-center gap-2 self-start pt-5 font-semibold text-gold-700 underline-offset-4 hover:underline">
        <Icon name="file-text" className="size-5 shrink-0" />
        {linkLabel}
        <span className="sr-only">: {document.title} ({document.file.endsWith(".pdf") ? "PDF" : "image"}, opens in a new tab)</span>
      </a>
    </article>
  );
}
