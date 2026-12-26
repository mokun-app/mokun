/**
 * The design preview agent on a motion page in a real browser: the real motion
 * kit registers a timeline, the agent reports its film and obeys seek, play
 * and pause. (The timeline is a small stand-in for Anime.js's.)
 */

import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import type { Browser, Page } from "playwright";
import { loadPlaywrightModule } from "../tools/browser-verify/playwright.js";
import { DESIGN_PREVIEW_AGENT_BUNDLE } from "../tools/design-preview-agent-bundle.generated.js";
import { parseDesignPreviewAgentMessage } from "./protocol-agent-message.js";
import type { DesignPreviewMotionState } from "./protocol.js";

let browser: Browser | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
});

const KIT = readFileSync(new URL("../../design-pack/parts/motion-kit.js", import.meta.url), "utf8");

const TIMELINE = `
window.anime = { engine: { timeUnit: "ms" } };
const tl = {
  duration: 12000, iterationDuration: 12000, currentTime: 0, paused: true, completed: false,
  labels: { "scene:hook": 0, "scene:reveal": 3200, "scene:outro": 9500 },
  seek(ms) { this.currentTime = ms; },
  pause() { this.paused = true; },
  play() {
    if (!this.paused) return;
    this.paused = false;
    let last = performance.now();
    const step = (now) => {
      if (this.paused) return;
      this.currentTime = Math.min(12000, this.currentTime + (now - last));
      last = now;
      if (this.currentTime < 12000) requestAnimationFrame(step);
      else { this.paused = true; this.completed = true; }
    };
    requestAnimationFrame(step);
  }
};
MokunMotion.register(tl);`;

const MOTION_PAGE = `<!doctype html><html><head><title>Harbor lights</title></head><body>
<h1 id="title">Harbor lights</h1><script>${KIT}</script><script>${TIMELINE}</script></body></html>`;

async function openPage(html: string): Promise<Page | null> {
  const playwright = await loadPlaywrightModule();
  if (!playwright) return null;
  browser = await playwright.chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const stub = `window.sent = [];
    window.webkit = { messageHandlers: { mokunDesignPreview: {
      postMessage: (msg) => window.sent.push(JSON.parse(JSON.stringify(msg))) } } };`;
  await page.setContent(
    html.replace(
      "</head>",
      `<script>${stub}</script><script>${DESIGN_PREVIEW_AGENT_BUNDLE}</script></head>`
    )
  );
  return page;
}

const motions = async (page: Page): Promise<DesignPreviewMotionState[]> =>
  ((await page.evaluate("window.sent")) as unknown[])
    .map((msg) => parseDesignPreviewAgentMessage(msg))
    .flatMap((msg) => (msg?.type === "motion" ? [msg] : []));

const go = (page: Page, msg: unknown): Promise<unknown> =>
  page.evaluate(`window.mokunDesignPreview.receive(${JSON.stringify(msg)})`);

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("motion sync (Chromium)", () => {
  it("reports the film once the kit registered it", async () => {
    const page = await openPage(MOTION_PAGE);
    if (!page) return;
    await page.waitForFunction("window.sent.some((m) => m.type === 'motion')");
    const [first] = await motions(page);
    expect(first).toMatchObject({
      duration: 12,
      scenes: [
        { id: "hook", at: 0 },
        { id: "reveal", at: 3.2 },
        { id: "outro", at: 9.5 }
      ]
    });
  });

  it("pauses, seeks exactly and plays on host commands", async () => {
    const page = await openPage(MOTION_PAGE);
    if (!page) return;
    await page.waitForFunction("window.sent.some((m) => m.type === 'motion')");
    await go(page, { type: "motionGo", command: "pause" });
    await page.waitForFunction("window.sent.some((m) => m.type === 'motion' && !m.playing)");
    await go(page, { type: "motionGo", command: "seek", time: 3.25 });
    await page.waitForFunction("window.sent.some((m) => m.type === 'motion' && m.time === 3.25)");
    expect(await page.evaluate("window.__mokunMotion.timeline.currentTime")).toBe(3250);
    await go(page, { type: "motionGo", command: "play" });
    await page.waitForFunction(
      "window.sent.some((m) => m.type === 'motion' && m.playing && m.time > 3.25)"
    );
  });

  it("reports a playing film's time about four times a second", async () => {
    const page = await openPage(MOTION_PAGE);
    if (!page) return;
    await go(page, { type: "motionGo", command: "seek", time: 0 });
    await go(page, { type: "motionGo", command: "play" });
    const before = (await motions(page)).length;
    await page.waitForTimeout(2000);
    const timed = (await motions(page)).length - before;
    expect(timed).toBeGreaterThanOrEqual(4);
    expect(timed).toBeLessThanOrEqual(10);
  });

  it("stays silent on a page without a film and ignores motionGo", async () => {
    const page = await openPage(
      "<!doctype html><html><head></head><body><h1>Plain</h1></body></html>"
    );
    if (!page) return;
    await page.waitForFunction("window.sent.length > 0");
    await go(page, { type: "motionGo", command: "play" });
    await page.waitForTimeout(300);
    expect(await motions(page)).toEqual([]);
  });
});
