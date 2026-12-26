/**
 * The design preview agent on a deck page in a real browser: it reports the
 * stage's shown slide, follows the stage's own navigation and moves it on a
 * host command.
 */

import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import type { Browser, Page } from "playwright";
import { loadPlaywrightModule } from "../tools/browser-verify/playwright.js";
import { DESIGN_PREVIEW_AGENT_BUNDLE } from "../tools/design-preview-agent-bundle.generated.js";
import { parseDesignPreviewAgentMessage } from "./protocol-agent-message.js";
import { parseDesignPreviewHostMessage } from "./protocol-host-message.js";

let browser: Browser | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
});

const STAGE = readFileSync(
  new URL("../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

const DECK = `<!doctype html><html><head><title>Harbor update</title>${STAGE_STYLE}</head><body>
<div data-deck>
  <section data-slide><h1>Opening</h1><aside data-notes>Say hello.</aside></section>
  <section data-slide><h1>Numbers</h1></section>
  <section data-slide><h1>Ask</h1></section>
</div>${STAGE_SCRIPT}</body></html>`;

async function openDeck(html: string): Promise<Page | null> {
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

const decks = async (page: Page): Promise<number[]> =>
  ((await page.evaluate("window.sent")) as unknown[])
    .map((msg) => parseDesignPreviewAgentMessage(msg))
    .flatMap((msg) => (msg?.type === "deck" ? [msg.index * 100 + msg.total] : []));

const go = (page: Page, msg: unknown): Promise<unknown> =>
  page.evaluate(`window.mokunDesignPreview.receive(${JSON.stringify(msg)})`);

describe("wire", () => {
  it("decodes deck reports and deckGo commands and refuses malformed ones", () => {
    expect(parseDesignPreviewAgentMessage({ type: "deck", index: 1, total: 3 })).toEqual({
      type: "deck",
      index: 1,
      total: 3
    });
    for (const bad of [
      { type: "deck", index: 3, total: 3 },
      { type: "deck", index: -1, total: 3 },
      { type: "deck", index: 0.5, total: 3 },
      { type: "deck", index: "1", total: 3 }
    ]) {
      expect(parseDesignPreviewAgentMessage(bad)).toBeNull();
    }
    expect(parseDesignPreviewHostMessage({ type: "deckGo", command: "goto", index: 2 })).toEqual({
      type: "deckGo",
      command: "goto",
      index: 2
    });
    expect(parseDesignPreviewHostMessage({ type: "deckGo", command: "goto" })).toBeNull();
    expect(parseDesignPreviewHostMessage({ type: "deckGo", command: "jump" })).toBeNull();
  });
});

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("deck sync (Chromium)", () => {
  it("reports the shown slide after load and after each change, once per position", async () => {
    const page = await openDeck(DECK);
    if (!page) return;
    await page.waitForFunction("window.sent.length > 0");
    expect(await decks(page)).toEqual([3]);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction("window.sent.filter((m) => m.type === 'deck').length === 3");
    expect(await decks(page)).toEqual([3, 103, 203]);
  });

  it("moves the stage on next, prev and goto, clamped to the deck", async () => {
    const page = await openDeck(DECK);
    if (!page) return;
    await page.waitForFunction("window.mokunDeck");
    await go(page, { type: "deckGo", command: "next" });
    await page.waitForFunction("window.mokunDeck.index === 2");
    await go(page, { type: "deckGo", command: "goto", index: 99 });
    await page.waitForFunction("window.mokunDeck.index === 3");
    await go(page, { type: "deckGo", command: "prev" });
    await page.waitForFunction("window.mokunDeck.index === 2");
    await go(page, { type: "deckGo", command: "goto", index: 0 });
    await page.waitForFunction("window.mokunDeck.index === 1");
    expect(await decks(page)).toEqual([3, 103, 203, 103, 3]);
  });

  it("keeps the stage where it is while an element is selected: no click or key advances it", async () => {
    const page = await openDeck(DECK);
    if (!page) return;
    await page.waitForFunction("window.mokunDeck");
    await go(page, { type: "setSelection", selector: "section h1" });
    await page.mouse.click(900, 300);
    await page.mouse.click(30, 300);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await page.keyboard.press("End");
    expect(await page.evaluate("window.mokunDeck.index")).toBe(1);

    // A deckGo of the host still moves it, and the stage is the reader's again once the selection ends.
    await go(page, { type: "deckGo", command: "next" });
    await page.waitForFunction("window.mokunDeck.index === 2");
    await go(page, { type: "setSelection", selector: null });
    await page.mouse.click(900, 300);
    await page.waitForFunction("window.mokunDeck.index === 3");
  });

  it("types into a slide's text on a later slide; a dropped draft gets its old text back", async () => {
    const page = await openDeck(DECK);
    if (!page) return;
    await page.waitForFunction("window.mokunDeck");
    await go(page, { type: "deckGo", command: "goto", index: 1 });
    await page.waitForFunction("window.mokunDeck.index === 2");
    const heading = page.locator("section[data-current] h1");
    await go(page, { type: "setSelection", selector: "section:nth-of-type(2) > h1" });
    await go(page, { type: "setTextEditing", selector: "section:nth-of-type(2) > h1" });
    // Naming the heading only arms it; Enter starts the typing.
    await page.keyboard.press("Enter");
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Revenue");
    // Letters, space and arrows belong to the text, not to the stage.
    await page.keyboard.type(" is up");
    await page.keyboard.press("ArrowLeft");
    expect(await heading.textContent()).toBe("Revenue is up");
    expect(await page.evaluate("window.mokunDeck.index")).toBe(2);
    // A host that drops the draft shows the old text before it ends the typing.
    await go(page, {
      type: "setTextEditing",
      selector: "section:nth-of-type(2) > h1",
      text: "Numbers"
    });
    await go(page, { type: "setTextEditing", selector: null });
    expect(await heading.textContent()).toBe("Numbers");
  });

  it("stays silent on a page that is not a deck and ignores deckGo", async () => {
    const page = await openDeck(
      "<!doctype html><html><head></head><body><h1>Plain</h1></body></html>"
    );
    if (!page) return;
    await page.waitForFunction("window.sent.length > 0");
    await go(page, { type: "deckGo", command: "next" });
    expect(await decks(page)).toEqual([]);
    expect(await page.evaluate("location.hash")).toBe("");
  });
});
