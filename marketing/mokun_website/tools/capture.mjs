// Screenshots for the website from the real Tauri SPA: the scripted capture harness
// (`?parity=1&fixture=site`, see apps/tauri-gui/src/test/fixtures/site-showcase.ts) and the
// dev-harness pages, plus the browser extension's connect page. Every name, amount and page
// is invented. Writes WebP files to assets/img/shots/; `--lang de` writes the German page's
// set (`*-de.webp`) with the app's German UI.
//
//   npm --prefix apps/tauri-gui run dev                       (one shell)
//   npm run ext:build                                         (once, for the extension shot)
//   node marketing/mokun_website/tools/capture.mjs [--lang de] [chat code …]
//
// `MOKUN_PARITY_URL` overrides the dev-server address, `MOKUN_CHROMIUM` the browser binary.
import { chromium } from "playwright";
import sharp from "sharp";
import http from "node:http";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RESTAGE } from "./restage.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../..");
const outDir = join(here, "../assets/img/shots");
const BASE = process.env.MOKUN_PARITY_URL || "http://localhost:1420";
const CHAT_WS = "/Users/dev/Library/Application Support/mokun/Chat Workspace";
const CODE_WS = "/Users/dev/Developer/linen-shop";

const args = process.argv.slice(2);
const langAt = args.indexOf("--lang");
const LANG = langAt >= 0 ? args.splice(langAt, 2)[1] : "en";
if (LANG !== "en" && LANG !== "de") throw new Error(`unknown --lang ${LANG}`);
const SUFFIX = LANG === "en" ? "" : `-${LANG}`;
const STAGE = RESTAGE[LANG];
const only = new Set(args);
mkdirSync(outDir, { recursive: true });

const executablePath = process.env.MOKUN_CHROMIUM;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const context = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: LANG === "de" ? "de-DE" : "en-US",
  deviceScaleFactor: 2
});
const page = await context.newPage();
const wait = (ms) => page.waitForTimeout(ms);

async function boot(params, pathname = "/", viewport = { width: 1600, height: 1000 }) {
  await page.setViewportSize(viewport);
  const url = new URL(pathname, BASE);
  const defaults = pathname === "/" ? { parity: "1", fontSize: "15", lang: LANG } : {};
  for (const [key, value] of Object.entries({ ...defaults, ...params })) {
    url.searchParams.set(key, value);
  }
  await page.goto(url.href, { waitUntil: "networkidle" });
  await wait(1400);
}

/** Screenshot (CSS-pixel clip optional) → WebP at most `width` device pixels wide. */
async function shot(name, { clip, width = 2400 } = {}) {
  const png = await page.screenshot(clip ? { clip } : {});
  await sharp(png)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: 84, effort: 6 })
    .toFile(join(outDir, `${name}${SUFFIX}.webp`));
  console.log(`[capture] ${name}${SUFFIX}`);
}

/**
 * Re-stages a dev-harness page whose own demo data belongs to another story: text in
 * nodes, and the values of fields, are swapped for this site's invented story.
 */
const restage = (pairs) =>
  page.evaluate((entries) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const [from, to] of entries) {
        if (node.textContent.includes(from))
          node.textContent = node.textContent.split(from).join(to);
      }
    }
    for (const field of document.querySelectorAll("input, textarea")) {
      for (const [from, to] of entries) if (field.value === from) field.value = to;
    }
  }, pairs);

const chat = (scene, theme, extra = {}) => ({
  fixture: "site",
  scene,
  surface: "chat",
  theme,
  workspace: CHAT_WS,
  ...extra
});
/** The chat column of a 1600 × 1000 window: the ask, the steps and the answer. */
const TRANSCRIPT = { x: 280, y: 60, width: 1000, height: 720 };
const THEMES = ["light", "dark"];

// Every screen in both themes: the page shows the light set and switches to the dark set
// with the visitor's theme. Names are `<screen>-<theme>[-de].webp`.
const SHOTS = {
  chat: async () => {
    for (const theme of THEMES) {
      await boot(chat("quotes", theme));
      await shot(`quotes-${theme}`);
      await boot(chat("receipts", theme));
      // The receipts answer is shorter than the window: no empty composer area below it.
      await shot(`receipts-${theme}`, { clip: { ...TRANSCRIPT, height: 620 }, width: 2000 });
    }
  },
  // The same chat in the Windows and Linux window chrome of the same client, 16:10 like the Mac.
  platforms: async () => {
    for (const theme of THEMES) {
      for (const platform of ["windows", "linux"]) {
        await boot(chat("quotes", theme, { platform }), "/", { width: 1440, height: 900 });
        await shot(`quotes-${platform}-${theme}`, { width: 2400 });
      }
    }
  },
  code: async () => {
    for (const theme of THEMES) {
      await boot({ fixture: "site", scene: "code", surface: "code", theme, workspace: CODE_WS });
      await shot(`code-${theme}`, { clip: TRANSCRIPT, width: 2000 });
    }
  },
  design: async () => {
    for (const theme of THEMES) {
      await boot({ fixture: "design", surface: "design", theme });
      await wait(900);
      await restage(STAGE.design);
      await wait(300);
      await shot(`design-${theme}`, {
        clip: { x: 300, y: 70, width: 1000, height: 720 },
        width: 2000
      });
    }
  },
  automation: async () => {
    for (const theme of THEMES) {
      await boot({ theme, agent: "saved" }, "/dev-harness/agent-editor.html", {
        width: 1280,
        height: 860
      });
      await restage(STAGE.automation);
      await shot(`automation-${theme}`, { width: 2000 });
    }
  },
  extension: async () => {
    await extensionShots();
  },
  // Phone-width screens for the page's narrow layout: the app's own narrow window, so text keeps
  // a readable size instead of a whole desktop window shrunk to 325 px. The receipts table needs
  // 540 px to show all three columns; the automation editor has no narrow layout, so its phone
  // screen is a crop of the desktop one, which is why this entry runs after `automation`.
  narrow: async () => {
    for (const theme of THEMES) {
      await boot(chat("receipts", theme, { fontSize: "14" }), "/", { width: 540, height: 900 });
      await shot(`receipts-narrow-${theme}`, { width: 1080 });
      await boot(
        { fixture: "site", scene: "code", surface: "code", theme, workspace: CODE_WS },
        "/",
        { width: 440, height: 900 }
      );
      await shot(`code-narrow-${theme}`, { width: 880 });
      const desktop = join(outDir, `automation-${theme}${SUFFIX}.webp`);
      const { width, height } = await sharp(desktop).metadata();
      await sharp(desktop)
        .extract({
          left: Math.round(width * 0.04),
          top: Math.round(height * 0.27),
          width: Math.round(width * 0.6),
          height: Math.round(height * 0.66)
        })
        .webp({ quality: 84, effort: 6 })
        .toFile(join(outDir, `automation-narrow-${theme}${SUFFIX}.webp`));
      console.log(`[capture] automation-narrow-${theme}${SUFFIX}`);
    }
  }
};

/** The extension's connect page, served from its build with a Chrome API stub and invented tabs. */
async function extensionShots() {
  const dist = join(repo, "apps/browser-extension/dist");
  if (!existsSync(join(dist, "manifest.json"))) throw new Error("run `npm run ext:build` first");
  const types = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".png": "image/png"
  };
  const server = http.createServer((request, response) => {
    const file = join(dist, new URL(request.url, "http://x").pathname);
    if (!file.startsWith(dist) || !existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, {
      "content-type": types[extname(file)] ?? "application/octet-stream"
    });
    response.end(readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const messages = JSON.parse(readFileSync(join(dist, `_locales/${LANG}/messages.json`), "utf8"));
  const { tabs, group } = STAGE.extension;
  const stub = `(() => {
    const messages = ${JSON.stringify(messages)};
    const tabs = ${JSON.stringify(tabs)}.map((tab) => ({ ...tab, windowId: 1, groupId: -1 }));
    const noEvent = { addListener() {}, removeListener() {} };
    window.chrome = {
      i18n: {
        getUILanguage: () => ${JSON.stringify(LANG)},
        getMessage(key, subs = []) {
          const entry = messages[key];
          if (!entry) return "";
          const names = Object.keys(entry.placeholders ?? {});
          return entry.message.replace(/\\$(\\w+)\\$/g, (_, name) => subs[names.findIndex((n) => n.toLowerCase() === name.toLowerCase())] ?? "");
        }
      },
      runtime: {
        getURL: (p) => p,
        getManifest: () => ({ version: "0.1.0" }),
        async sendMessage(message) {
          if (message.type === "getCandidates") return { groups: [{ id: 5, title: ${JSON.stringify(group)}, color: "orange", tabs: tabs.slice(0, 2) }], tabs: tabs.slice(2) };
          if (message.type === "getStatus") return { success: true, sessions: [] };
          return { success: true };
        }
      },
      tabs: { get: async (id) => tabs.find((t) => t.id === id), update: async () => ({}), onCreated: noEvent, onUpdated: noEvent, onRemoved: noEvent },
      windows: { update: async () => ({}) }
    };
  })();`;
  const query = new URLSearchParams({
    mcpRelayUrl: "ws://127.0.0.1:4001/relay",
    protocolVersion: "2",
    client: JSON.stringify({ name: "Mokun" })
  });
  try {
    for (const theme of THEMES) {
      const ctx = await browser.newContext({
        viewport: { width: 760, height: 620 },
        colorScheme: theme,
        locale: LANG === "de" ? "de-DE" : "en-US",
        deviceScaleFactor: 2
      });
      const ext = await ctx.newPage();
      await ext.addInitScript(stub);
      await ext.goto(`http://127.0.0.1:${port}/connect.html?${query}`);
      await ext.waitForSelector("input[type=checkbox]");
      await ext.locator("input[type=checkbox]").first().click();
      await ext.waitForTimeout(300);
      const png = await ext.screenshot();
      await sharp(png)
        .webp({ quality: 84 })
        .toFile(join(outDir, `extension-${theme}${SUFFIX}.webp`));
      console.log(`[capture] extension-${theme}${SUFFIX}`);
      await ctx.close();
    }
  } finally {
    server.close();
  }
}

let failed = 0;
for (const [name, run] of Object.entries(SHOTS)) {
  if (only.size > 0 && !only.has(name)) continue;
  try {
    await run();
  } catch (error) {
    failed += 1;
    console.error(`[capture] ${name} FAILED: ${String(error).split("\n")[0]}`);
  }
}
await browser.close();
process.exit(failed > 0 ? 1 : 0);
