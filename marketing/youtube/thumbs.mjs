// Renders the Shorts' thumbnails: out/thumbs/<n>-<id>.png, 2160×3840 as YouTube recommends.
//   node marketing/youtube/thumbs.mjs [id…]       all or some, plus a sheet at the size of a phone
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ORDER } from "./order.js";
import { serveRepo } from "./serve.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "out", "thumbs");
mkdirSync(out, { recursive: true });
const wanted = process.argv.slice(2);
const { root, close } = await serveRepo();
const browser = await chromium.launch();
const file = (id) => join(out, `${ORDER.indexOf(id) + 1}-${id}.png`);

for (const id of wanted.length > 0 ? wanted : ORDER) {
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1920 },
    deviceScaleFactor: 2
  });
  page.on("pageerror", (e) => console.error(`${id}: ${e.message}`));
  await page.goto(`${root}thumbs.html?id=${id}`);
  await page.waitForSelector("body[data-ready]", { state: "attached" });
  writeFileSync(file(id), await page.screenshot());
  await page.close();
}

// What a channel page on a phone makes of them: small, and cut to 4:5 in the lower row.
const sheet = await browser.newPage({ viewport: { width: 2510, height: 620 } });
const row = (h) =>
  `<div style="display:flex;gap:10px;margin:10px">${ORDER.map((id) => `<img src="data:image/png;base64,${readFileSync(file(id)).toString("base64")}" style="width:168px;height:${h}px;object-fit:cover;border-radius:10px">`).join("")}</div>`;
await sheet.setContent(`<body style="margin:0;background:#fff">${row(299)}${row(210)}`);
writeFileSync(join(out, "sheet.png"), await sheet.screenshot());
await browser.close();
close();
