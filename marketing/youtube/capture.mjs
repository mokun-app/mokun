// Captures the real app for the Shorts from the Tauri client's capture harness, where every
// person, firm and amount is invented (apps/tauri-gui/src/test/fixtures/site-showcase.ts).
// Writes captures/*.png at 3× and captures/marks.json: where the lines the camera and the
// hand stroke aim at sit, in the capture's own pixels.
//
//   npm --prefix apps/tauri-gui run dev         (one shell)
//   node marketing/youtube/capture.mjs [quotes receipts code automation crew]
import { chromium } from "playwright";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RESTAGE } from "../mokun_website/tools/restage.mjs";

const outDir = join(dirname(fileURLToPath(import.meta.url)), "captures");
const marksFile = join(outDir, "marks.json");
const BASE = process.env.MOKUN_PARITY_URL || "http://localhost:1420";
const CHAT_WS = "/Users/dev/Library/Application Support/mokun/Chat Workspace";
const CODE_WS = "/Users/dev/Developer/linen-shop";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ locale: "en-US", deviceScaleFactor: 3 });
const marks = existsSync(marksFile) ? JSON.parse(readFileSync(marksFile, "utf8")) : {};

async function open(path, params, width, height) {
  await page.setViewportSize({ width, height });
  const url = new URL(path, BASE);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  await page.goto(url.href, { waitUntil: "networkidle" });
  await page.waitForTimeout(1600);
}

const restage = (pairs) =>
  page.evaluate((entries) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const [from, to] of entries)
        if (node.textContent.includes(from))
          node.textContent = node.textContent.split(from).join(to);
    }
    for (const field of document.querySelectorAll("input, textarea")) {
      for (const [from, to] of entries) if (field.value === from) field.value = to;
    }
  }, pairs);

/** Box of the first text that contains `needle`; a missing text fails the capture. */
async function save(name, texts, clip) {
  const size = page.viewportSize();
  const area = clip ?? { x: 0, y: 0, ...size };
  const found = await page.evaluate((entries) => {
    const out = {};
    for (const [key, needle] of entries) {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent.indexOf(needle);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + needle.length);
        const r = range.getClientRects()[0];
        if (!r || r.width === 0) continue;
        out[key] = [r.x, r.y, r.width, r.height];
        break;
      }
    }
    return out;
  }, Object.entries(texts));
  const missing = Object.keys(texts).filter((key) => !(key in found));
  if (missing.length > 0) throw new Error(`text not found: ${missing.join(", ")}`);
  for (const box of Object.values(found)) {
    box[0] -= area.x;
    box[1] -= area.y;
  }
  marks[name] = { size: [area.width, area.height], ...found };
  await page.screenshot({ path: join(outDir, `${name}.png`), clip: area });
  console.log(`[capture] ${name}`, JSON.stringify(marks[name]));
}

const site = (scene, surface, workspace) => ({
  parity: "1",
  fontSize: "15",
  lang: "en",
  fixture: "site",
  theme: "light",
  scene,
  surface,
  workspace
});

const SHOTS = {
  quotes: async () => {
    await open("/", site("quotes", "chat", CHAT_WS), 540, 1100);
    await save("quotes", {
      ask: "The three quotes",
      total: "With setup",
      pick: "My pick: Brandt IT.",
      wrote: "I wrote the order"
    });
  },
  receipts: async () => {
    await open("/", site("receipts", "chat", CHAT_WS), 540, 1000);
    await save("receipts", {
      read: "47 of the 52",
      need: "Five files need you",
      blurry: "three photos are too blurry"
    });
  },
  code: async () => {
    await open("/", site("code", "code", CODE_WS), 480, 1200);
    await save("code", {
      changed: "What changed",
      checked: "Checked",
      passed: "9 passed",
      opened: "Opened the checkout"
    });
  },
  automation: async () => {
    await open("/dev-harness/agent-editor.html", { theme: "light", agent: "saved" }, 1280, 860);
    await restage(RESTAGE.en.automation);
    await save("automation", {
      title: "Monday orders",
      when: "Mondays at 8:00 AM",
      dry: "Dry run",
      safe: "Safe"
    });
  },
  crew: async () => {
    await open("/dev-harness/sub-agents.html", { theme: "light" }, 720, 700);
    await restage([
      ["Review the watering planner for bugs", "Compare the three laptop quotes"],
      ["Reading planner/schedule.py", "Reading nordoffice.pdf"],
      ["Check the seed catalog importer", "Check the warranty terms"],
      ["Searching for CSV encodings", "Reading kessler.pdf"],
      ["Fix the frost-date lookup", "Look up the setup costs"]
    ]);
    await save(
      "crew",
      { first: "Compare the three", second: "Check the warranty", third: "Look up the setup" },
      { x: 20, y: 12, width: 440, height: 190 }
    );
  }
};

const only = process.argv.slice(2);
let failed = false;
for (const [name, run] of Object.entries(SHOTS)) {
  if (only.length > 0 && !only.includes(name)) continue;
  try {
    await run();
  } catch (error) {
    failed = true;
    console.error(`[capture] ${name} FAILED: ${error}`);
  }
}
writeFileSync(marksFile, JSON.stringify(marks, null, 2));
await browser.close();
process.exit(failed ? 1 : 0);
