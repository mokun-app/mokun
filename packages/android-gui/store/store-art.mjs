// Renders every Google Play image from the plain emulator captures and the brand's own art:
//   icon.png             512 × 512    store icon, full bleed (Play rounds the corners)
//   feature-graphic.png  1024 × 500   the wide image above the store entry
//   screenshots/phone    1440 × 2560  9:16
//   screenshots/tablet   2560 × 1440  16:9, for the 7-inch, the 10-inch and the Chromebook slot
//   node packages/android-gui/store/store-art.mjs
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";

const store = dirname(fileURLToPath(import.meta.url));
const root = join(store, "../../..");
const site = pathToFileURL(join(root, "marketing/mokun_website/assets/")).href;
const capture = (name) => pathToFileURL(join(store, "screenshots/captures", name)).href;

const STROKE = `<svg viewBox="0 0 200 14" preserveAspectRatio="none"><path d="M3 9 C 28 4, 50 12, 82 7 S 138 3, 166 8 S 190 10, 197 5" /></svg>`;
const marked = (text) =>
  text.replace(/\*(.+?)\*/, (_, word) => `<span class="mark">${word}${STROKE}</span>`);

/** A device `width` px wide around a capture; `kind` sets how thick the bezel and round the corners are. */
const device = (kind, name, width, place) =>
  `<div class="device ${kind}" style="--w:${width}px;${place}"><img src="${capture(name)}" /></div>`;

const page = (width, height, ground, body) => `<!doctype html><style>
@font-face{font-family:Pagella;src:url(${site}fonts/pagella-400.woff2)}
@font-face{font-family:Pagella;font-style:italic;src:url(${site}fonts/pagella-400i.woff2)}
*{margin:0;box-sizing:border-box}
body{width:${width}px;height:${height}px;overflow:hidden;position:relative;font-family:Pagella;
  --ground:${ground.ground};--ink:${ground.ink};--print:${ground.print};--bezel:${ground.bezel ?? "#1f1410"};background:var(--ground);color:var(--ink)}
body::before{content:"";position:absolute;inset:0;background:url(${site}img/grain.png) 0 0/480px;opacity:${ground.grain}}
.device{position:absolute;width:var(--w);padding:calc(var(--w)*var(--rim));border-radius:calc(var(--w)*var(--round));
  background:var(--bezel);box-shadow:var(--drop) var(--drop) 0 var(--print)}
.device img{display:block;width:100%;border-radius:calc(var(--w)*(var(--round) - var(--rim)))}
.phone{--rim:.024;--round:.115;--drop:calc(var(--w)*.04)}
.tablet{--rim:.018;--round:.034;--drop:calc(var(--w)*.016)}
h1{position:absolute;display:grid;align-content:center;font-weight:400;letter-spacing:-.02em;line-height:1.08;text-wrap:balance}
.mark{position:relative;display:inline-block;font-style:italic}
.mark svg{position:absolute;left:-4%;bottom:-.14em;width:108%;height:.28em;overflow:visible}
.mark path{fill:none;stroke:currentColor;stroke-width:4px;stroke-linecap:round}
.cup{position:absolute}
</style>${body}`;

const APRICOT = { ground: "#eba06a", ink: "#1f1410", print: "#ffffff", grain: 0.5 };
const PAPER = { ground: "#fcf8f0", ink: "#1f1410", print: "#eba06a", grain: 0.35 };
const INK = { ground: "#1f1410", ink: "#fbf3ea", print: "#eba06a", bezel: "#57433a", grain: 0 };

const PHONE = [
  ["01-chat.png", APRICOT, "Your own AI agent in your *pocket*"],
  ["02-approval.png", PAPER, "It asks before it *acts*"],
  ["03-working.png", APRICOT, "Watch it work and *steer* it on the way"],
  ["04-table.png", INK, "The answer comes with a *table*"],
  ["05-talk.png", PAPER, "Or just *talk* it through"],
  ["06-chats.png", APRICOT, "Every chat and project from your *computer*"]
];
const TABLET = [
  ["tablet-01-chat.png", APRICOT, "Your own AI agent, *wherever* you sit"],
  ["tablet-02-approval.png", PAPER, "It asks before it *acts*"],
  ["tablet-03-spreadsheet.png", APRICOT, "Ask for a file, get the *file*"],
  ["tablet-04-table.png", PAPER, "Chats on the left, the answer on the *right*"]
];

const icon = readFileSync(
  join(root, "marketing/mokun_website/assets/img/hand/app-icon.svg"),
  "utf8"
)
  .replace(/(<rect [^>]*?) rx="[^"]*"/, "$1")
  .replace("<svg ", `<svg width="512" height="512" style="display:block" `);

const jobs = [
  {
    out: "icon.png",
    width: 512,
    height: 512,
    html: `<!doctype html><body style="margin:0">${icon}</body>`
  },
  {
    out: "feature-graphic.png",
    width: 1024,
    height: 500,
    html: page(
      1024,
      500,
      APRICOT,
      `<h1 style="left:64px;top:148px;width:470px;font-size:78px"><span>${marked("Your own AI agent in your *pocket*")}</span></h1>` +
        device("phone", "01-chat.png", 300, "left:640px;top:150px") +
        `<img class="cup" style="left:708px;top:8px;width:160px" src="${site}img/hand/cup.svg" />`
    )
  },
  ...PHONE.map(([name, ground, title]) => ({
    out: `screenshots/phone/${name}`,
    width: 1440,
    height: 2560,
    html: page(
      1440,
      2560,
      ground,
      `<h1 style="left:110px;right:110px;top:110px;height:300px;font-size:122px;text-align:center"><span>${marked(title)}</span></h1>` +
        device("phone", name, 890, "left:275px;top:500px")
    )
  })),
  ...TABLET.map(([name, ground, title]) => ({
    out: `screenshots/tablet/${name.replace("tablet-", "")}`,
    width: 2560,
    height: 1440,
    html: page(
      2560,
      1440,
      ground,
      `<h1 style="left:100px;right:100px;top:70px;height:150px;font-size:112px;text-align:center"><span>${marked(title)}</span></h1>` +
        device("tablet", name, 1720, "left:420px;top:276px")
    )
  }))
];

const scratch = join(store, ".art.html");
const browser = await chromium.launch();
try {
  for (const { out, width, height, html } of jobs) {
    mkdirSync(dirname(join(store, out)), { recursive: true });
    writeFileSync(scratch, html);
    const tab = await browser.newPage({ viewport: { width, height } });
    await tab.goto(pathToFileURL(scratch).href, { waitUntil: "networkidle" });
    await tab.evaluate(() => document.fonts.ready);
    const shot = sharp(await tab.screenshot());
    // Play asks for a 32-bit icon; every other image must carry no alpha channel.
    await (out === "icon.png" ? shot.ensureAlpha() : shot.removeAlpha())
      .png({ compressionLevel: 9 })
      .toFile(join(store, out));
    await tab.close();
    console.log(out);
  }
} finally {
  await browser.close();
  rmSync(scratch, { force: true });
}
