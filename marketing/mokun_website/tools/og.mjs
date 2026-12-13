// Renders the social preview cards assets/img/og.png and og-de.png (1200×630) from the
// site's own fonts, logo and app screenshots.   node marketing/mokun_website/tools/og.mjs
import { chromium } from "playwright";
import { rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CARDS = [
  {
    suffix: "",
    title: "An AI workspace<br>on your own computer.",
    line: "Free and open source. Mac, Windows, Linux, iPhone and your own Chrome — with the model you choose."
  },
  {
    suffix: "-de",
    title: "Ein KI-Arbeitsplatz<br>auf deinem eigenen Computer.",
    line: "Kostenlos und Open Source. Mac, Windows, Linux, iPhone und dein Chrome — mit dem Modell deiner Wahl."
  }
];
const html = ({ suffix, title, line }) => `<!doctype html><html><head><style>
@font-face{font-family:Pagella;src:url(assets/fonts/pagella-400.woff2)}
@font-face{font-family:Pagella;font-style:italic;src:url(assets/fonts/pagella-400i.woff2)}
@font-face{font-family:Geist;font-weight:100 900;src:url(assets/fonts/geist.woff2)}
*{margin:0;box-sizing:border-box}
body{width:1200px;height:630px;overflow:hidden;position:relative;background:linear-gradient(170deg,#fde2c6,#fbc897 55%,#f6b07a);font-family:Geist}
.glow{position:absolute;inset:0;background:radial-gradient(40% 55% at 78% 70%,rgba(247,160,102,.45),transparent 70%),radial-gradient(35% 45% at 10% 0%,rgba(247,160,102,.22),transparent 70%)}
.text{position:absolute;left:72px;top:84px;width:590px;z-index:1}
.brand{display:flex;align-items:center;gap:14px;font-family:Pagella;font-size:34px;color:#2a1a0e}
.brand img{width:64px;height:64px;border-radius:16px;box-shadow:0 12px 26px -10px rgba(160,80,20,.5)}
h1{font-family:Pagella;font-weight:400;font-size:50px;line-height:1.04;letter-spacing:-.015em;color:#2a1a0e;margin-top:44px}

p{margin-top:24px;max-width:500px;font-size:22px;line-height:1.45;color:#3a3836}
.phone{position:absolute;left:640px;top:318px;width:180px;border-radius:26px;border:6px solid #0d0a08;box-shadow:0 30px 60px -20px rgba(0,0,0,.6)}
.shot{position:absolute;left:690px;top:110px;width:820px;border-radius:14px;border:1px solid #d8d7d3;box-shadow:0 40px 80px -30px rgba(120,62,18,.45);overflow:hidden}
</style></head><body><div class="glow"></div>
<div class="text"><div class="brand"><img src="assets/img/logo-256.png">Mokun</div>
<h1>${title}</h1>
<p>${line}</p></div>
<img class="shot" src="assets/img/shots/quotes-light${suffix}.webp"><img class="phone" src="assets/img/shots/phone-chat-dark${suffix}.webp"></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
// A file page may load the site's files; a setContent page may not.
const scratch = join(root, ".og.html");
for (const card of CARDS) {
  writeFileSync(scratch, html(card));
  await page.goto(pathToFileURL(scratch).href, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(root, `assets/img/og${card.suffix}.png`) });
  console.log(`og${card.suffix}.png`);
}
rmSync(scratch);
await browser.close();
