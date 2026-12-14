#!/usr/bin/env node
/**
 * README screenshots — renders the Tauri SPA in the scripted capture harness and writes
 * `docs/images/*.webp`. Chat and Code use the website's story (`?parity=1&fixture=site`,
 * `src/test/fixtures/site-showcase.ts`), Design the design fixture; every name, amount
 * and page is invented. The Design gallery needs project covers; they are drawn here from
 * small invented pages and answered in place of `/parity-design/<project>-cover.jpg`.
 *
 * Usage: npm run dev (one shell) → node scripts/readme-screenshots.mjs
 * `MOKUN_CHROMIUM` points at a Chromium binary when Playwright's own is absent.
 */

import { chromium } from "playwright";
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(HERE, "../../../docs/images");
const BASE_URL = process.env.MOKUN_PARITY_URL || "http://localhost:1420";
const CHAT_WORKSPACE = "/Users/dev/Library/Application Support/mokun/Chat Workspace";
const CODE_WORKSPACE = "/Users/dev/Developer/linen-shop";

const executablePath = process.env.MOKUN_CHROMIUM;
const browser = await chromium.launch(executablePath ? { executablePath } : {});

const page_ = (body, css = "") => `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{width:1280px;height:800px;font-family:Georgia,serif;overflow:hidden;${css}}
h1{font-weight:600;letter-spacing:-.02em}.sans{font-family:system-ui,sans-serif}</style>${body}`;

const COVERS = {
  "deck-bikeshare-fixed": page_(
    `<div style="padding:120px 110px"><p class="sans" style="font-size:22px;letter-spacing:.2em;color:#16a34a">SEED ROUND · 2026</p>
     <h1 style="font-size:150px;line-height:1;margin-top:40px;color:#14123a">Ride<br>Vienna</h1>
     <p class="sans" style="font-size:34px;color:#555;margin-top:40px;max-width:700px">Shared bikes for the last mile — 400 stations by spring.</p></div>
     <div style="position:absolute;right:-120px;bottom:-160px;width:620px;height:620px;border-radius:50%;background:#312c85"></div>
     <div style="position:absolute;right:140px;bottom:120px;width:200px;height:200px;border-radius:50%;background:#16a34a"></div>`,
    "background:#f6f3ea;position:relative"
  ),
  "app-fitness": page_(
    `<div style="display:flex;gap:60px;justify-content:center;align-items:center;height:100%">
     ${[
       ["#e8efe6", "Move gently", "Short sessions that fit your day"],
       ["#f1e7dc", "Rest counts", "We plan recovery like training"],
       ["#e4e9f1", "Start small", "Three minutes is a good start"]
     ]
       .map(
         ([
           bg,
           t,
           s
         ]) => `<div style="width:300px;height:620px;border-radius:44px;background:${bg};padding:48px 32px;border:10px solid #1b1b1b;display:flex;flex-direction:column;justify-content:flex-end;gap:14px">
     <div style="width:120px;height:120px;border-radius:50%;background:#0f766e;opacity:.85;margin-bottom:auto"></div>
     <h1 style="font-size:40px;color:#134e4a">${t}</h1><p class="sans" style="font-size:20px;color:#555">${s}</p>
     <div class="sans" style="margin-top:24px;background:#134e4a;color:#fff;text-align:center;padding:16px;border-radius:30px;font-size:18px">Continue</div></div>`
       )
       .join("")}</div>`,
    "background:#faf7f2"
  ),
  "web-notes": page_(
    `<div class="sans" style="display:flex;justify-content:space-between;padding:36px 80px;font-size:22px;color:#333"><b>Jotter</b><span>Features · Pricing · Sign in</span></div>
     <div style="padding:90px 80px;text-align:center"><h1 style="font-size:86px;line-height:1.05;color:#1d1b4b">Notes that keep up<br>with your lectures</h1>
     <p class="sans" style="font-size:28px;color:#555;margin:34px auto;max-width:760px">Type, sketch and search everything you learn. Free for students.</p>
     <span class="sans" style="display:inline-block;background:#553f83;color:#fff;padding:20px 44px;border-radius:40px;font-size:24px">Get started</span></div>
     <div style="display:flex;gap:30px;padding:0 80px">${["Search", "Link ideas", "Export"].map((t) => `<div class="sans" style="flex:1;height:170px;border-radius:24px;background:#ece8f6;padding:30px;font-size:26px;color:#3b2f63">${t}</div>`).join("")}</div>`,
    "background:#fbfaff"
  ),
  "wire-recipes": page_(
    `<div style="display:flex;gap:70px;justify-content:center;align-items:center;height:100%">
     ${[0, 1, 2]
       .map(
         (
           i
         ) => `<div style="width:280px;height:560px;border:3px solid #333;border-radius:18px;padding:22px;background:#fff;display:flex;flex-direction:column;gap:16px">
     <div style="height:26px;width:60%;background:#ddd;border-radius:4px"></div>
     <div style="height:${i === 1 ? 230 : 150}px;border:3px solid #333;position:relative"><div style="position:absolute;inset:0;background:linear-gradient(to top right,transparent 49%,#333 50%,transparent 51%),linear-gradient(to bottom right,transparent 49%,#333 50%,transparent 51%)"></div></div>
     ${[90, 70, 80, 55].map((w) => `<div style="height:16px;width:${w}%;background:#e4e4e4;border-radius:4px"></div>`).join("")}
     <div style="margin-top:auto;height:46px;border:3px solid #333;border-radius:23px"></div></div>`
       )
       .join("")}</div>`,
    "background:#f4f4f1;background-image:radial-gradient(#cfcfc8 2px,transparent 2px);background-size:34px 34px"
  ),
  "dash-shop": page_(
    `<div class="sans" style="padding:50px 60px"><h1 style="font-size:40px;color:#111">Orders this week</h1>
     <div style="display:flex;gap:24px;margin:34px 0">${[
       ["Revenue", "€48.2k"],
       ["Orders", "1,284"],
       ["Returns", "2.1%"],
       ["Avg. basket", "€37.5"]
     ]
       .map(
         ([a, b]) =>
           `<div style="flex:1;background:#fff;border-radius:18px;padding:26px;border:1px solid #e5e5e5"><p style="color:#777;font-size:20px">${a}</p><p style="font-size:46px;font-weight:700;margin-top:10px">${b}</p></div>`
       )
       .join("")}</div>
     <div style="display:flex;gap:24px"><div style="flex:2;height:380px;background:#fff;border-radius:18px;border:1px solid #e5e5e5;padding:26px;display:flex;align-items:flex-end;gap:18px">${[40, 55, 48, 70, 64, 88, 76].map((h) => `<div style="flex:1;height:${h}%;background:#2f6feb;border-radius:8px 8px 0 0"></div>`).join("")}</div>
     <div style="flex:1;height:380px;background:#fff;border-radius:18px;border:1px solid #e5e5e5;display:flex;align-items:center;justify-content:center"><div style="width:220px;height:220px;border-radius:50%;background:conic-gradient(#2f6feb 0 55%,#f59e0b 55% 82%,#cbd5e1 82%)"><div style="margin:55px;width:110px;height:110px;border-radius:50%;background:#fff"></div></div></div></div></div>`,
    "background:#f3f5f9"
  )
};

/** Renders every cover once; the capture context answers the harness's cover requests with them. */
async function renderCovers() {
  const covers = new Map();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  for (const [id, html] of Object.entries(COVERS)) {
    await page.setContent(html);
    covers.set(`${id}-cover.jpg`, await page.screenshot({ type: "jpeg", quality: 80 }));
  }
  await page.close();
  return covers;
}

const VIEWPORT = { width: 1440, height: 900 };
const context = await browser.newContext({
  viewport: VIEWPORT,
  locale: "en-US",
  deviceScaleFactor: 2
});
const covers = await renderCovers();
await context.route("**/parity-design/*", (route) => {
  const body = covers.get(path.basename(new URL(route.request().url()).pathname));
  return body
    ? route.fulfill({ status: 200, contentType: "image/jpeg", body })
    : route.fulfill({ status: 404 });
});
const page = await context.newPage();
mkdirSync(OUT_DIR, { recursive: true });

async function boot(params) {
  const url = new URL(BASE_URL);
  for (const [key, value] of Object.entries({
    parity: "1",
    fontSize: "15",
    lang: "en",
    ...params
  })) {
    url.searchParams.set(key, value);
  }
  await page.goto(url.href, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
}

/** Full window → WebP, 2400 device pixels wide (GitHub shows it at most ~900 CSS px). */
async function shot(name) {
  await sharp(await page.screenshot())
    .resize({ width: 2400, withoutEnlargement: true })
    .webp({ quality: 84, effort: 6 })
    .toFile(path.join(OUT_DIR, `${name}.webp`));
  console.log(`[readme] ${name}`);
}

/** Scrolls the Design start page (the nearest scrollable ancestor of its heading). */
async function scrollDesignStart(top) {
  await page.evaluate((y) => {
    const heading = [...document.querySelectorAll("*")].find(
      (el) => el.children.length === 0 && el.textContent === "What should we create?"
    );
    for (let el = heading; el; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 10) {
        el.scrollTop = y;
        break;
      }
    }
  }, top);
  await page.waitForTimeout(500);
}

const site = (scene, theme, extra = {}) => ({
  fixture: "site",
  scene,
  surface: scene === "code" ? "code" : "chat",
  theme,
  workspace: scene === "code" ? CODE_WORKSPACE : CHAT_WORKSPACE,
  ...extra
});

try {
  for (const theme of ["light", "dark"]) {
    await boot(site("quotes", theme));
    await shot(`chat-${theme}`);
    await boot(site("receipts", theme));
    await shot(`files-${theme}`);
    await boot(site("code", theme));
    await shot(`code-${theme}`);
    await boot({ fixture: "design", surface: "design", theme });
    await scrollDesignStart(930);
    await shot(`design-${theme}`);
    for (const platform of ["windows", "linux"]) {
      await boot(site("quotes", theme, { platform }));
      await shot(`${platform}-${theme}`);
    }
  }
} finally {
  await browser.close();
}
