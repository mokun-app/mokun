// Renders the Chrome Web Store images into store/: screenshots of the built connect and manage pages
// (with a Chrome API stub and invented tabs), the 440x280 promo tile and the 1400x560 marquee. Needs the Playwright
// Chromium of the repo (`playwright` is a dependency of the runtime) and a build of the extension.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const out = path.join(root, "store/images");
const { chromium } = createRequire(import.meta.url)("playwright");

if (!existsSync(path.join(dist, "manifest.json"))) {
  execFileSync(process.execPath, [path.join(root, "scripts/build.mjs")], { stdio: "inherit" });
}
mkdirSync(out, { recursive: true });

const LANGUAGES = ["en", "de"];
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png"
};

function serveDist() {
  const server = http.createServer((request, response) => {
    const file = path.join(dist, new URL(request.url, "http://x").pathname);
    if (!file.startsWith(dist) || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "content-type": MIME[path.extname(file)] ?? "application/octet-stream"
    });
    response.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// Invented pages: none of this is real browsing data.
const TABS = [
  { id: 11, title: "Project plan", url: "https://example.com/plan" },
  { id: 12, title: "Design review notes", url: "https://example.com/design-review" },
  { id: 13, title: "Travel itinerary", url: "https://example.com/trip" },
  { id: 14, title: "Team calendar", url: "https://example.com/calendar" }
];
const WINDOW_ID = 1;

function chromeStub(messages, language, scenario) {
  return `(() => {
    const messages = ${JSON.stringify(messages)};
    const tabs = ${JSON.stringify(TABS)}.map((tab) => ({ ...tab, windowId: ${WINDOW_ID}, groupId: -1 }));
    const noEvent = { addListener() {}, removeListener() {} };
    const scenario = ${JSON.stringify(scenario)};
    window.chrome = {
      i18n: {
        getUILanguage: () => ${JSON.stringify(language)},
        getMessage(key, substitutions = []) {
          const entry = messages[key];
          if (!entry) return "";
          const names = Object.keys(entry.placeholders ?? {});
          return entry.message.replace(/\\$(\\w+)\\$/g, (_, name) => {
            const index = names.findIndex((candidate) => candidate.toLowerCase() === name.toLowerCase());
            return substitutions[index] ?? "";
          });
        }
      },
      runtime: {
        getURL: (path) => path,
        getManifest: () => ({ version: "0.1.0" }),
        async sendMessage(message) {
          switch (message.type) {
            case "getCandidates":
              return {
                groups: [{ id: 5, title: "Research", color: "blue", tabs: tabs.slice(0, 2) }],
                tabs: tabs.slice(2)
              };
            case "getStatus":
              return { success: true, sessions: scenario === "manage" ? [{ id: 1, clientName: "Mokun", tabIds: [11, 12, 13] }] : [] };
            default:
              return { success: true };
          }
        }
      },
      tabs: {
        get: async (id) => tabs.find((tab) => tab.id === id),
        update: async () => ({}),
        onCreated: noEvent,
        onUpdated: noEvent,
        onRemoved: noEvent
      },
      windows: { update: async () => ({}) }
    };
    if (scenario === "manage") localStorage.setItem("paired", "true");
  })();`;
}

const connectQuery = (port) =>
  new URLSearchParams({
    mcpRelayUrl: "ws://127.0.0.1:4001/relay",
    protocolVersion: "2",
    client: JSON.stringify({ name: "Mokun" })
  }).toString();

async function screenshots(browser, server) {
  const port = server.address().port;
  for (const language of LANGUAGES) {
    const messages = JSON.parse(
      readFileSync(path.join(dist, "_locales", language, "messages.json"), "utf8")
    );
    for (const [name, scenario] of [
      ["connect", "connect"],
      ["manage", "manage"]
    ]) {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        colorScheme: "light"
      });
      const page = await context.newPage();
      await page.addInitScript(chromeStub(messages, language, scenario));
      const query = scenario === "connect" ? `?${connectQuery(port)}` : "";
      await page.goto(`http://127.0.0.1:${port}/${scenario}.html${query}`);
      if (scenario === "connect") {
        await page.waitForSelector("input[type=checkbox]");
        await page.locator(".tab-item").nth(1).click();
        await page.locator(".tab-item").nth(2).click();
      } else {
        await page.waitForSelector(".connection");
      }
      await page.screenshot({ path: path.join(out, `${language}-${name}.png`) });
      await context.close();
    }
  }
}

/**
 * The 440x280 promo tile in the website's and installer's print look: flat apricot ground with
 * paper grain, the Riso cup on a paper card with a hard offset print, the lowercase wordmark.
 */
async function promoTile(browser) {
  const hand = path.resolve(root, "../../marketing/mokun_website/assets/img/hand");
  const cup = readFileSync(path.join(hand, "cup.svg"), "utf8");
  const wordmark = readFileSync(path.join(hand, "wordmark.svg")).toString("base64");
  const geist = readFileSync(
    path.resolve(root, "../tauri-gui/src/ui/theme/fonts/GeistVariable.woff2")
  ).toString("base64");
  const page = await browser.newPage({ viewport: { width: 440, height: 280 } });
  await page.setContent(`<!doctype html><html><style>
    @font-face { font-family: "Geist Sans"; font-weight: 100 900;
      src: url(data:font/woff2;base64,${geist}) format("woff2-variations"); }
    * { box-sizing: border-box; margin: 0; }
    body { width: 440px; height: 280px; overflow: hidden; position: relative; display: flex;
      align-items: center; gap: 34px; padding-left: 40px; background: #eba06a; color: #1f1410;
      font-family: "Geist Sans", system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
    .grain { position: absolute; inset: 0; width: 100%; height: 100%; }
    .card { position: relative; width: 168px; height: 168px; flex: none; background: #fff;
      border: 2px solid #1f1410; border-radius: 22px; box-shadow: 7px 7px 0 #1f1410; padding: 14px; }
    .card svg { width: 100%; height: 100%; display: block; }
    .text { position: relative; display: flex; flex-direction: column; gap: 14px; }
    .wordmark { width: 170px; height: 46px; background: #1f1410;
      -webkit-mask: url(data:image/svg+xml;base64,${wordmark}) left center / contain no-repeat; }
    p { font-size: 17px; line-height: 1.35; font-weight: 500; color: #4a372b; }
  </style><body>
    <svg class="grain" aria-hidden="true"><filter id="paper" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" />
      <feColorMatrix type="matrix" values="0 0 0 0 0.12  0 0 0 0 0.08  0 0 0 0 0.06  6 0 0 0 -4.1" />
    </filter><rect width="100%" height="100%" filter="url(#paper)" /></svg>
    <div class="card">${cup}</div>
    <div class="text"><div class="wordmark" role="img" aria-label="mokun"></div>
      <p>Your agent,<br />in your own browser</p></div>
  </body></html>`);
  await page.screenshot({ path: path.join(out, "promo-tile-440x280.png") });
  await page.close();
}

/**
 * The 1400x560 marquee: what the extension does in one picture, a browser whose orange "Mokun" tab
 * group holds the shared tabs, above the real connect page, with the cup sitting on the window.
 */
async function promoMarquee(browser) {
  const site = path.resolve(root, "../../marketing/mokun_website/assets");
  const data = (file, type) => `data:${type};base64,${readFileSync(file).toString("base64")}`;
  const font = (name) => data(path.join(site, "fonts", name), "font/woff2");
  const page = await browser.newPage({ viewport: { width: 1400, height: 560 } });
  await page.setContent(`<!doctype html><html><style>
    @font-face { font-family: Pagella; src: url(${font("pagella-400.woff2")}); }
    @font-face { font-family: Pagella; font-style: italic; src: url(${font("pagella-400i.woff2")}); }
    @font-face { font-family: Geist; font-weight: 100 900; src: url(${font("geist.woff2")}); }
    * { box-sizing: border-box; margin: 0; }
    body { width: 1400px; height: 560px; overflow: hidden; position: relative; background: #eba06a;
      color: #1f1410; font-family: Geist, sans-serif; -webkit-font-smoothing: antialiased; }
    body::before { content: ""; position: absolute; inset: 0; opacity: .5;
      background: url(${data(path.join(site, "img/grain.png"), "image/png")}) 0 0/240px; }
    .wordmark { position: absolute; left: 90px; top: 84px; height: 34px; }
    h1 { position: absolute; left: 90px; top: 178px; font: 400 80px/1.08 Pagella; letter-spacing: -.02em; }
    .mark { position: relative; display: inline-block; font-style: italic; }
    .mark svg { position: absolute; left: -4%; bottom: -.14em; width: 108%; height: .28em; overflow: visible; }
    .mark path { fill: none; stroke: #1f1410; stroke-width: 4px; stroke-linecap: round; }
    .cup { position: absolute; left: 1098px; top: 12px; width: 160px; }
    .window { position: absolute; left: 690px; top: 158px; width: 620px; height: 460px; overflow: hidden;
      border: 2.5px solid #1f1410; border-radius: 18px; background: #fbfaf8; }
    .print { position: absolute; left: 702px; top: 170px; width: 620px; height: 460px;
      border: 2.5px solid #1f1410; border-radius: 18px; background: #fff; }
    .strip { position: relative; z-index: 1; display: flex; align-items: center; gap: 6px; height: 48px; padding: 0 16px;
      background: #efe7df; border-bottom: 2px solid #1f1410; font-size: 14px; }
    .dot { width: 11px; height: 11px; border-radius: 50%; background: #cbbfb4; }
    .group { margin-left: 12px; padding: 4px 10px; border-radius: 8px; background: #e8833a; font-weight: 650; }
    .tab { padding: 5px 12px; border-radius: 8px; white-space: nowrap; color: #5b4a3f; }
    .tab.shared { color: #1f1410; background: #fff; box-shadow: inset 0 -3px 0 #e8833a; }
    .window img { display: block; width: 1190px; margin: -18px 0 0 -287px; }
  </style><body>
    <img class="wordmark" src="${data(path.join(site, "img/hand/wordmark.svg"), "image/svg+xml")}" alt="mokun" />
    <h1>Your agent,<br />in your own<br /><span class="mark">browser<svg viewBox="0 0 200 14" preserveAspectRatio="none"><path d="M3 9 C 28 4, 50 12, 82 7 S 138 3, 166 8 S 190 10, 197 5" /></svg></span></h1>
    <div class="print"></div>
    <div class="window"><div class="strip"><i class="dot"></i><i class="dot"></i><i class="dot"></i>
      <span class="group">Mokun</span><span class="tab shared">Travel itinerary</span>
      <span class="tab shared">Team calendar</span><span class="tab">Project plan</span></div>
      <img src="${data(path.join(out, "en-connect.png"), "image/png")}" alt="" /></div>
    <img class="cup" src="${data(path.join(site, "img/hand/cup.svg"), "image/svg+xml")}" alt="" />
  </body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(out, "marquee-1400x560.png") });
  await page.close();
}

const server = await serveDist();
const browser = await chromium.launch();
try {
  await screenshots(browser, server);
  await promoTile(browser);
  await promoMarquee(browser);
} finally {
  await browser.close();
  server.close();
}
console.log(`Wrote ${out}`);
