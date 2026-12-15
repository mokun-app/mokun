// Renders every App Store image from the plain simulator captures and the brand's own art:
//   header.jpg            5244 × 2950  product page header (a portrait phone shows its centre)
//   search-results.jpg    3840 × 2560  the card in App Store search
//   screenshots/6.3-inch  1206 × 2622  the required screenshot size
//   screenshots/6.9-inch  1320 × 2868  the optional large size
//   node packages/ios-gui/store/store-art.mjs
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const store = dirname(fileURLToPath(import.meta.url));
const site = pathToFileURL(join(store, "../../../marketing/mokun_website/assets/")).href;
const capture = (name) => pathToFileURL(join(store, "screenshots/captures", name)).href;

const STROKE = `<svg viewBox="0 0 200 14" preserveAspectRatio="none"><path d="M3 9 C 28 4, 50 12, 82 7 S 138 3, 166 8 S 190 10, 197 5" /></svg>`;
const marked = (text) =>
  text.replace(/\*(.+?)\*/, (_, word) => `<span class="mark">${word}${STROKE}</span>`);

/** A phone `width` px wide around a capture; bezel and corners follow from the width. */
const phone = (name, width, place) =>
  `<div class="phone" style="--w:${width}px;${place}"><img src="${capture(name)}" /></div>`;

const page = (width, height, ground, body) => `<!doctype html><style>
@font-face{font-family:Pagella;src:url(${site}fonts/pagella-400.woff2)}
@font-face{font-family:Pagella;font-style:italic;src:url(${site}fonts/pagella-400i.woff2)}
*{margin:0;box-sizing:border-box}
body{width:${width}px;height:${height}px;overflow:hidden;position:relative;font-family:Pagella;
  --ground:${ground.ground};--ink:${ground.ink};--print:${ground.print};--bezel:${ground.bezel ?? "#1f1410"};background:var(--ground);color:var(--ink)}
body::before{content:"";position:absolute;inset:0;background:url(${site}img/grain.png) 0 0/480px;opacity:${ground.grain}}
.phone{position:absolute;width:var(--w);padding:calc(var(--w)*.031);border-radius:calc(var(--w)*.163);
  background:var(--bezel);box-shadow:calc(var(--w)*.04) calc(var(--w)*.04) 0 var(--print)}
.phone img{display:block;width:100%;border-radius:calc(var(--w)*.132)}
h1{position:absolute;font-weight:400;letter-spacing:-.02em;line-height:1.08;text-wrap:balance}
.mark{position:relative;display:inline-block;font-style:italic}
.mark svg{position:absolute;left:-4%;bottom:-.14em;width:108%;height:.28em;overflow:visible}
.mark path{fill:none;stroke:currentColor;stroke-width:4px;stroke-linecap:round}
.cup{position:absolute}
</style>${body}`;

const APRICOT = { ground: "#eba06a", ink: "#1f1410", print: "#ffffff", grain: 0.5 };
const PAPER = { ground: "#fcf8f0", ink: "#1f1410", print: "#eba06a", grain: 0.35 };
const INK = { ground: "#1f1410", ink: "#fbf3ea", print: "#eba06a", bezel: "#57433a", grain: 0 };

const SCREENS = [
  ["01-chat.png", APRICOT, "Your own AI agent in your *pocket*"],
  ["03-working.png", PAPER, "Watch it work and *steer* it on the way"],
  ["02-table.png", INK, "The answer comes with a *table*"],
  ["04-chats.png", APRICOT, "Every chat and project from your *computer*"]
];
const SCREEN = { width: 1320, height: 2868 };

const jobs = [
  {
    out: "header.jpg",
    width: 2622,
    height: 1475,
    scale: 2,
    html: page(
      2622,
      1475,
      APRICOT,
      phone("02-table.png", 560, "left:330px;top:800px;transform:rotate(-5deg)") +
        phone("04-chats.png", 560, "left:1732px;top:800px;transform:rotate(5deg)") +
        phone("01-chat.png", 650, "left:986px;top:500px") +
        `<img class="cup" style="left:1101px;top:100px;width:420px" src="${site}img/hand/cup.svg" />`
    )
  },
  {
    out: "search-results.jpg",
    width: 1920,
    height: 1280,
    scale: 2,
    html: page(
      1920,
      1280,
      APRICOT,
      `<h1 style="left:130px;top:400px;width:900px;font-size:148px">${marked("Your own AI agent in your *pocket*")}</h1>` +
        phone("01-chat.png", 640, "left:1130px;top:330px") +
        `<img class="cup" style="left:1280px;top:20px;width:340px" src="${site}img/hand/cup.svg" />`
    )
  },
  ...SCREENS.flatMap(([name, ground, title], i) =>
    [
      ["6.3-inch", 1206, 2622],
      ["6.9-inch", 1320, 2868]
    ].map(([folder, width, height]) => ({
      out: `screenshots/${folder}/${i + 1}-${name.slice(3)}`,
      width,
      height,
      scale: 1,
      html: page(
        SCREEN.width,
        SCREEN.height + 4,
        ground,
        `<h1 style="left:90px;right:90px;top:150px;font-size:118px;text-align:center">${marked(title)}</h1>` +
          phone(name, 1010, "left:155px;top:560px")
      ).replace("<style>", `<style>html{zoom:${width / SCREEN.width}}`)
    }))
  )
];

const scratch = join(store, ".art.html");
const browser = await chromium.launch();
try {
  for (const { out, width, height, scale, html } of jobs) {
    mkdirSync(dirname(join(store, out)), { recursive: true });
    writeFileSync(scratch, html);
    const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
    await tab.goto(pathToFileURL(scratch).href, { waitUntil: "networkidle" });
    await tab.evaluate(() => document.fonts.ready);
    const jpeg = out.endsWith(".jpg");
    await tab.screenshot({
      path: join(store, out),
      ...(jpeg ? { type: "jpeg", quality: 92 } : {})
    });
    await tab.close();
    console.log(out);
  }
} finally {
  await browser.close();
  rmSync(scratch, { force: true });
}
