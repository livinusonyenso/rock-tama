/**
 * Web copies of the owner's blue-cap artwork in public/images/herob (D-167).
 * Originals in public/images/herob are never modified; output goes to public/images/herob/site/.
 *
 * - Bottles: trimmed to their visible edges and resized (the originals carry wide transparent margins).
 * - carton-24x750: "image copy 8.png" (printed 24 × 75CL). Statements without evidence in
 *   content/claims.ts are removed; the three lab-backed lines stay (odourless, heavy metals, pathogens).
 * - pack-12x750, pack-12x1-5l, pallet, wholesale-hero: composites built from those cut-outs because
 *   no supplied image exists yet. Concepts only, to be replaced when real photographs arrive.
 *
 * Run: node scripts/prepare-herob-images.mjs
 */
import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const SRC = "public/images/herob";
const OUT = `${SRC}/site`;
await mkdir(OUT, { recursive: true });

const trimmed = (file, height) =>
  sharp(`${SRC}/${file}`).trim({ background: "#00000000", threshold: 10 }).resize({ height, withoutEnlargement: true }).png().toBuffer();
const save = async (name, input, opts = {}) => {
  const info = await sharp(input).webp({ quality: 86, alphaQuality: 100, effort: 6, ...opts }).toFile(`${OUT}/${name}`);
  console.log(name.padEnd(22), `${info.width}x${info.height}`, `${Math.round(info.size / 1024)} KB`);
};

// 1. Bottles and occasion labels.
for (const [file, name] of [
  ["bottle-750ml-rock-tama.webp", "bottle-750ml.webp"],
  ["bottle-750ml.webp", "bottle-750ml-alt.webp"],
  ["bottle-1-5l.webp", "bottle-1-5l.webp"],
  ["wedding edition webp.webp", "wedding.webp"],
  ["memorial copy.webp", "memorial.webp"],
  ["coronation green.png", "coronation.webp"],
]) await save(name, await trimmed(file, 1200));

// 2. 24 × 75 cl carton without unregistered statements.
const cartonFile = `${SRC}/image copy 8.png`;
const line = (n) => 867 + n * 51; // centre of bullet line n (0-based) in the source
const strip = (n) => sharp(cartonFile).extract({ left: 1100, top: line(n) - 25, width: 880, height: 50 }).png().toBuffer();
const kept = [1, 3, 4]; // odourless at source, heavy metals not detected, pathogens absent at source
const white = (w, h) => sharp({ create: { width: w, height: h, channels: 4, background: "#ffffff" } }).png().toBuffer();
const caption = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="60"><g font-family="Helvetica, Arial, sans-serif" font-size="19" letter-spacing="2" fill="#0b2a5b" text-anchor="middle">` +
  `<text x="110" y="24">NANKA,</text><text x="110" y="50">NIGERIA</text></g></svg>`,
);
const carton = await sharp(cartonFile)
  .composite([
    { input: await white(890, 380), left: 1095, top: line(0) - 30 },
    ...(await Promise.all(kept.map(async (n, i) => ({ input: await strip(n), left: 1100, top: line(i) - 25 })))),
    { input: await white(220, 60), left: 435, top: 848 }, // "FROM PROTECTED SPRINGS" (no evidence) → place name
    { input: caption, left: 435, top: 846 },
  ])
  .png().toBuffer();
await save("carton-24x750.webp", await sharp(carton).trim({ background: "#00000000", threshold: 10 }).resize({ width: 1600 }).png().toBuffer());

// 3. Bottle groups.
const shadow = (w, h) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><radialGradient id="s"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs><ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" fill="url(#s)"/></svg>`);
async function group(file, rows, perRow, bottleHeight) {
  const base = await sharp(`${SRC}/${file}`).trim({ background: "#00000000", threshold: 10 }).resize({ height: bottleHeight }).png().toBuffer();
  const { width: bw } = await sharp(base).metadata();
  const step = Math.round(bw * 0.9);
  const rowRise = Math.round(bottleHeight * 0.09);
  const shift = (r) => (r % 2) * Math.round(step / 2); // staggered rows, back rows peek between front bottles
  const W = step * (perRow - 1) + bw + Math.round(step / 2) + 40;
  const H = bottleHeight + rowRise * (rows - 1) + 80;
  const layers = [{ input: shadow(W - 20, 90), left: 10, top: H - 100 }];
  for (let r = rows - 1; r >= 0; r--) { // back rows first
    const tone = await sharp(base).modulate({ brightness: 1 - r * 0.1 }).png().toBuffer();
    for (let c = 0; c < perRow; c++) layers.push({ input: tone, left: 20 + c * step + shift(r), top: 20 + rowRise * (rows - 1 - r) });
  }
  return sharp({ create: { width: W, height: H, channels: 4, background: "#00000000" } }).composite(layers).png().toBuffer();
}
// D-169: the owner's sample bottle (rock-tama-bottle.webp) is the 750 ml reference from now on.
await save("pack-12x750.webp", await group("rock-tama-bottle.webp", 2, 6, 900));
await save("pack-12x1-5l.webp", await group("bottle-1-5l.webp", 3, 4, 900));

// 4. Pallet of 24 × 75 cl cartons (front elevation), then the wholesale hero scene.
const face = await sharp(carton).extract({ left: 395, top: 205, width: 1645, height: 1040 }).resize({ width: 380 }).png().toBuffer();
const { height: fh } = await sharp(face).metadata();
const cols = 3, rows = 4, gap = 4, palletH = 70;
const PW = cols * 380 + (cols - 1) * gap + 40, PH = rows * fh + (rows - 1) * gap + palletH + 70;
const boxes = [];
for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
  const shade = await sharp(face).modulate({ brightness: 0.9 + 0.1 * (r / (rows - 1)) }).png().toBuffer();
  boxes.push({ input: shade, left: 20 + c * (380 + gap), top: 20 + r * (fh + gap) });
}
const stackW = cols * 380 + (cols - 1) * gap, stackH = rows * fh + (rows - 1) * gap;
const D = 150, R = 75; // oblique depth: right and up
const X0 = 20, Y0 = 20 + R; // front face origin
const W3 = PW + D, H3 = PH + R;
const fx = (c) => X0 + c * (380 + gap), fy = (r) => Y0 + r * (fh + gap);
let faces = `<defs><linearGradient id="top" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#eef2f8"/><stop offset="1" stop-color="#d9e1ec"/></linearGradient><linearGradient id="side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#c3cedd"/><stop offset="1" stop-color="#a9b7ca"/></linearGradient></defs>`;
faces += `<polygon points="${X0},${Y0} ${X0 + stackW},${Y0} ${X0 + stackW + D},${Y0 - R} ${X0 + D},${Y0 - R}" fill="url(#top)" stroke="#9fb0c6" stroke-width="2"/>`;
faces += `<polygon points="${X0 + stackW},${Y0} ${X0 + stackW + D},${Y0 - R} ${X0 + stackW + D},${Y0 + stackH - R} ${X0 + stackW},${Y0 + stackH}" fill="url(#side)" stroke="#9fb0c6" stroke-width="2"/>`;
for (let c = 1; c < cols; c++) { const x = fx(c) - gap / 2; faces += `<line x1="${x}" y1="${Y0}" x2="${x + D}" y2="${Y0 - R}" stroke="#9fb0c6" stroke-width="3"/>`; }
for (let r = 1; r < rows; r++) { const y = fy(r) - gap / 2; faces += `<line x1="${X0 + stackW}" y1="${y}" x2="${X0 + stackW + D}" y2="${y - R}" stroke="#8a9bb2" stroke-width="3"/>`; }
faces += `<line x1="${X0 + D / 2}" y1="${Y0 - R / 2}" x2="${X0 + stackW + D / 2}" y2="${Y0 - R / 2}" stroke="#b9c6d8" stroke-width="2"/>`;
const facesSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W3}" height="${H3}">${faces}</svg>`);
const boxes3 = boxes.map((b) => ({ ...b, top: b.top + R }));
const wrap = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${stackW}" height="${stackH}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset=".6" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="none" stroke="#9fb0c6" stroke-width="3"/></svg>`);
const pallet = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W3}" height="${palletH + R}">` +
  `<polygon points="10,${R} ${PW - 10},${R} ${PW - 10 + D},0 ${10 + D},0" fill="#d8b47c"/>` +
  `<polygon points="${PW - 10},${R} ${PW - 10 + D},0 ${PW - 10 + D},${palletH} ${PW - 10},${palletH + R}" fill="#9c7444"/>` +
  `<rect x="10" y="${R}" width="${PW - 20}" height="18" fill="#c9a36b"/><rect x="10" y="${R + palletH - 18}" width="${PW - 20}" height="18" fill="#b48a52"/>` +
  [0, 0.5, 1].map((p) => `<rect x="${10 + p * (PW - 110)}" y="${R + 18}" width="90" height="${palletH - 36}" fill="#a57c47"/>`).join("") + `</svg>`);
const palletImg = await sharp({ create: { width: W3, height: H3, channels: 4, background: "#00000000" } })
  .composite([{ input: shadow(W3, 70), left: 0, top: H3 - 80 }, { input: pallet, left: 0, top: Y0 + stackH - R }, { input: facesSvg, left: 0, top: 0 }, ...boxes3, { input: wrap, left: X0, top: Y0 }])
  .png().toBuffer();
await save("pallet-24x750.webp", palletImg);

const SW = 2400, SH = 1100;
const scene = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}"><defs>` +
  `<linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c3a30"/><stop offset=".68" stop-color="#2f5446"/><stop offset=".68" stop-color="#9aa39c"/><stop offset="1" stop-color="#6f7a73"/></linearGradient>` +
  `<radialGradient id="l" cx=".72" cy=".35" r=".55"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>` +
  `<rect width="100%" height="100%" fill="url(#w)"/><rect width="100%" height="100%" fill="url(#l)"/></svg>`);
const palletScaled = await sharp(palletImg).resize({ height: 900 }).png().toBuffer();
const { width: psw } = await sharp(palletScaled).metadata();
await save("wholesale-hero.webp", await sharp(scene).composite([{ input: palletScaled, left: Math.round(SW * 0.72 - psw / 2), top: SH - 900 - 40 }]).png().toBuffer());
