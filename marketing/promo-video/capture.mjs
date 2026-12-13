// Captures the real Tauri SPA for the promo video — the scripted capture harness
// (`?parity=1`, invented fixture data only) plus the dev-harness component pages.
// Output: captures/*.png at 2× (local only, gitignored).
//
//   npm --prefix apps/tauri-gui run dev          (one shell)
//   node marketing/promo-video/capture.mjs       (all)   ·   … capture.mjs code-light chat-light
//
// `MOKUN_PARITY_URL` overrides the dev-server address, `MOKUN_CHROMIUM` the browser binary.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COVERS } from "./covers.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "captures");
const BASE = process.env.MOKUN_PARITY_URL || "http://localhost:1420";
const CODE_WS = "/Users/dev/Developer/lantern-api";
const CHAT_WS = "/Users/dev/Library/Application Support/mokun/Chat Workspace";
const only = new Set(process.argv.slice(2));
mkdirSync(outDir, { recursive: true });

const executablePath = process.env.MOKUN_CHROMIUM;
const browser = await chromium.launch(executablePath ? { executablePath } : {});

async function renderCovers() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const jpegs = new Map();
  for (const [id, html] of Object.entries(COVERS)) {
    await page.setContent(html);
    jpegs.set(id, await page.screenshot({ type: "jpeg", quality: 82 }));
  }
  await page.close();
  return jpegs;
}

const covers = await renderCovers();
const context = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: "en-US",
  deviceScaleFactor: 2
});
// The design fixture asks the dev server for project covers; answer from memory.
await context.route("**/parity-design/*-cover.jpg", (route) => {
  const id = route.request().url().split("/").pop().replace("-cover.jpg", "");
  const body = covers.get(id);
  return body ? route.fulfill({ body, contentType: "image/jpeg" }) : route.abort();
});
const page = await context.newPage();
const wait = (ms) => page.waitForTimeout(ms);

async function boot(params, pathname = "/") {
  const url = new URL(pathname, BASE);
  const defaults = pathname === "/" ? { parity: "1", fontSize: "15" } : {};
  for (const [key, value] of Object.entries({ ...defaults, ...params })) {
    url.searchParams.set(key, value);
  }
  await page.goto(url.href, { waitUntil: "networkidle" });
  await wait(1400);
}

/** Screenshot of the window, or of the given rectangle (CSS pixels). */
async function shot(name, clip) {
  await page.screenshot({ path: join(outDir, `${name}.png`), ...(clip ? { clip } : {}) });
  console.log(`[capture] ${name}`);
}

/** Rewrites leaf text in the page — stages invented copy into a fixture that has none. */
const setText = (pairs) =>
  page.evaluate((entries) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const [from, to] of entries) {
        if (node.textContent.trim() === from) node.textContent = to;
      }
    }
  }, pairs);

/** Hides the block around a leaf text (its ancestor `levels` up); missing text is a no-op. */
const hideAround = (text, levels) =>
  page.evaluate(
    ([needle, up]) => {
      const leaf = [...document.querySelectorAll("body *")].find(
        (el) => el.children.length === 0 && el.textContent.trim().toLowerCase() === needle
      );
      let target = leaf;
      for (let i = 0; target && i < up; i++) target = target.parentElement;
      if (target) target.style.visibility = "hidden";
    },
    [text.toLowerCase(), levels]
  );

const SHOTS = {
  welcome: async () => {
    await boot({ welcome: "1", theme: "dark" });
    await shot("welcome-dark");
  },
  onboarding: async () => {
    await boot({ onboarding: "1", welcome: "1", theme: "light" });
    await page.getByRole("button", { name: "Get started" }).click();
    await wait(700);
    await shot("onboarding-model");
    await page.getByRole("button", { name: "Continue" }).click();
    await wait(700);
    await shot("onboarding-connectors");
  },
  code: async () => {
    await boot({ fixture: "readme", surface: "code", theme: "light", workspace: CODE_WS });
    await shot("code-light");
    await page.getByRole("button", { name: "7 steps" }).click();
    await wait(600);
    await shot("code-steps-light");
  },
  privacy: async () => {
    await boot({ fixture: "readme", surface: "code", theme: "light", workspace: CODE_WS });
    await page.getByRole("button", { name: "Settings", exact: true }).last().click();
    await wait(500);
    await page.getByRole("button", { name: "Privacy", exact: true }).first().click();
    await wait(600);
    await shot("settings-privacy");
  },
  chat: async () => {
    await boot({ fixture: "readme", surface: "chat", theme: "light", workspace: CHAT_WS });
    await shot("chat-light");
    await boot({ surface: "chat", workspace: CHAT_WS, fixture: "overview", theme: "light" });
    await shot("chat-overview");
  },
  design: async () => {
    await boot({ fixture: "design", surface: "design", theme: "light" });
    await wait(800);
    await shot("design-start-light");
    await page
      .getByRole("button", { name: "Open Pitch deck for a bike-sharing startup in Vienna" })
      .click();
    await wait(1800);
    await setText([
      [
        "Where is auth handled?",
        "A pitch deck for a bike-sharing startup in Vienna. Calm, confident."
      ],
      ["Read auth.ts", "Wrote viad.html"],
      [
        "Auth lives in src/auth.ts.",
        "Ten slides are ready. Variants in dark and editorial sit beside it."
      ]
    ]);
    await hideAround("sources", 1);
    await hideAround("no page yet", 1);
    await wait(200);
    await shot("design-workspace");
  },
  "sub-agents": async () => {
    await boot({ theme: "dark" }, "/dev-harness/sub-agents.html");
    await shot("sub-agents-dark", { x: 0, y: 0, width: 1340, height: 660 });
  },
  places: async () => {
    await boot({ theme: "light" }, "/dev-harness/places.html");
    await wait(2500);
    const card = await page
      .getByText("Cafés in Kreuzberg")
      .locator("xpath=ancestor::*[4]")
      .boundingBox();
    await shot("places", card);
  },
  automation: async () => {
    await boot({ theme: "light", agent: "saved" }, "/dev-harness/agent-editor.html");
    await shot("automation");
    await boot(
      { theme: "light", agent: "saved", sheet: "schedule" },
      "/dev-harness/agent-editor.html"
    );
    await shot("automation-schedule");
  },
  browser: async () => {
    await boot({ theme: "light" }, "/dev-harness/launchpad.html");
    await shot("browser-launchpad");
  }
};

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
