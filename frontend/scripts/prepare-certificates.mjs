// Owner-supplied certificates (2026-12-10) -> redacted, image-only public PDFs + page-1 WebP thumbnails.
// Private details are painted over on rasterised pages and the PDFs are rebuilt from those images only,
// so no hidden text layer survives: applicant TIN, QR codes and handwritten signatures (owner instruction:
// "private detail should be hidden"). Business names/addresses, registration numbers, lab credentials and
// stamps are kept: they are what makes the documents checkable.
//
// Originals stay in the git-ignored frontend/certificate/ folder and are never published.
// Image documents (2026-12-17, D-155: SON MANCAP award) have nothing private to hide: they are published as a full
// WebP plus a thumbnail. `--only <slug>` re-prepares one document and keeps the others' manifest entries.
// macOS only (uses scripts/pdf-pages.swift with the built-in PDFKit). Run: node scripts/prepare-certificates.mjs
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DPI = 200;
// Boxes are fractions of the page (x, y, width, height), measured on 150 dpi renders and checked visually.
const px = (x, y, w, h) => [x / 1240, y / 1754, w / 1240, h / 1754];
const documents = [
  {
    slug: 'nafdac-registration-01-3901l',
    source: 'certificate/ROCK TAMA TABLE WATER CERTIFICATE.pdf',
    redact: {
      1: { tin: px(780, 208, 275, 52), qr: px(210, 1140, 175, 185), signature: px(665, 1125, 390, 125) },
      2: { tin: px(780, 186, 275, 52), qr: px(198, 1025, 175, 180), signature: px(668, 1015, 385, 120) },
    },
  },
  {
    slug: 'lab-analysis-table-water-75cl-2026-11',
    source: 'certificate/ROCK TAMA TABLE WATER.pdf',
    redact: { 2: { signature: px(180, 1350, 300, 80) } },
  },
  {
    slug: 'lab-analysis-raw-water-2026-11',
    source: 'certificate/ROCK TAMA RAW WATER.pdf',
    redact: { 2: { signature: px(245, 1498, 345, 105) } },
  },
  {
    // D-165: NEPC Exporters' Registration Certificate (Pillar Pole Limited), shown on /export. Only the signature is private.
    slug: 'nepc-exporter-registration-0046446',
    source: 'certificate/PILLAR POLE LIMITED-certificate.pdf',
    redact: { 1: { signature: px(822, 1432, 222, 100) } },
  },
  {
    // D-169: Kazlat Public Analysts (ISO/IEC 17025) treated water, Cert. No. 4050: pages 3-4 of the owner's
    // "PILLAR POLE WATER REPORTS.pdf" (raw water pages 1-2 stay private, owner choice).
    slug: 'lab-analysis-treated-water-kazlat-4050-2026-11',
    source: 'certificate/ROCK TAMA TREATED WATER KAZLAT 2026-11.pdf',
    redact: {
      1: { signature: px(285, 1418, 190, 110), qr: px(1118, 1572, 123, 150) },
      2: { signature: px(278, 902, 170, 125), qr: px(1088, 1572, 145, 145) },
    },
  },
];

const images = [
  { slug: 'son-mancap-award-2026', source: 'certificate/image.png' },
];
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;

const work = await mkdtemp(join(tmpdir(), 'rocktama-certificates-'));
await mkdir('public/certificates', { recursive: true });
await mkdir('public/images/certificates', { recursive: true });
const manifest = [];

try {
  for (const doc of documents.filter(entry => !only || entry.slug === only)) {
    const input = await readFile(doc.source);
    const rendered = execFileSync('swift', ['scripts/pdf-pages.swift', 'render', doc.source, join(work, doc.slug), String(DPI)], { encoding: 'utf8' })
      .trim().split('\n').map(line => line.split(' ')[0]);
    const pages = [];
    for (const [index, pagePath] of rendered.entries()) {
      const { width, height } = await sharp(pagePath).metadata();
      const boxes = Object.entries(doc.redact[index + 1] ?? {});
      const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${boxes.map(([, [x, y, w, h]]) =>
        `<rect x="${Math.floor(x * width)}" y="${Math.floor(y * height)}" width="${Math.ceil(w * width)}" height="${Math.ceil(h * height)}" fill="#1f2a24"/>`).join('')}</svg>`;
      const redacted = await sharp(pagePath).flatten({ background: '#ffffff' }).composite([{ input: Buffer.from(overlay) }]).toBuffer();
      const jpeg = join(work, `${doc.slug}-${index + 1}.jpg`);
      await sharp(redacted).jpeg({ quality: 78, mozjpeg: true }).toFile(jpeg);
      pages.push(jpeg);
      if (index === 0) {
        const thumb = `public/images/certificates/${doc.slug}.webp`;
        const info = await sharp(redacted).resize({ width: 720 }).webp({ quality: 80, effort: 6 }).toFile(thumb);
        manifest.push({ slug: doc.slug, thumbnail: { path: thumb, width: info.width, height: info.height, bytes: info.size } });
      }
    }
    const pdf = `public/certificates/${doc.slug}.pdf`;
    execFileSync('swift', ['scripts/pdf-pages.swift', 'assemble', pdf, String(DPI), ...pages]);
    const output = await readFile(pdf);
    Object.assign(manifest.at(-1), {
      source: doc.source, sourceSha256: createHash('sha256').update(input).digest('hex'), sourceBytes: input.length,
      pdf: { path: pdf, pages: pages.length, bytes: output.length, dpi: DPI, textLayer: false },
      redacted: Object.fromEntries(Object.entries(doc.redact).map(([page, boxes]) => [page, Object.keys(boxes)])),
    });
  }
  for (const doc of images.filter(entry => !only || entry.slug === only)) {
    const input = await readFile(doc.source);
    const full = `public/certificates/${doc.slug}.webp`;
    const fullInfo = await sharp(input).flatten({ background: '#ffffff' }).webp({ quality: 85, effort: 6 }).toFile(full);
    const thumb = `public/images/certificates/${doc.slug}.webp`;
    const info = await sharp(input).flatten({ background: '#ffffff' }).resize({ width: 720 }).webp({ quality: 80, effort: 6 }).toFile(thumb);
    manifest.push({
      slug: doc.slug, thumbnail: { path: thumb, width: info.width, height: info.height, bytes: info.size },
      source: doc.source, sourceSha256: createHash('sha256').update(input).digest('hex'), sourceBytes: input.length,
      image: { path: full, width: fullInfo.width, height: fullInfo.height, bytes: fullInfo.size }, redacted: {},
    });
  }
} finally {
  await rm(work, { recursive: true, force: true });
}

const manifestPath = 'docs/assets/certificates-manifest.json';
const previous = only ? JSON.parse(await readFile(manifestPath, 'utf8')).documents.filter(entry => entry.slug !== only) : [];
const order = [...documents, ...images].map(entry => entry.slug);
await writeFile(manifestPath, JSON.stringify({
  status: 'Owner-supplied certificates, redacted for publication (TIN, QR codes, signatures). Originals are private and git-ignored.',
  documents: [...previous, ...manifest].sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug)),
}, null, 2) + '\n');
console.log(JSON.stringify(manifest, null, 2));
