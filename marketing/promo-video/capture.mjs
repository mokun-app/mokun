// Captures the real Tauri SPA for the promo: the scripted capture harness (`?parity=1`,
// `fixture=site` — invented people, firms and amounts, see
// apps/tauri-gui/src/test/fixtures/site-showcase.ts) and the app's own design templates.
// Writes captures/*.png at 2× and captures/marks.js: where the text the camera aims at sits
// in each capture, so the camera follows the UI when it moves.
//
//   npm --prefix apps/tauri-gui run dev          (one shell)
//   node marketing/promo-video/capture.mjs       (all)   ·   … capture.mjs chat code
//
// `MOKUN_PARITY_URL` overrides the dev-server address, `MOKUN_CHROMIUM` the browser binary.
import { chromium } from "playwright";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../..");
const outDir = join(here, "captures");
const marksFile = join(outDir, "marks.js");
const BASE = process.env.MOKUN_PARITY_URL || "http://localhost:1420";
const CHAT_WS = "/Users/dev/Library/Application Support/mokun/Chat Workspace";
const CODE_WS = "/Users/dev/Developer/linen-shop";
const TEMPLATES = join(repo, "packages/swift-gui/Mokun/Resources/runtime/design-pack/skills");
const VIEWPORT = { width: 1600, height: 1000 };
const only = new Set(process.argv.slice(2));
mkdirSync(outDir, { recursive: true });

const executablePath = process.env.MOKUN_CHROMIUM;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const context = await browser.newContext({
  viewport: VIEWPORT,
  locale: "en-US",
  deviceScaleFactor: 2
});
const page = await context.newPage();
const wait = (ms) => page.waitForTimeout(ms);

const marks = existsSync(marksFile)
  ? JSON.parse(
      readFileSync(marksFile, "utf8")
        .replace(/^[^{]*/, "")
        .replace(/;\s*$/, "")
    )
  : {};

async function boot(params) {
  const url = new URL("/", BASE);
  for (const [key, value] of Object.entries({ parity: "1", fontSize: "15", ...params })) {
    url.searchParams.set(key, value);
  }
  await page.goto(url.href, { waitUntil: "networkidle" });
  await wait(1400);
}

async function shot(name) {
  await page.screenshot({ path: join(outDir, `${name}.png`) });
  console.log(`[capture] ${name}`);
}

/**
 * Records where each text sits in the window, as fractions of its width and height:
 * `{ name: substring }` → marks[capture][name] = [x, y, w, h]. The first text node that
 * contains the substring wins (`css:<selector>` marks an element instead); a missing text fails the capture, so a renamed label
 * cannot leave the camera aiming at nothing.
 */
async function mark(capture, texts) {
  const found = await page.evaluate((entries) => {
    const out = {};
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (const [name, needle] of entries) {
      if (needle.startsWith("css:")) {
        const r = document.querySelector(needle.slice(4))?.getBoundingClientRect();
        if (r && r.width > 0)
          out[name] = [r.x / vw, r.y / vh, r.width / vw, r.height / vh].map(
            (v) => Math.round(v * 10000) / 10000
          );
        continue;
      }
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent.indexOf(needle);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + needle.length);
        const r = range.getBoundingClientRect();
        if (r.width === 0) continue;
        out[name] = [r.x / vw, r.y / vh, r.width / vw, r.height / vh].map(
          (v) => Math.round(v * 10000) / 10000
        );
        break;
      }
    }
    return out;
  }, Object.entries(texts));
  const missing = Object.keys(texts).filter((name) => !(name in found));
  if (missing.length > 0) throw new Error(`${capture}: text not found for ${missing.join(", ")}`);
  marks[capture] = found;
}

const SHOTS = {
  chat: async () => {
    await boot({
      fixture: "site",
      scene: "quotes",
      surface: "chat",
      theme: "light",
      workspace: CHAT_WS
    });
    await mark("chat", {
      ask: "The three quotes",
      table: "css:[role=table]",
      total: "With setup",
      pick: "My pick: Brandt IT.",
      wrote: "I wrote the order",
      files: "Files",
      model: "Qwen3.6-35B-A3B-Q8_0"
    });
    await shot("chat");
  },
  code: async () => {
    await boot({
      fixture: "site",
      scene: "code",
      surface: "code",
      theme: "light",
      workspace: CODE_WS
    });
    await mark("code", {
      ask: "Two customers say",
      cause: "The button itself is fine",
      changed: "What changed",
      checked: "Checked",
      passed: "9 passed",
      browser: "Opened the checkout"
    });
    await shot("code");
  },
  design: async () => {
    await boot({ fixture: "design", surface: "design", theme: "light" });
    await wait(600);
    const field = page.getByRole("textbox").first();
    await field.click();
    await field.fill("Turn my notes from Thursday into a ten-slide deck for the parents’ evening.");
    await page.getByText("Slides", { exact: true }).first().click();
    await wait(500);
    await mark("design", {
      title: "What should we create?",
      brief: "css:textarea",
      slides: "Slides",
      formats: "Format"
    });
    await shot("design");
  },
  local: async () => {
    await boot({ onboarding: "1", welcome: "1", theme: "light" });
    await page.getByRole("button", { name: "Get started" }).click();
    await wait(800);
    await mark("local", {
      title: "Choose who does the thinking",
      mac: "On this Mac",
      lmstudio: "LM Studio",
      ollama: "Ollama",
      vllm: "vLLM",
      compat: "OpenAI-compatible server",
      cloud: "In the cloud"
    });
    await shot("local");
  },
  // The app's own design templates, at the size a page is drawn in the Design canvas.
  templates: async () => {
    const tpl = await browser.newPage({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2
    });
    for (const [name, path] of [
      ["tpl-deck", "design-deck/templates/html-ppt-taste-editorial/example.html"],
      ["tpl-notes", "design-document/templates/meeting-notes/example.html"],
      ["tpl-report", "design-document/templates/finance-report/example.html"]
    ]) {
      await tpl.goto(pathToFileURL(join(TEMPLATES, path)).href, { waitUntil: "networkidle" });
      await tpl.waitForTimeout(1200);
      await tpl.screenshot({ path: join(outDir, `${name}.png`) });
      console.log(`[capture] ${name}`);
    }
    await tpl.close();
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
writeFileSync(marksFile, `window.PROMO_MARKS = ${JSON.stringify(marks, null, 2)};\n`);
await browser.close();
process.exit(failed > 0 ? 1 : 0);
