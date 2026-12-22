// Renders the channel art: out/banner.png (2560×1440) and out/avatar.png (800×800).
//   node marketing/youtube/channel.mjs            both, plus the crops YouTube makes → out/crops/
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveRepo } from "./serve.mjs";

const out = join(dirname(fileURLToPath(import.meta.url)), "out");
mkdirSync(join(out, "crops"), { recursive: true });
const { root, close } = await serveRepo();
const browser = await chromium.launch();

async function shoot(query, width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(`${root}channel.html${query}`);
  await page.waitForSelector("body[data-ready]", { state: "attached" });
  return page;
}

const banner = await shoot("", 2560, 1440);
writeFileSync(join(out, "banner.png"), await banner.screenshot());
// A television shows all of it, a browser the middle strip, a phone the safe area.
for (const [name, width] of [
  ["desktop", 2560],
  ["tablet", 1855],
  ["phone", 1544]
]) {
  const clip = { x: (2560 - width) / 2, y: 508, width, height: 424 };
  writeFileSync(join(out, "crops", `banner-${name}.png`), await banner.screenshot({ clip }));
}

const avatar = await shoot("?avatar", 800, 800);
writeFileSync(join(out, "avatar.png"), await avatar.screenshot());
await avatar.setViewportSize({ width: 560, height: 240 });
await avatar.setContent(
  `<body style="margin:0;background:#fff;display:flex;gap:28px;align-items:center;padding:20px">${[176, 98, 48, 32, 24].map((s) => `<img src="${root}out/avatar.png" width="${s}" height="${s}" style="border-radius:50%">`).join("")}</body>`,
  { waitUntil: "networkidle" }
);
writeFileSync(join(out, "crops", "avatar-sizes.png"), await avatar.screenshot());

await browser.close();
close();
