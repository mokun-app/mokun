// Renders the site's raster images from its own sources:
//   assets/img/grain.png              the paper specks (the installer's and disk image's filter)
//   assets/img/favicon.png            64 px, and apple-touch-icon.png 180 px, from hand/app-icon.svg
//   assets/img/og.png                 the social card (1200 × 630), from the page copy
//   ../github-social-preview.png      the same card at GitHub's 1280 × 640, uploaded by hand
//                                     in the repository's Settings → Social preview
//   node marketing/mokun_website/tools/brand.mjs
import { chromium } from "playwright";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import en from "./copy/en.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const img = (name) => join(root, "assets/img", name);

// The specks of packages/swift-gui/dmg/background.svg: same turbulence, same seed, ink only.
const GRAIN = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">
  <filter id="paper" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" stitchTiles="stitch" />
    <feColorMatrix type="matrix" values="0 0 0 0 0.12  0 0 0 0 0.08  0 0 0 0 0.06  6 0 0 0 -4.1" />
  </filter>
  <rect width="240" height="240" filter="url(#paper)" />
</svg>`;

const stroke = `<svg viewBox="0 0 200 14" preserveAspectRatio="none"><path d="M3 9 C 28 4, 50 12, 82 7 S 138 3, 166 8 S 190 10, 197 5" /></svg>`;

const card = (
  copy,
  suffix,
  width = 1200,
  height = 630
) => `<!doctype html><html lang="${copy.lang}"><head><style>
@font-face{font-family:Pagella;src:url(assets/fonts/pagella-400.woff2)}
@font-face{font-family:Pagella;font-style:italic;src:url(assets/fonts/pagella-400i.woff2)}
@font-face{font-family:Geist;font-weight:100 900;src:url(assets/fonts/geist.woff2)}
*{margin:0;box-sizing:border-box}
body{width:${width}px;height:${height}px;overflow:hidden;position:relative;background:#eba06a;color:#1f1410;font-family:Geist}
body::before{content:"";position:absolute;inset:0;background:url(assets/img/grain.png) 0 0/240px;opacity:.5}
.brand{position:absolute;left:64px;top:56px;display:flex;align-items:center;gap:14px}
.brand img{width:56px;height:56px}
.brand img.word{width:auto;height:30px;margin-top:4px}
h1{position:absolute;left:64px;top:150px;width:620px;font:400 54px/1.12 Pagella;letter-spacing:-.015em}
.mark{position:relative;display:inline-block;font-style:italic}
.nobr{white-space:nowrap}
.mark svg{position:absolute;left:-4%;bottom:-.12em;width:108%;height:.3em;overflow:visible}
.mark path{fill:none;stroke:#1f1410;stroke-width:4px;stroke-linecap:round}
p{position:absolute;left:64px;bottom:56px;width:560px;font-size:20px;line-height:1.45}
.frame{position:absolute;left:668px;top:132px;width:760px;border:2.5px solid #1f1410;border-radius:18px;background:#fff}
.frame::before{content:"";position:absolute;inset:-2.5px;z-index:-1;transform:translate(12px,12px);border:2.5px solid #1f1410;border-radius:18px;background:#fff}
.frame img{display:block;width:100%;border-radius:16px}
.pet{position:absolute;left:1010px;top:24px;width:124px;z-index:2}
</style></head><body>
<div class="brand"><img src="assets/img/hand/app-icon.svg"><img class="word" src="assets/img/hand/wordmark.svg"></div>
<h1>${copy.hero.title.replace("{mark}", `<span class="mark">${copy.hero.mark}${stroke}</span>`)}</h1>
<p>${copy.ogDescription}</p>
<div class="frame"><img src="assets/img/shots/quotes-light${suffix}.webp"></div>
<img class="pet" src="assets/img/hand/cup.svg">
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage();

await page.setViewportSize({ width: 240, height: 240 });
await page.setContent(`<body style="margin:0;background:transparent">${GRAIN}</body>`);
await page.screenshot({ path: img("grain.png"), omitBackground: true });
console.log("grain.png");

const icon = readFileSync(img("hand/app-icon.svg"), "utf8");
for (const [file, px] of [
  ["favicon.png", 64],
  ["apple-touch-icon.png", 180]
]) {
  await page.setViewportSize({ width: px, height: px });
  await page.setContent(
    `<style>body{margin:0;background:transparent}svg{width:${px}px;height:${px}px;display:block}</style>${icon}`
  );
  await page.screenshot({ path: img(file), omitBackground: true });
  console.log(file);
}

// A file page may load the site's files; a setContent page may not.
const scratch = join(root, ".og.html");
await page.setViewportSize({ width: 1200, height: 630 });
for (const [copy, suffix] of [[en, ""]]) {
  writeFileSync(scratch, card(copy, suffix));
  await page.goto(pathToFileURL(scratch).href, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: img(`og${suffix}.png`) });
  console.log(`og${suffix}.png`);
}
await page.setViewportSize({ width: 1280, height: 640 });
writeFileSync(scratch, card(en, "", 1280, 640));
await page.goto(pathToFileURL(scratch).href, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: join(root, "..", "github-social-preview.png") });
console.log("github-social-preview.png");
rmSync(scratch);
await browser.close();
