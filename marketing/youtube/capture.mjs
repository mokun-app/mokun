// Captures the real app for the Shorts from the Tauri client's capture harness, where every
// person, firm and amount is invented (apps/tauri-gui/src/test/fixtures/site-showcase.ts).
// Writes captures/*.png at 3× and captures/marks.json: where the lines the camera and the
// hand stroke aim at sit, in the capture's own pixels.
//
//   npm --prefix apps/tauri-gui run dev         (one shell)
//   node marketing/youtube/capture.mjs [quotes design board …]
import { chromium } from "playwright";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";
import { RESTAGE } from "../mokun_website/tools/restage.mjs";

const outDir = join(dirname(fileURLToPath(import.meta.url)), "captures");
const marksFile = join(outDir, "marks.json");
const BASE = process.env.MOKUN_PARITY_URL || "http://localhost:1420";
const CHAT_WS = "/Users/dev/Library/Application Support/mokun/Chat Workspace";
const CODE_WS = "/Users/dev/Developer/linen-shop";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
let page = await browser.newPage({ locale: "en-US", deviceScaleFactor: 3 });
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

const DRAG_STEPS = 12;
const TEMPLATES = {
  sakura: "design-deck/templates/html-ppt-zhangzara-sakura-chroma",
  site: "design-website/templates/aster-atelier",
  resume: "design-resume/templates/resume-sidebar",
  zine: "design-deck/templates/html-ppt-zhangzara-retro-zine",
  app: "design-app-mockup/templates/mobile-app",
  invoice: "design-document/templates/invoice",
  wedding: "design-deck/templates/html-ppt-zhangzara-pink-script",
  editorial: "design-deck/templates/html-ppt-taste-editorial"
};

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
  },
  // The app's own templates, drawn at the size of the Design canvas.
  templates: async () => {
    await page.setViewportSize({ width: 1280, height: 720 });
    for (const [name, path] of Object.entries(TEMPLATES)) {
      const file = new URL(
        `../../packages/swift-gui/Mokun/Resources/runtime/design-pack/skills/${path}/example.html`,
        import.meta.url
      );
      await page.goto(file.href, { waitUntil: "networkidle" });
      await page.waitForTimeout(1500);
      await save(`tpl-${name}`, {});
    }
  },
  talk: async () => {
    for (const [name, query] of [
      ["listening", { phase: "listening" }],
      ["thinking", { phase: "thinking" }],
      ["said-0", { phase: "speaking", said: "0" }],
      ["said-1", { phase: "speaking", said: "1" }]
    ]) {
      await open("/dev-harness/talk.html", { theme: "light", ...query }, 460, 400);
      await save(`talk-${name}`, {});
    }
  },
  // The harness lists a few services the shipped catalog does not have; only these four are shown.
  connectors: async () => {
    const apps = ["Notion", "Canva", "Miro", "Linear"];
    await open("/", site("quotes", "chat", CHAT_WS), 1000, 1500);
    await page.getByText("Connectors", { exact: true }).first().click();
    await page.waitForTimeout(800);
    const boxes = await page.evaluate((names) => {
      const buttons = [...document.querySelectorAll("button")].filter(
        (b) => b.textContent.trim() === "Connect"
      );
      const grid = buttons[0].closest("[style*='grid']");
      const cards = [...grid.children];
      const titled = (name) =>
        cards.find((card) =>
          [...card.querySelectorAll("*")].some((n) => !n.children.length && n.textContent === name)
        );
      const kept = names.map(titled);
      for (const card of cards) if (!kept.includes(card)) card.remove();
      for (const card of kept) grid.append(card);
      // Narrow, so the cards can be read on a phone.
      grid.style.width = "440px";
      grid.style.gridTemplateColumns = "1fr 1fr";
      grid.scrollIntoView({ block: "center" });
      const area = grid.getBoundingClientRect();
      const spots = kept.map((card) => {
        const r = [...card.querySelectorAll("button")].at(-1).getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2];
      });
      return { area: [area.x, area.y, area.width, area.height], spots };
    }, apps);
    const [x, y, width, height] = boxes.area;
    const area = { x: x - 14, y: y - 14, width: width + 28, height: height + 28 };
    await save("connectors", {}, area);
    marks.connectors.spots = boxes.spots.map(([sx, sy]) => [sx - area.x, sy - area.y]);
  },
  // One frame per step of a real drag, so the Short can play it at its own speed.
  board: async () => {
    const { boardPage } = await tsImport("./board.mjs", import.meta.url);
    const close = page;
    page = await browser.newPage({ locale: "en-US", deviceScaleFactor: 2 });
    await page.setViewportSize({ width: 1620, height: 2000 });
    await page.setContent(boardPage());
    await page.waitForTimeout(1500);
    await save("board", {});
    // The card "Print the flyer" goes from the first lane to the second. The editor draws in a
    // shadow root, so the card is found by where board.mjs puts it.
    const lanes = { x: 62, y: 900, width: 640, height: 560 };
    const at = [230, 1250];
    const by = [313, -118];
    await save("drag-0", {}, lanes);
    await page.mouse.move(...at);
    await page.mouse.down();
    for (let i = 1; i <= DRAG_STEPS; i++) {
      const p = i / DRAG_STEPS;
      await page.mouse.move(at[0] + by[0] * p, at[1] + by[1] * p);
      if (i === DRAG_STEPS) {
        await page.mouse.up();
        await page.keyboard.press("Escape");
        await page.mouse.click(700, 1460);
      }
      await page.waitForTimeout(80);
      await save(`drag-${i}`, {}, lanes);
    }
    await page.close();
    page = close;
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
