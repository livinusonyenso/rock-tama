/**
 * Web copies of the owner's sample product designs (D-172), shown on /shop as "Coming soon".
 * Sources in docs/assets/source/samples are never modified; output goes to public/images/samples/.
 *
 * - infant-bottle: the source is a phone screenshot of the design. The crop removes the status bar,
 *   the viewer's close button and its download bar. The label art is unchanged.
 * - glass-carafe: used whole.
 *
 * Run: node scripts/prepare-sample-images.mjs
 */
import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const SRC = "docs/assets/source/samples";
const OUT = "public/images/samples";
await mkdir(OUT, { recursive: true });

const save = async (name, pipeline) => {
  const info = await pipeline.resize({ width: 900, withoutEnlargement: true }).webp({ quality: 84, effort: 6 }).toFile(`${OUT}/${name}`);
  console.log(name.padEnd(20), `${info.width}x${info.height}`, `${Math.round(info.size / 1024)} KB`);
};

await save("infant-bottle.webp", sharp(`${SRC}/infant-bottle-screenshot.png`).extract({ left: 80, top: 170, width: 1340, height: 1890 }));
await save("glass-carafe.webp", sharp(`${SRC}/glass-carafe.png`));
