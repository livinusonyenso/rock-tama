import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const assets = [];
for (const [filename, output, bottle] of [
  // Blue-cap bottles supplied by the owner on 2026-12-23 (D-166). Earlier sources stay archived alongside.
  ['blue-bottle-750ml.webp', 'bottle-750ml-rock-tama.webp', true],
  ['blue-bottle-1-5l.webp', 'bottle-1-5l.webp', true],
  ['blue-wedding-edition.webp', 'wedding.webp', true],
  ['waterfall-bg-2x.webp', 'waterfall-bg.webp', false],
  ['blue-memorial.webp', 'memorial.webp', true],
  ['blue-coronation.png', 'coronation.webp', true],
]) {
  const source = `docs/assets/source/hero-carousel/${filename}`;
  const input = await readFile(source);
  const metadata = await sharp(input).metadata();
  let pipeline = sharp(input).rotate().toColourspace('srgb');
  if (bottle) pipeline = pipeline.trim({ background: '#00000000', threshold: 10 }).resize({ height: 1200, withoutEnlargement: true });
  const { data, info } = await pipeline.webp({ quality: 88, alphaQuality: 100, effort: 6 }).toBuffer({ resolveWithObject: true });
  await writeFile(`public/images/hero/${output}`, data);
  assets.push({ source, sourceWidth: metadata.width, sourceHeight: metadata.height, sourceAlpha: metadata.hasAlpha, sha256: createHash('sha256').update(input).digest('hex'), output: `/images/hero/${output}`, width: info.width, height: info.height, alpha: (await sharp(data).metadata()).hasAlpha, bytes: data.length });
}
await writeFile('docs/assets/hero-carousel-manifest.json', JSON.stringify({ status: 'Supplied concept artwork; not evidence of availability or printed claims. Blue-cap bottle artwork supplied by the owner on 2026-12-23 (D-166); wedding, memorial and coronation remain label concepts pending approval.', assets }, null, 2) + '\n');
console.log(assets);
