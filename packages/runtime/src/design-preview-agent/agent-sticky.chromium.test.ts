/**
 * Sticky edit mode and typing into a line with inline markup, in a real page
 * (Chromium stands in for the native webviews): a plain click picks and the
 * mode stays on, the empty page deselects, presses inside the typed element
 * are the browser's, a line's text runs are typed and reported, and a deck's
 * keys still reach the page while nothing is selected. Empty space (a slide's
 * backdrop, invisible layout boxes) is hovered and picked as nothing.
 */

import { afterEach, describe, expect, it } from "vitest";

import type { Browser, Page } from "playwright";
import { loadPlaywrightModule } from "../tools/browser-verify/playwright.js";
import { DESIGN_PREVIEW_AGENT_BUNDLE } from "../tools/design-preview-agent-bundle.generated.js";

let browser: Browser | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
});

const BODY = `<body style="margin:0;font:20px sans-serif" onkeydown="window.pageKeys.push(event.key)">
<h3 id="line" style="margin:20px;width:600px"><strong id="lead">Identity:</strong> Explore interests and talents</h3>
<p id="leaf" style="margin:20px;width:600px">Plain leaf text</p>
<button id="cta" style="margin:20px" onclick="window.clicks++">Go</button>
</body>`;

const SLIDE = `<body style="margin:0;font:20px sans-serif">
<div data-deck style="width:800px;height:600px"><section data-slide data-current style="width:800px;height:600px;background:#eef">
<div id="wrap" style="width:800px;height:600px">
<h1 id="title" style="margin:0;padding:40px">Plan</h1>
<div id="card" style="margin:20px;padding:20px;width:300px;background:#fff;border-radius:8px">
<div id="grid" style="display:grid;grid-template-columns:1fr 1fr;gap:20px"><span>One</span><span>Two</span></div>
</div></div></section></div>
</body>`;

async function openPage(body = BODY): Promise<Page | null> {
  const playwright = await loadPlaywrightModule();
  if (!playwright) return null;
  browser = await playwright.chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const stub = `window.sent = []; window.pageKeys = []; window.clicks = 0;
    window.webkit = { messageHandlers: { mokunDesignPreview: {
      postMessage: (msg) => window.sent.push(JSON.parse(JSON.stringify(msg))) } } };`;
  await page.setContent(
    `<!doctype html><html><head><title>Plan</title><script>${stub}</script><script>${DESIGN_PREVIEW_AGENT_BUNDLE}</script></head>${body}</html>`
  );
  return page;
}

const host = (page: Page, msg: unknown): Promise<unknown> =>
  page.evaluate(`window.mokunDesignPreview.receive(${JSON.stringify(msg)})`);

const messages = async (page: Page, type: string): Promise<Array<Record<string, any>>> =>
  ((await page.evaluate("window.sent")) as Array<Record<string, any>>).filter(
    (msg) => msg.type === type
  );

const center = async (page: Page, selector: string): Promise<[number, number]> => {
  const box = (await page.locator(selector).boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
};

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("sticky edit mode (Chromium)", () => {
  it("keeps the mode on across picks and reports the empty page as deselected", async () => {
    const page = await openPage();
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    const [lx, ly] = await center(page, "#leaf");
    await page.mouse.click(lx, ly);
    const [bx, by] = await center(page, "#cta");
    await page.mouse.click(bx, by);
    const picked = await messages(page, "picked");
    expect(picked.map((msg) => [msg.purpose, msg.collecting])).toEqual([
      ["edit", false],
      ["edit", false]
    ]);
    expect(picked[0]?.style.text).toBe("Plain leaf text");
    expect(await page.evaluate("window.clicks")).toBe(0);

    await page.mouse.click(700, 500);
    expect(await messages(page, "deselected")).toHaveLength(1);
    // Still on: the next click picks again.
    await page.mouse.click(lx, ly);
    expect(await messages(page, "picked")).toHaveLength(3);
  });

  it("sends escape with a selection and stays on", async () => {
    const page = await openPage();
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    const [lx, ly] = await center(page, "#leaf");
    await page.mouse.click(lx, ly);
    await host(page, { type: "setSelection", selector: "#leaf" });
    await page.keyboard.press("Escape");
    expect(await messages(page, "escape")).toHaveLength(1);
    await host(page, { type: "setSelection", selector: null });
    await page.mouse.click(lx, ly);
    expect(await messages(page, "picked")).toHaveLength(2);
  });

  it("reports the own text runs of a line with inline markup on pick and while typing", async () => {
    const page = await openPage();
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    const [x, y] = await center(page, "#line");
    await page.mouse.click(x + 100, y);
    const pick = (await messages(page, "picked"))[0]!;
    expect(pick.style.runs).toEqual(["Explore interests and talents"]);
    expect(pick.style.text).toBeUndefined();

    await host(page, { type: "setSelection", selector: pick.selector });
    await host(page, { type: "setTextEditing", selector: pick.selector, runs: ["Explore"] });
    expect(await page.locator("#lead").getAttribute("contenteditable")).toBeNull();
    await page.keyboard.press("Enter");
    expect(await page.locator("#lead").getAttribute("contenteditable")).toBe("false");
    await page.keyboard.type(" more");
    const edited = (await messages(page, "textEdited")).at(-1)!;
    expect(edited.runs).toEqual(["Explore more"]);
    expect(edited.text).toBe("Identity: Explore more");

    // Ending keeps what was typed (the write reloads the page); a host that drops it sends the old runs first.
    await host(page, { type: "setTextEditing", selector: null });
    expect(await page.locator("#lead").getAttribute("contenteditable")).toBeNull();
    expect(await page.locator("#line").innerText()).toBe("Identity: Explore more");
  });

  it("lets presses inside the typed element place the caret and select a word", async () => {
    const page = await openPage();
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    const [x, y] = await center(page, "#leaf");
    await page.mouse.click(x, y);
    const pick = (await messages(page, "picked"))[0]!;
    await host(page, { type: "setSelection", selector: pick.selector });
    await host(page, { type: "setTextEditing", selector: pick.selector, text: "Plain leaf text" });
    await page.mouse.dblclick(x - 280, y);
    expect(await page.locator("#leaf").getAttribute("contenteditable")).not.toBeNull();
    const picksBefore = (await messages(page, "picked")).length;
    await page.mouse.dblclick(x - 280, y);
    expect(await page.evaluate("window.getSelection().toString()")).toMatch(/^\w+\s?$/);
    expect((await messages(page, "picked")).length).toBe(picksBefore);
  });

  it("leaves a deck's keys to the page while nothing is selected", async () => {
    const page = await openPage();
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    await page.keyboard.press("ArrowRight");
    expect(await page.evaluate("window.pageKeys")).toEqual(["ArrowRight"]);
    // A selection takes the keys again.
    await host(page, { type: "setSelection", selector: "#leaf" });
    await page.keyboard.press("ArrowLeft");
    expect(await page.evaluate("window.pageKeys")).toEqual(["ArrowRight"]);
  });

  it("forwards a bare letter to the host in a pick mode, never in none, typing, a field or with a modifier", async () => {
    const page = await openPage(`${BODY}<input id="field">`);
    if (!page) return;
    const keys = async () => (await messages(page, "pageKey")).map((m) => m.key);
    await page.keyboard.press("v");
    expect(await keys()).toEqual([]);

    await host(page, { type: "setMode", mode: "edit", sticky: true });
    await page.keyboard.press("c");
    // Nothing selected: the page keeps the key as well.
    expect(await page.evaluate("window.pageKeys")).toEqual(["v", "c"]);
    await host(page, { type: "setSelection", selector: "#leaf" });
    await page.keyboard.press("b");
    expect(await page.evaluate("window.pageKeys")).toEqual(["v", "c"]);
    await page.keyboard.press("Shift+V");
    await page.keyboard.press("Control+c");
    await page.keyboard.press("Alt+b");
    await page.keyboard.press("Meta+v");
    await page.keyboard.press("1");
    expect(await keys()).toEqual(["c", "b"]);

    await page.focus("#field");
    await page.keyboard.press("v");
    expect(await keys()).toEqual(["c", "b"]);
    await page.evaluate("document.activeElement.blur()");

    await host(page, { type: "setTextEditing", selector: "#leaf", text: null });
    await page.keyboard.press("Enter");
    await page.keyboard.press("x");
    expect(await keys()).toEqual(["c", "b"]);
    await host(page, { type: "setTextEditing", selector: null });

    await host(page, { type: "setMode", mode: "comment" });
    await page.keyboard.press("v");
    expect(await keys()).toEqual(["c", "b", "v"]);

    await host(page, { type: "setMode", mode: "none" });
    await host(page, { type: "setSelection", selector: null });
    await page.keyboard.press("v");
    expect(await keys()).toEqual(["c", "b", "v"]);
  });

  it("hovers and picks what the user sees, nothing on a slide's empty backdrop", async () => {
    const page = await openPage(SLIDE);
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    const hovered = async (x: number, y: number) => {
      await page.mouse.move(x, y);
      return page.evaluate(`(() => {
        const box = window.__mokunPickOverlay && window.__mokunPickOverlay.box;
        return box && box.style.display === "block" ? Math.round(parseFloat(box.style.width)) : 0;
      })()`);
    };
    // The slide's empty area and its full-size wrapper are the backdrop.
    expect(await hovered(700, 550)).toBe(0);
    // The grid's gap and the card's padding name the card, not the invisible grid.
    const card = (await page.locator("#card").boundingBox())!;
    const grid = (await page.locator("#grid").boundingBox())!;
    expect(await hovered(grid.x + grid.width / 2, grid.y + 4)).toBe(Math.round(card.width));
    expect(await hovered(card.x + 6, card.y + card.height / 2)).toBe(Math.round(card.width));

    await page.mouse.click(grid.x + grid.width / 2, grid.y + 4);
    expect((await messages(page, "picked")).at(-1)?.element.id).toBe("card");
    await page.mouse.click(700, 550);
    expect(await messages(page, "deselected")).toHaveLength(1);
  });

  it("drops the hover when the pointer leaves the page or the host says it did", async () => {
    const page = await openPage(SLIDE);
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    const [x, y] = await center(page, "#title");
    await page.mouse.move(x, y);
    const shown =
      "window.__mokunPickOverlay ? window.__mokunPickOverlay.box.style.display : 'gone'";
    expect(await page.evaluate(shown)).toBe("block");
    await page.evaluate(
      `document.getElementById("title").dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: null }))`
    );
    // A synthetic event is page script, not the pointer.
    expect(await page.evaluate(shown)).toBe("block");
    await page.mouse.move(x, -20);
    expect(await page.evaluate(shown)).not.toBe("block");
    // A native control over the page: the host says the pointer left.
    await page.mouse.move(x, y);
    expect(await page.evaluate(shown)).toBe("block");
    await host(page, { type: "pointerLeft" });
    expect(await page.evaluate(shown)).not.toBe("block");
  });

  it("keeps one-shot picks one-shot without sticky", async () => {
    const page = await openPage();
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit" });
    const [bx, by] = await center(page, "#cta");
    await page.mouse.click(bx, by);
    await page.mouse.click(bx, by);
    expect(await messages(page, "picked")).toHaveLength(1);
    expect(await page.evaluate("window.clicks")).toBe(1);
  });
  it("says textTyping as soon as the element takes the user's keys", async () => {
    const page = await openPage();
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    await host(page, { type: "setSelection", selector: "#leaf" });
    await host(page, { type: "setTextEditing", selector: "#leaf" });
    expect(await messages(page, "textTyping")).toHaveLength(0);
    await page.keyboard.press("Enter");
    expect((await messages(page, "textTyping")).at(-1)).toMatchObject({ selector: "#leaf" });
  });

  it("sends textDone on Enter and Tab while typing and writes no line break", async () => {
    const page = await openPage();
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    await host(page, { type: "setSelection", selector: "#leaf" });
    await host(page, { type: "setTextEditing", selector: "#leaf" });
    await page.keyboard.press("Enter");
    await page.keyboard.type("!");
    await page.keyboard.press("Shift+Enter");
    expect(await messages(page, "textDone")).toHaveLength(0);
    await page.keyboard.press("Enter");
    expect(await messages(page, "textDone")).toEqual([{ type: "textDone", selector: "#leaf" }]);
    await page.keyboard.press("Tab");
    expect(await messages(page, "textDone")).toHaveLength(2);
    // The host ends the typing; the agent does not.
    expect(await page.locator("#leaf").getAttribute("contenteditable")).not.toBeNull();
    expect(await page.locator("#leaf").innerText()).toBe("Plain leaf text!");
    expect(await page.evaluate("document.activeElement.id")).toBe("leaf");
  });

  it("a click only selects a text element; a double-click or Enter types, Esc keeps its meaning", async () => {
    const page = await openPage();
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    const [x, y] = await center(page, "#leaf");
    await page.mouse.click(x, y);
    const pick = (await messages(page, "picked"))[0]!;
    await host(page, { type: "setSelection", selector: pick.selector });
    await host(page, { type: "setTextEditing", selector: pick.selector, text: "Plain leaf text" });
    const leaf = page.locator("#leaf");
    expect(await leaf.getAttribute("contenteditable")).toBeNull();
    await page.keyboard.type("zz");
    expect(await messages(page, "textEdited")).toHaveLength(0);
    expect(await leaf.innerText()).toBe("Plain leaf text");

    // Shift+Enter and a modified Enter do not type.
    await page.keyboard.press("Shift+Enter");
    expect(await leaf.getAttribute("contenteditable")).toBeNull();

    await page.keyboard.press("Enter");
    expect(await leaf.getAttribute("contenteditable")).not.toBeNull();
    await page.keyboard.type("!");
    expect((await messages(page, "textEdited")).at(-1)!.text).toBe("Plain leaf text!");
    // Enter ends the typing through the host and is not a second start.
    await page.keyboard.press("Enter");
    expect(await messages(page, "textDone")).toHaveLength(1);
    await page.keyboard.press("Escape");
    expect(await messages(page, "escape")).toHaveLength(1);
    // The host ends the typing; a later Enter has nothing armed to start.
    await host(page, { type: "setTextEditing", selector: null });
    expect(await leaf.getAttribute("contenteditable")).toBeNull();
    await page.keyboard.press("Enter");
    expect(await leaf.getAttribute("contenteditable")).toBeNull();
  });

  it("starts typing at the double-click point, also when the host names the element a moment later", async () => {
    const page = await openPage();
    if (!page) return;
    await host(page, { type: "setMode", mode: "edit", sticky: true });
    const box = (await page.locator("#leaf").boundingBox())!;
    await page.mouse.click(box.x + 40, box.y + 10);
    const pick = (await messages(page, "picked"))[0]!;
    await page.mouse.dblclick(box.x + 40, box.y + 10);
    // Not armed yet: the double-click waits for the host.
    expect(await page.locator("#leaf").getAttribute("contenteditable")).toBeNull();
    await host(page, { type: "setSelection", selector: pick.selector });
    await host(page, { type: "setTextEditing", selector: pick.selector, text: "Plain leaf text" });
    expect(await page.locator("#leaf").getAttribute("contenteditable")).not.toBeNull();
    await page.keyboard.type("Q");
    expect((await messages(page, "textEdited")).at(-1)!.text).toBe("Plain leaf textQ");

    // Armed again, a double-click puts the caret where the pointer is, not at the end.
    await host(page, { type: "setTextEditing", selector: null });
    const [cx, cy] = await center(page, "#leaf");
    await host(page, { type: "setTextEditing", selector: "#leaf", text: "Plain leaf textQ" });
    await page.mouse.dblclick(cx - 300 + 10, cy);
    const caret = (await page.evaluate(
      "(() => { const s = getSelection(); return [s.anchorNode.textContent, s.anchorOffset, s.isCollapsed]; })()"
    )) as [string, number, boolean];
    expect(caret[2]).toBe(true);
    expect(caret[1]).toBeLessThan(5);
  });
});
