/**
 * Direct manipulation in a real page (Chromium stands in for the native
 * webviews): a drag reorders, a spacing or resize handle drags, an align
 * button presses — each shows by itself while the pointer is down and sends
 * ONE `directEdit` message on release; none of it runs unless the host
 * switched it on and no mode or text editing is in the way.
 */

import { afterEach, describe, expect, it } from "vitest";

import type { Browser, Page } from "playwright";
import { loadPlaywrightModule } from "../tools/browser-verify/playwright.js";
import { DESIGN_PREVIEW_AGENT_BUNDLE } from "../tools/design-preview-agent-bundle.generated.js";
import { alignParts, handleParts, unionBox, type Box } from "./direct-edit-geometry.js";

let browser: Browser | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
});

const BODY = `<body style="margin:0;font:14px sans-serif">
<div id="list" style="padding:20px">
  <p id="a" style="margin:0;height:60px;background:#ddd">Alpha</p>
  <p id="b" style="margin:0;height:60px;background:#bbb">Beta</p>
  <p id="c" style="margin:0;height:60px;background:#999">Gamma</p>
</div>
<div id="card" style="margin:20px 0 0 300px;padding:10px;width:100px;height:60px;box-sizing:content-box;border:0;background:#8cf">Card</div>
<div id="row" style="display:flex;gap:10px;padding:20px;height:120px;margin-top:20px">
  <div id="x" style="width:60px;height:30px;background:#fc8">X</div>
  <div id="y" style="width:60px;height:50px;background:#8fc">Y</div>
</div>
<div style="height:1200px"></div></body>`;

async function openPage(): Promise<Page | null> {
  const playwright = await loadPlaywrightModule();
  if (!playwright) return null;
  browser = await playwright.chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const stub = `window.sent = [];
    window.webkit = { messageHandlers: { mokunDesignPreview: {
      postMessage: (msg) => window.sent.push(JSON.parse(JSON.stringify(msg))) } } };`;
  await page.setContent(
    `<!doctype html><html><head><title>Menu</title><script>${stub}</script><script>${DESIGN_PREVIEW_AGENT_BUNDLE}</script></head>${BODY}</html>`
  );
  return page;
}

const host = (page: Page, msg: unknown): Promise<unknown> =>
  page.evaluate(`window.mokunDesignPreview.receive(${JSON.stringify(msg)})`);

const edits = async (page: Page): Promise<Array<Record<string, any>>> =>
  ((await page.evaluate("window.sent")) as Array<Record<string, any>>).filter(
    (msg) => msg.type === "directEdit"
  );

const boxOf = async (page: Page, selector: string): Promise<Box> => {
  const box = (await page.locator(selector).boundingBox())!;
  return { left: box.x, top: box.y, width: box.width, height: box.height };
};

/** Select an element the way the host does after an Edit pick, with the gestures on. */
async function select(page: Page, selector: string): Promise<void> {
  await host(page, { type: "setSelection", selector });
  await host(page, { type: "setDirectEdit", enabled: true });
}

/** Press at `from`, move in steps to `to` (the gesture shows meanwhile), release. */
async function drag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  options: { release?: boolean } = {}
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
  if (options.release !== false) await page.mouse.up();
}

const computed = (page: Page, selector: string, property: string): Promise<string> =>
  page.evaluate(
    `getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue(${JSON.stringify(property)})`
  );

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "design preview agent: direct manipulation (Chromium)",
  () => {
    it("drags the selected element among its siblings and sends one reorder on release", async () => {
      const page = await openPage();
      if (!page) return;
      await select(page, "#b");
      const a = await boxOf(page, "#a");
      const b = await boxOf(page, "#b");
      await drag(
        page,
        { x: b.left + 40, y: b.top + 30 },
        { x: a.left + 40, y: a.top + 10 },
        { release: false }
      );
      // Nothing leaves the page while the pointer is down, and the page is not moved yet.
      expect(await edits(page)).toHaveLength(0);
      expect(
        await page.evaluate("[...document.querySelectorAll('#list > p')].map(p => p.id)")
      ).toEqual(["a", "b", "c"]);
      await page.mouse.up();

      expect(await edits(page)).toEqual([
        {
          type: "directEdit",
          edit: { kind: "reorder", selector: "#b", relativeTo: "#a", position: "before" },
          selection: ["#b"]
        }
      ]);
      // The shown page already has it, and the element stays selected.
      expect(
        await page.evaluate("[...document.querySelectorAll('#list > p')].map(p => p.id)")
      ).toEqual(["b", "a", "c"]);
      const moved = (await boxOf(page, "#b")).top;
      expect(moved).toBe(a.top);
    }, 30_000);

    it("sends nothing for a drag that lands where the element already is, or for a click", async () => {
      const page = await openPage();
      if (!page) return;
      await select(page, "#b");
      const b = await boxOf(page, "#b");
      await page.mouse.click(b.left + 40, b.top + 30);
      await drag(page, { x: b.left + 40, y: b.top + 30 }, { x: b.left + 40, y: b.top + 55 });
      expect(await edits(page)).toHaveLength(0);
      expect(await page.evaluate("document.querySelector('#list').children.length")).toBe(3);
    }, 30_000);

    it("drags a margin handle, shows the value at once and sends one spacing edit", async () => {
      const page = await openPage();
      if (!page) return;
      await select(page, "#card");
      const card = await boxOf(page, "#card");
      const top = handleParts(card, { resize: true }).find((part) => part.id === "margin:top")!;
      const grip = { x: top.x + top.w / 2, y: top.y + top.h / 2 };
      await drag(page, grip, { x: grip.x, y: grip.y - 12 }, { release: false });
      expect(await computed(page, "#card", "margin-top")).toBe("32px");
      expect(await edits(page)).toHaveLength(0);
      await page.mouse.up();

      expect(await edits(page)).toEqual([
        {
          type: "directEdit",
          edit: { kind: "spacing", selector: "#card", margin: { top: "32px" } }
        }
      ]);
      // The gesture's look stays until the host shows the saved rules.
      expect(await computed(page, "#card", "margin-top")).toBe("32px");
      await host(page, { type: "setPreviewStyles", css: null });
      expect(await computed(page, "#card", "margin-top")).toBe("20px");
    }, 30_000);

    it("drags a padding handle inward and never below zero", async () => {
      const page = await openPage();
      if (!page) return;
      await select(page, "#card");
      const card = await boxOf(page, "#card");
      const left = handleParts(card, { resize: true }).find((part) => part.id === "padding:left")!;
      const grip = { x: left.x + left.w / 2, y: left.y + left.h / 2 };
      await drag(page, grip, { x: grip.x + 18, y: grip.y });
      expect((await edits(page))[0]!.edit).toEqual({
        kind: "spacing",
        selector: "#card",
        padding: { left: "28px" }
      });
      await drag(page, grip, { x: grip.x - 80, y: grip.y });
      expect((await edits(page)).at(-1)!.edit.padding.left).toBe("0px");
    }, 30_000);

    it("resizes with the east and south-east handles in the element's own width and height", async () => {
      const page = await openPage();
      if (!page) return;
      await select(page, "#card");
      const card = await boxOf(page, "#card");
      const east = handleParts(card, { resize: true }).find((part) => part.id === "resize:e")!;
      const grip = { x: east.x + east.w / 2, y: east.y + east.h / 2 };
      await drag(page, grip, { x: grip.x + 30, y: grip.y });
      // Content-box: 120px outer box = 100px width + 20px padding.
      expect((await edits(page))[0]).toEqual({
        type: "directEdit",
        edit: { kind: "resize", selector: "#card", width: "130px" }
      });
      await host(page, { type: "setPreviewStyles", css: null });

      const both = handleParts(await boxOf(page, "#card"), { resize: true }).find(
        (part) => part.id === "resize:se"
      )!;
      const corner = { x: both.x + both.w / 2, y: both.y + both.h / 2 };
      await drag(page, corner, { x: corner.x - 20, y: corner.y + 10 });
      expect((await edits(page))[1]!.edit).toEqual({
        kind: "resize",
        selector: "#card",
        width: "80px",
        height: "70px"
      });
    }, 30_000);

    it("aligns a multi-selection with one button press that carries the parent's layout", async () => {
      const page = await openPage();
      if (!page) return;
      await host(page, { type: "setMode", mode: "edit" });
      const x = await boxOf(page, "#x");
      const y = await boxOf(page, "#y");
      await page.keyboard.down("Shift");
      await page.mouse.click(x.left + 5, x.top + 5);
      await page.mouse.click(y.left + 5, y.top + 5);
      await page.keyboard.up("Shift");
      await host(page, { type: "setMode", mode: "none" });
      await host(page, { type: "setDirectEdit", enabled: true });

      const union = unionBox([x, y])!;
      const button = alignParts(union, { width: 800, height: 600 }).find(
        (part) => part.id === "align:y:center"
      )!;
      await page.mouse.click(button.x + button.w / 2, button.y + button.h / 2);
      expect(await edits(page)).toEqual([
        {
          type: "directEdit",
          edit: {
            kind: "align",
            selectors: ["#x", "#y"],
            axis: "y",
            mode: "center",
            container: { display: "flex", direction: "row" }
          }
        }
      ]);
      // Pressing on a button and releasing elsewhere is no press.
      await page.mouse.move(button.x + 5, button.y + 5);
      await page.mouse.down();
      await page.mouse.move(button.x + 5, button.y + 200, { steps: 3 });
      await page.mouse.up();
      expect(await edits(page)).toHaveLength(1);
    }, 30_000);

    it("cancels a gesture with Esc: nothing is sent, the page is as it was", async () => {
      const page = await openPage();
      if (!page) return;
      await select(page, "#card");
      const card = await boxOf(page, "#card");
      const south = handleParts(card, { resize: true }).find((part) => part.id === "resize:s")!;
      const grip = { x: south.x + south.w / 2, y: south.y + south.h / 2 };
      await drag(page, grip, { x: grip.x, y: grip.y + 40 }, { release: false });
      expect(await computed(page, "#card", "height")).toBe("100px");
      await page.keyboard.press("Escape");
      await page.mouse.up();
      expect(await computed(page, "#card", "height")).toBe("60px");
      expect(await edits(page)).toHaveLength(0);
      // Esc taken by the gesture does not also leave the selection.
      const sent = (await page.evaluate("window.sent")) as Array<{ type: string }>;
      expect(sent.some((msg) => msg.type === "escape")).toBe(false);
    }, 30_000);

    it("does nothing unless the host switched it on, and not while a mode or text editing is on", async () => {
      const page = await openPage();
      if (!page) return;
      const card = await boxOf(page, "#card");
      const south = handleParts(card, { resize: true }).find((part) => part.id === "resize:s")!;
      const grip = { x: south.x + south.w / 2, y: south.y + south.h / 2 };
      const attempt = async () => {
        await drag(page, grip, { x: grip.x, y: grip.y + 30 });
        await host(page, { type: "setPreviewStyles", css: null });
        return edits(page);
      };

      // A selection alone (any other mode of the host) is not Edit mode.
      await host(page, { type: "setSelection", selector: "#card" });
      expect(await attempt()).toHaveLength(0);
      expect(await computed(page, "#card", "height")).toBe("60px");

      // On, but a pick mode is running: the press picks instead.
      await host(page, { type: "setDirectEdit", enabled: true });
      await host(page, { type: "setMode", mode: "reference" });
      expect(await attempt()).toHaveLength(0);
      await host(page, { type: "setMode", mode: "none" });

      // On, but the element is being typed into.
      await host(page, { type: "setSelection", selector: "#card" });
      await host(page, { type: "setTextEditing", selector: "#card", text: "Card" });
      await page.keyboard.press("Enter");
      expect(await attempt()).toHaveLength(0);
      await host(page, { type: "setTextEditing", selector: null });

      // Switched off again, the handles are gone.
      await host(page, { type: "setDirectEdit", enabled: false });
      expect(await attempt()).toHaveLength(0);
      expect(await computed(page, "#card", "height")).toBe("60px");

      // And on with nothing in the way, the same drag works.
      await host(page, { type: "setSelection", selector: "#card" });
      await host(page, { type: "setDirectEdit", enabled: true });
      expect(await attempt()).toHaveLength(1);
    }, 30_000);
    it("works in sticky edit mode: a body drag reorders once, a plain click stays a click", async () => {
      const page = await openPage();
      if (!page) return;
      await host(page, { type: "setMode", mode: "edit", sticky: true });
      await select(page, "#b");
      const a = await boxOf(page, "#a");
      const b = await boxOf(page, "#b");
      const picks = async (): Promise<number> =>
        ((await page.evaluate("window.sent")) as Array<{ type: string }>).filter(
          (msg) => msg.type === "picked"
        ).length;

      await page.mouse.click(b.left + 40, b.top + 30);
      expect(await edits(page)).toHaveLength(0);
      expect(await picks()).toBe(1);

      await drag(page, { x: b.left + 40, y: b.top + 30 }, { x: a.left + 40, y: a.top + 10 });
      expect(await edits(page)).toHaveLength(1);
      expect(await edits(page).then((all) => all[0]!.edit.kind)).toBe("reorder");
      // The click that ends the drag picks nothing.
      expect(await picks()).toBe(1);
      expect(
        await page.evaluate("[...document.querySelectorAll('#list > p')].map(p => p.id)")
      ).toEqual(["b", "a", "c"]);
    }, 30_000);

    it("drags, resizes and spaces a text element that is armed for typing like a box", async () => {
      const page = await openPage();
      if (!page) return;
      await host(page, { type: "setMode", mode: "edit", sticky: true });
      await select(page, "#b");
      await host(page, { type: "setTextEditing", selector: "#b", text: "Beta" });
      const a = await boxOf(page, "#a");
      const b = await boxOf(page, "#b");
      await drag(page, { x: b.left + 40, y: b.top + 30 }, { x: a.left + 40, y: a.top + 10 });
      expect((await edits(page))[0]!.edit.kind).toBe("reorder");
      expect(await page.locator("#b").getAttribute("contenteditable")).toBeNull();

      await select(page, "#card");
      await host(page, { type: "setTextEditing", selector: "#card", text: "Card" });
      const card = await boxOf(page, "#card");
      const east = handleParts(card, { resize: true }).find((part) => part.id === "resize:e")!;
      const grip = { x: east.x + east.w / 2, y: east.y + east.h / 2 };
      await drag(page, grip, { x: grip.x + 30, y: grip.y });
      expect((await edits(page))[1]!.edit).toEqual({
        kind: "resize",
        selector: "#card",
        width: "130px"
      });
      const top = handleParts(await boxOf(page, "#card"), { resize: true }).find(
        (part) => part.id === "margin:top"
      )!;
      const lip = { x: top.x + top.w / 2, y: top.y + top.h / 2 };
      await drag(page, lip, { x: lip.x, y: lip.y + 12 });
      expect((await edits(page))[2]!.edit.kind).toBe("spacing");
      expect(await page.locator("#card").getAttribute("contenteditable")).toBeNull();
    }, 30_000);

    it("a double-click on a text element starts no drag", async () => {
      const page = await openPage();
      if (!page) return;
      await host(page, { type: "setMode", mode: "edit", sticky: true });
      await select(page, "#b");
      await host(page, { type: "setTextEditing", selector: "#b", text: "Beta" });
      const b = await boxOf(page, "#b");
      await page.mouse.dblclick(b.left + 20, b.top + 30);
      expect(await edits(page)).toHaveLength(0);
      expect(await page.locator("#b").getAttribute("contenteditable")).not.toBeNull();
      const a = await boxOf(page, "#a");
      await drag(page, { x: b.left + 40, y: b.top + 30 }, { x: a.left + 40, y: a.top + 10 });
      // Typing owns the presses now: no reorder.
      expect(await edits(page)).toHaveLength(0);
    }, 30_000);

    it("starts no gesture in sticky mode while text is typed", async () => {
      const page = await openPage();
      if (!page) return;
      await host(page, { type: "setMode", mode: "edit", sticky: true });
      await select(page, "#b");
      await host(page, { type: "setTextEditing", selector: "#b" });
      await page.keyboard.press("Enter");
      const a = await boxOf(page, "#a");
      const b = await boxOf(page, "#b");
      await drag(page, { x: b.left + 40, y: b.top + 30 }, { x: a.left + 40, y: a.top + 10 });
      expect(await edits(page)).toHaveLength(0);
    }, 30_000);
  }
);
