// Renders the Chrome Web Store images into store/: screenshots of the built connect and manage pages
// (with a Chrome API stub and invented tabs) and the 440x280 promo tile. Needs the Playwright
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

async function promoTile(browser) {
  const palette = ["light"].map((theme) =>
    readFileSync(
      path.resolve(root, `../tauri-gui/src/ui/theme/palette-${theme}.generated.css`),
      "utf8"
    )
  );
  const icon = readFileSync(path.join(root, "public/icons/icon-128.png")).toString("base64");
  // The wordmark is set in Palatino like the website's brand voice; the website's Pagella cut
  // (the open Palatino clone) keeps the render the same on machines without a system Palatino.
  const palatino = readFileSync(
    path.resolve(root, "../../marketing/mokun_website/assets/fonts/pagella-700.woff2")
  ).toString("base64");
  const page = await browser.newPage({ viewport: { width: 440, height: 280 } });
  await page.setContent(`<!doctype html><html data-theme="light"><style>${palette}
    @font-face { font-family: "Palatino Brand"; font-weight: 700;
      src: url(data:font/woff2;base64,${palatino}) format("woff2"), local("Palatino Bold"); }
    body { margin: 0; width: 440px; height: 280px; display: flex; flex-direction: column; align-items: center;
      justify-content: center; gap: 14px; font-family: system-ui, -apple-system, sans-serif;
      background: linear-gradient(160deg, var(--mokun-window-background), var(--mokun-accent-soft)); color: var(--mokun-ink); }
    img { width: 96px; height: 96px; }
    h1 { margin: 0; font-family: "Palatino Brand", Palatino, "Palatino Linotype", serif; font-size: 38px; font-weight: 700; }
    p { margin: 0; font-size: 16px; color: var(--mokun-ink-secondary); }
  </style><body><img src="data:image/png;base64,${icon}" alt=""><h1>Mokun</h1><p>Your agent, in your own browser</p></body></html>`);
  await page.screenshot({ path: path.join(out, "promo-tile-440x280.png") });
  await page.close();
}

const server = await serveDist();
const browser = await chromium.launch();
try {
  await screenshots(browser, server);
  await promoTile(browser);
} finally {
  await browser.close();
  server.close();
}
console.log(`Wrote ${out}`);
