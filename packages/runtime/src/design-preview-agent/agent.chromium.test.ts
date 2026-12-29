/**
 * The design preview agent in a real page (Chromium stands in for the native
 * webviews): the host switches a mode, a click picks instead of reaching the
 * page, pins / selection / preview styles draw, keys and scroll report.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import type { Browser, Page } from "playwright";
import { loadPlaywrightModule } from "../tools/browser-verify/playwright.js";
import { PICKED_STYLE_PROPERTIES, SELECTION_MAX_ELEMENTS } from "./protocol.js";
import { DESIGN_PREVIEW_AGENT_BUNDLE } from "../tools/design-preview-agent-bundle.generated.js";

let browser: Browser | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
});

const PAGE = `<!doctype html><html><head><title>Landing</title></head><body style="margin:0">
<header><h1 style="margin:40px">Ship faster</h1></header>
<button id="cta" aria-label="Start free trial" style="margin:20px;color:rgb(1,2,3)"
  onclick="document.title='clicked'">Start</button>
<div style="height:2000px"></div></body></html>`;

/** A page whose agent posts into `window.sent` (the Mac handler shape). */
async function openAgentPage(extraBody = ""): Promise<Page | null> {
  const playwright = await loadPlaywrightModule();
  if (!playwright) return null;
  browser = await playwright.chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const stub = `window.sent = [];
    window.webkit = { messageHandlers: { mokunDesignPreview: {
      postMessage: (msg) => window.sent.push(JSON.parse(JSON.stringify(msg))) } } };`;
  await page.setContent(
    PAGE.replace(
      "</head>",
      `<script>${stub}</script><script>${DESIGN_PREVIEW_AGENT_BUNDLE}</script></head>`
    ).replace("<div style", `${extraBody}<div style`)
  );
  return page;
}

const sent = (page: Page): Promise<Array<Record<string, unknown>>> =>
  page.evaluate("window.sent") as Promise<Array<Record<string, unknown>>>;

/** A click with Shift held (Playwright's mouse has no modifiers option). */
async function shiftClick(page: Page, x: number, y: number): Promise<void> {
  await page.keyboard.down("Shift");
  await page.mouse.click(x, y);
  await page.keyboard.up("Shift");
}

const host = (page: Page, msg: unknown): Promise<unknown> =>
  page.evaluate(`window.mokunDesignPreview.receive(${JSON.stringify(msg)})`);

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "design preview agent (Chromium)",
  () => {
    it("reports ready, picks without clicking the page, and ends the mode", async () => {
      const page = await openAgentPage();
      if (!page) return;
      const ready = (await sent(page))[0];
      expect(ready).toMatchObject({ type: "ready", title: "Landing", scroll: { x: 0, y: 0 } });

      await host(page, { type: "setMode", mode: "edit" });
      const box = (await page.locator("#cta").boundingBox())!;
      await page.mouse.move(box.x + 5, box.y + 5);
      await page.mouse.click(box.x + 5, box.y + 5);
      expect(await page.title()).toBe("Landing");
      const picked = (await sent(page)).find((msg) => msg.type === "picked");
      expect(picked).toMatchObject({
        purpose: "edit",
        selector: "#cta",
        label: "button · Start free trial",
        element: { tag: "button", name: "Start free trial", id: "cta" },
        style: { text: "Start", style: { color: "rgb(1, 2, 3)" } }
      });
      // The facts carry the computed style that matters for an edit, minus initial values.
      const styles = (picked as { element: { computedStyles: Record<string, string> } }).element
        .computedStyles;
      expect(styles).toMatchObject({ color: "rgb(1, 2, 3)", margin: "20px" });
      expect(
        Object.keys(styles).every((name) => PICKED_STYLE_PROPERTIES.includes(name as never))
      ).toBe(true);
      expect(styles).not.toHaveProperty("box-shadow");
      expect(styles).not.toHaveProperty("gap");
      expect(styles).not.toHaveProperty("border-radius");
      // One element picked: the selection is that element.
      expect((picked as { elements: unknown[] }).elements).toEqual([
        (picked as { element: unknown }).element
      ]);
      // The mode ended with the pick: the next click reaches the page.
      await page.mouse.click(box.x + 5, box.y + 5);
      expect(await page.title()).toBe("clicked");
    }, 30_000);

    it("says a picked image is one, with its alt, fit and source, for an img and for a picture", async () => {
      const dot = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
      const page = await openAgentPage(
        `<img id="hero" src="${dot}" alt="The team" style="display:block;width:100px;height:60px;object-fit:cover;margin-left:300px">` +
          `<picture id="pic"><source srcset="${dot}" media="(min-width: 10px)"><img id="inner" src="${dot}" style="display:block;width:100px;height:60px;margin-left:300px"></picture>`
      );
      if (!page) return;
      await host(page, { type: "setMode", mode: "edit" });
      const box = (await page.locator("#hero").boundingBox())!;
      await page.mouse.click(box.x + 5, box.y + 5);
      const picked = (await sent(page)).find((msg) => msg.type === "picked");
      expect(picked).toMatchObject({
        selector: "#hero",
        image: {
          selector: "#hero",
          src: dot,
          alt: "The team",
          objectFit: "cover",
          srcset: false,
          inPicture: false
        }
      });
      // A picked picture reports its img, with the img's own selector.
      await host(page, { type: "setMode", mode: "edit" });
      const inner = (await page.locator("#inner").boundingBox())!;
      await page.mouse.click(inner.x + 5, inner.y + 5);
      const second = (await sent(page)).filter((msg) => msg.type === "picked").at(-1);
      expect((second as { image: Record<string, unknown> }).image).toMatchObject({
        selector: "#inner",
        objectFit: "fill",
        srcset: true,
        inPicture: true
      });
      expect((second as { image: Record<string, unknown> }).image).not.toHaveProperty("alt");
      // A heading is no image.
      await host(page, { type: "setMode", mode: "edit" });
      const heading = (await page.locator("h1").boundingBox())!;
      await page.mouse.click(heading.x + 5, heading.y + 5);
      expect((await sent(page)).filter((msg) => msg.type === "picked").at(-1)).not.toHaveProperty(
        "image"
      );
    }, 30_000);

    it("collects a selection with Shift-clicks, outlines each element and clears it on one message", async () => {
      const page = await openAgentPage(
        `<p id="a" style="margin:20px">First</p><p id="b" style="margin:20px">Second</p>`
      );
      if (!page) return;
      const at = async (selector: string) => {
        const box = (await page.locator(selector).boundingBox())!;
        return { x: box.x + 5, y: box.y + 5 };
      };
      const picks = async () => (await sent(page)).filter((msg) => msg.type === "picked");
      const outlines = () =>
        page.evaluate(
          `Object.getOwnPropertyNames(window).filter((name) => name.startsWith("__mokunSelectionOverlay") && window[name]).length`
        );
      const selectors = (pick: Record<string, unknown> | undefined) =>
        ((pick?.elements ?? []) as Array<{ id?: string; path: Array<{ tag: string }> }>).map(
          (element) => element.id ?? element.path[0]!.tag
        );

      await host(page, { type: "setMode", mode: "reference" });
      const a = await at("#a");
      const b = await at("#b");
      await shiftClick(page, a.x, a.y);
      await shiftClick(page, b.x, b.y);
      expect(await outlines()).toBe(2);
      let all = await picks();
      expect(all).toHaveLength(2);
      // The mode stays on while collecting; the first element stays the primary.
      expect(selectors(all[1])).toEqual(["a", "b"]);
      expect(all[1]).toMatchObject({ selector: "#a", element: { id: "a" }, collecting: true });
      expect(await page.title()).toBe("Landing");

      // Shift on an element in the selection takes it out.
      await shiftClick(page, a.x, a.y);
      all = await picks();
      expect(selectors(all[2])).toEqual(["b"]);
      expect(all[2]).toMatchObject({ selector: "#b" });
      expect(await outlines()).toBe(1);

      // A plain click replaces the selection and ends the mode.
      await page.mouse.click(a.x, a.y);
      all = await picks();
      expect(selectors(all[3])).toEqual(["a"]);
      expect(all[3]).toMatchObject({ collecting: false });
      expect(await outlines()).toBe(1);

      // Clearing the selection removes every outline.
      await host(page, { type: "setMode", mode: "reference" });
      await shiftClick(page, b.x, b.y);
      expect(await outlines()).toBe(2);
      await host(page, { type: "setSelection", selector: null });
      expect(await outlines()).toBe(0);

      // Emptying a collected selection is reported as a selection box that is gone.
      await shiftClick(page, b.x, b.y);
      await shiftClick(page, b.x, b.y);
      const rects = (await sent(page)).filter((msg) => msg.type === "selectionRect");
      expect(rects.at(-1)).toMatchObject({ rect: null });
    }, 30_000);

    it("stops collecting at the selection cap and never collects a comment", async () => {
      const items = Array.from(
        { length: SELECTION_MAX_ELEMENTS + 2 },
        (_, n) => `<p id="n${n}" style="margin:0;height:20px">Item ${n}</p>`
      ).join("");
      const page = await openAgentPage(items);
      if (!page) return;
      await host(page, { type: "setMode", mode: "reference" });
      for (let n = 0; n < SELECTION_MAX_ELEMENTS + 2; n++) {
        const box = (await page.locator(`#n${n}`).boundingBox())!;
        await shiftClick(page, box.x + 5, box.y + 5);
      }
      const last = (await sent(page)).filter((msg) => msg.type === "picked").at(-1)!;
      expect((last.elements as unknown[]).length).toBe(SELECTION_MAX_ELEMENTS);

      await host(page, { type: "setSelection", selector: null });
      await host(page, { type: "setMode", mode: "comment" });
      const box = (await page.locator("#n0").boundingBox())!;
      await shiftClick(page, box.x + 5, box.y + 5);
      const comment = (await sent(page)).filter((msg) => msg.purpose === "comment").at(-1)!;
      expect((comment.elements as unknown[]).length).toBe(1);
      // A comment pin is one element: the pick ended the mode, the next click reaches the page.
      const cta = (await page.locator("#cta").boundingBox())!;
      await page.mouse.click(cta.x + 5, cta.y + 5);
      expect(await page.title()).toBe("clicked");
    }, 30_000);

    it("previews <html> attributes as a set and restores the page's own values", async () => {
      const page = await openAgentPage();
      if (!page) return;
      const root = (name: string) =>
        page.evaluate(`document.documentElement.getAttribute(${JSON.stringify(name)})`);
      await page.evaluate("document.documentElement.setAttribute('data-hero', 'split')");

      await host(page, {
        type: "setPreviewAttributes",
        attributes: { "data-hero": "centered", "data-motion": "off", onclick: "x" }
      });
      expect(await root("data-hero")).toBe("centered");
      expect(await root("data-motion")).toBe("off");
      expect(await root("onclick")).toBeNull();

      // The next message is the whole set: data-motion left it and goes back to absent.
      await host(page, { type: "setPreviewAttributes", attributes: { "data-hero": null } });
      expect(await root("data-hero")).toBeNull();
      expect(await root("data-motion")).toBeNull();

      await host(page, { type: "setPreviewAttributes", attributes: null });
      expect(await root("data-hero")).toBe("split");
    }, 30_000);

    it("draws pins, selection and preview styles, and reports keys and scroll", async () => {
      const page = await openAgentPage();
      if (!page) return;
      await host(page, {
        type: "setMarkers",
        markers: [
          { n: 1, selector: "#cta", label: "bigger" },
          { n: 2, selector: "h1" }
        ]
      });
      expect(
        await page.evaluate(
          "document.getElementById('mokun-pane-markers').shadowRoot.querySelectorAll('.m').length"
        )
      ).toBe(2);

      await host(page, {
        type: "setPreviewStyles",
        css: "#cta { color: rgb(255, 0, 0) !important; }"
      });
      expect(await page.evaluate("getComputedStyle(document.getElementById('cta')).color")).toBe(
        "rgb(255, 0, 0)"
      );
      await host(page, { type: "setPreviewStyles", css: null });
      expect(await page.evaluate("getComputedStyle(document.getElementById('cta')).color")).toBe(
        "rgb(1, 2, 3)"
      );

      await host(page, { type: "setSelection", selector: "#cta" });
      await host(page, { type: "scrollTo", x: 0, y: 30 });
      await page.waitForFunction("window.sent.some((m) => m.type === 'scroll' && m.y === 30)");
      await page.waitForFunction(
        "window.sent.filter((m) => m.type === 'selectionRect' && m.rect).length >= 2"
      );
      const rects = (await sent(page)).filter((msg) => msg.type === "selectionRect");
      const first = rects[0]!.rect as { y: number };
      const last = rects.at(-1)!.rect as { y: number };
      expect(first.y - last.y).toBe(30);

      await host(page, { type: "setMode", mode: "comment" });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Meta+Equal");
      await page.keyboard.press("Control+Digit9");
      const tail = (await sent(page)).slice(-3);
      expect(tail).toEqual([
        { type: "escape" },
        { type: "zoomKey", key: "in" },
        { type: "zoomKey", key: "fit" }
      ]);

      // No mode on: the page keeps Esc, the host still hears it (Present ends on it).
      await page.keyboard.press("Escape");
      expect((await sent(page)).at(-1)).toEqual({ type: "escape" });
    }, 30_000);

    it("forwards the history chords of the platform, except where the user types", async () => {
      const page = await openAgentPage(
        `<input id="field" style="display:block"><div id="bold" contenteditable="true">x</div>
         <div id="box" role="textbox" tabindex="0">y</div><p id="copy">Hello</p>`
      );
      if (!page) return;
      const platform = (name: string): Promise<unknown> =>
        page.evaluate(
          `Object.defineProperty(navigator, "platform", { configurable: true, get: () => "${name}" })`
        );
      const history = async (): Promise<unknown[]> =>
        (await sent(page)).filter((msg) => msg.type === "historyKey");
      // A page listener sees only the Z key the Mac chord does not own (Ctrl+Z).
      await page.evaluate(
        `window.pageKeys = 0; addEventListener("keydown", (e) => { if (e.code === "KeyZ") window.pageKeys++; })`
      );

      await platform("MacIntel");
      await page.keyboard.press("Meta+KeyZ");
      await page.keyboard.press("Meta+Shift+KeyZ");
      await page.keyboard.press("Control+KeyZ");
      expect(await history()).toEqual([
        { type: "historyKey", direction: "undo" },
        { type: "historyKey", direction: "redo" }
      ]);
      expect(await page.evaluate("window.pageKeys")).toBe(1);

      await platform("Win32");
      await page.keyboard.press("Control+KeyZ");
      await page.keyboard.press("Control+Shift+KeyZ");
      await page.keyboard.press("Control+KeyY");
      await page.keyboard.press("Meta+KeyZ");
      await page.keyboard.press("Alt+Control+KeyZ");
      expect((await history()).slice(2)).toEqual([
        { type: "historyKey", direction: "undo" },
        { type: "historyKey", direction: "redo" },
        { type: "historyKey", direction: "redo" }
      ]);

      await platform("Linux x86_64");
      await page.keyboard.press("Control+KeyY");
      expect(await history()).toHaveLength(5);

      // Typing keeps its own undo: a field, an editable element, a textbox role, the in-place text edit.
      const before = (await history()).length;
      for (const selector of ["#field", "#bold", "#box"]) {
        await page.locator(selector).focus();
        await page.keyboard.press("Control+KeyZ");
      }
      await page.locator("#field").blur();
      await host(page, { type: "setTextEditing", selector: "#copy" });
      await page.keyboard.press("Enter");
      await page.keyboard.press("Control+KeyZ");
      await host(page, { type: "setTextEditing", selector: null });
      expect(await history()).toHaveLength(before);
      await page.keyboard.press("Control+KeyZ");
      expect(await history()).toHaveLength(before + 1);
    }, 30_000);

    it("takes an Edit pick when the page itself sits in the host's iframe (the Tauri preview)", async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      browser = await playwright.chromium.launch({ headless: true });
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await page.setContent(
        `<!doctype html><html><body style="margin:0"><script>window.sent = [];
         addEventListener("message", (event) => window.sent.push(JSON.parse(JSON.stringify(event.data))));
         </script><iframe id="preview" style="width:780px;height:580px;border:0"></iframe></body></html>`
      );
      const inner = PAGE.replace(
        "</head>",
        `<script>${DESIGN_PREVIEW_AGENT_BUNDLE}</script></head>`
      );
      await page.locator("#preview").evaluate((frame, html) => {
        (frame as HTMLIFrameElement).srcdoc = html as string;
      }, inner);
      const frame = (await (await page.locator("#preview").elementHandle())!.contentFrame())!;
      await frame.waitForLoadState();
      await frame.waitForFunction("Boolean(window.mokunDesignPreview)");
      await frame.evaluate(
        `window.mokunDesignPreview.receive(${JSON.stringify({ type: "setMode", mode: "edit" })})`
      );
      const box = (await frame.locator("h1").boundingBox())!;
      const before = (await page.evaluate("window.sent.length")) as number;
      await page.mouse.click(box.x + 10, box.y + 10);
      await page.waitForFunction(`window.sent.length > ${before}`);
      const messages = (await page.evaluate("window.sent")) as Array<
        Record<string, Record<string, unknown>>
      >;
      const posted = messages.map((entry) => entry.mokunDesignPreview).filter(Boolean);
      expect(posted.some((msg) => msg!.type === "pickRefused")).toBe(false);
      expect(posted.find((msg) => msg!.type === "picked")).toMatchObject({
        purpose: "edit",
        element: { tag: "h1" }
      });
    }, 30_000);

    it("refuses an Edit pick inside an open shadow root, keeps the mode, and still takes comments", async () => {
      const page = await openAgentPage(
        `<div id="host" style="margin:20px"></div>
         <script>
           const root = document.getElementById('host').attachShadow({ mode: 'open' });
           root.innerHTML = "<button style='width:200px;height:40px'>Shadowed</button>";
         </script>`
      );
      if (!page) return;
      await host(page, { type: "setMode", mode: "edit" });
      const box = (await page.locator("#host").boundingBox())!;
      await page.mouse.click(box.x + 20, box.y + 15);
      const messages = await sent(page);
      expect(messages.filter((msg) => msg.type === "pickRefused")).toEqual([
        { type: "pickRefused", purpose: "edit", reason: "shadow" }
      ]);
      expect(messages.some((msg) => msg.type === "picked")).toBe(false);

      // The mode is still on, and a comment keeps resolving inside the shadow root.
      await host(page, { type: "setMode", mode: "comment" });
      await page.mouse.click(box.x + 20, box.y + 15);
      expect((await sent(page)).find((msg) => msg.type === "picked")).toMatchObject({
        purpose: "comment",
        element: { tag: "button", shadow: true }
      });
    }, 30_000);

    it("places a comment pin on an element inside an open shadow root", async () => {
      const page = await openAgentPage(
        `<div id="host" style="margin:20px"></div>
         <script>
           const root = document.getElementById('host').attachShadow({ mode: 'open' });
           root.innerHTML = "<button id='inner' style='width:200px;height:40px'>Shadowed</button>";
         </script>`
      );
      if (!page) return;
      await host(page, { type: "setMarkers", markers: [{ n: 1, selector: "#inner" }] });
      const shown = await page.evaluate(
        "getComputedStyle(document.getElementById('mokun-pane-markers').shadowRoot.querySelector('.m')).display"
      );
      expect(shown).not.toBe("none");
    }, 30_000);

    it("hides the pin of an element on an app screen that is out of sight, and shows it once the screen is in", async () => {
      const page = await openAgentPage(
        `<style>
           #phone { position: relative; width: 300px; height: 500px; overflow: hidden; }
           #detail { position: absolute; inset: 0; transform: translateX(100%); transition: transform 80ms; }
           #detail.in { transform: none; }
         </style>
         <div id="phone"><section id="detail"><p id="price">Free</p></section></div>`
      );
      if (!page) return;
      await host(page, { type: "setMarkers", markers: [{ n: 1, selector: "#price" }] });
      const outline = () =>
        page.evaluate(`(() => {
          const el = document.getElementById('mokun-pane-markers').shadowRoot.querySelector('.o');
          return { display: getComputedStyle(el).display, left: el.style.left };
        })()`) as Promise<{ display: string; left: string }>;
      expect((await outline()).display).toBe("none");
      await page.evaluate("document.getElementById('detail').className = 'in'");
      const at = await page.evaluate(
        "document.getElementById('phone').getBoundingClientRect().left + 'px'"
      );
      await vi.waitFor(async () => expect(await outline()).toEqual({ display: "block", left: at }));
    }, 30_000);

    it("ignores clicks and keys a page script dispatches", async () => {
      const page = await openAgentPage();
      if (!page) return;
      await host(page, { type: "setMode", mode: "edit" });
      await page.evaluate(`(() => {
        const button = document.getElementById('cta');
        const r = button.getBoundingClientRect();
        const at = { bubbles: true, clientX: r.left + 5, clientY: r.top + 5, button: 0 };
        for (const kind of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
          button.dispatchEvent(new MouseEvent(kind, at));
        }
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: '=', metaKey: true, bubbles: true })
        );
      })()`);
      expect(await page.title()).toBe("clicked");
      expect((await sent(page)).map((msg) => msg.type)).toEqual(["ready"]);
    }, 30_000);

    it("holds the page while an element is selected, and gives it back when the selection ends", async () => {
      const page = await openAgentPage(
        `<a id="link" href="#away" style="margin:20px">Away</a>
         <script>
           document.addEventListener('keydown', () => { window.keysSeen = (window.keysSeen || 0) + 1; });
           window.addEventListener('keydown', () => { window.keysSeen = (window.keysSeen || 0) + 1; }, true);
         </script>`
      );
      if (!page) return;
      const cta = (await page.locator("#cta").boundingBox())!;
      const link = (await page.locator("#link").boundingBox())!;
      const seen = () => page.evaluate("window.keysSeen || 0");

      await host(page, { type: "setSelection", selector: "h1" });
      await page.mouse.click(cta.x + 5, cta.y + 5);
      await page.mouse.click(link.x + 5, link.y + 5);
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Space");
      expect(await page.title()).toBe("Landing");
      expect(await page.evaluate("location.hash")).toBe("");
      expect(await seen()).toBe(0);
      // A pick is not re-armed by clicking: the host owns the mode.
      expect((await sent(page)).some((msg) => msg.type === "picked")).toBe(false);

      await host(page, { type: "setSelection", selector: null });
      await page.mouse.click(cta.x + 5, cta.y + 5);
      expect(await page.title()).toBe("clicked");
      await page.keyboard.press("ArrowRight");
      expect(await seen()).toBeGreaterThan(0);
    }, 30_000);

    it("types into the selected text in place, reports each change and keeps it shown when typing ends", async () => {
      const page = await openAgentPage(
        `<p id="copy" style="margin:20px">Fast and calm</p>
         <section id="rich" style="margin:20px">Fast and <div>calm</div></section>`
      );
      if (!page) return;
      const copy = page.locator("#copy");
      const texts = async () =>
        (await sent(page)).flatMap((msg) => (msg.type === "textEdited" ? [msg.text] : []));

      await host(page, { type: "setSelection", selector: "#copy" });
      await host(page, { type: "setTextEditing", selector: "#copy" });
      // Named by the host, the element is only armed: nothing is editable until Enter or a double-click.
      expect(await copy.getAttribute("contenteditable")).toBeNull();
      await page.keyboard.press("Enter");
      expect(await copy.getAttribute("contenteditable")).toMatch(/^(plaintext-only|true)$/);

      // Mark all of it, type over it, then delete.
      await copy.click();
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.type("Slow");
      expect(await copy.textContent()).toBe("Slow");
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Backspace");
      expect(await copy.textContent()).toBe("Sl");
      expect((await texts()).at(-1)).toBe("Sl");
      expect(await texts()).toContain("Slow");
      // Enter would only collapse into the page's whitespace.
      await page.keyboard.press("Enter");
      expect(await copy.textContent()).toBe("Sl");

      // The host's draft (the card's field) shows in the page; the page's own echo changes nothing.
      await host(page, { type: "setTextEditing", selector: "#copy", text: "Typed in the card" });
      expect(await copy.textContent()).toBe("Typed in the card");
      const count = (await texts()).length;
      await host(page, { type: "setTextEditing", selector: "#copy", text: "Typed in the card" });
      expect((await texts()).length).toBe(count);

      // Text with markup cannot be placed in the source: it is not editable here.
      await host(page, { type: "setTextEditing", selector: "#rich" });
      expect(await page.locator("#rich").getAttribute("contenteditable")).toBeNull();
      expect(await copy.getAttribute("contenteditable")).toBeNull();
      // Typing ended on another element: the typed text stays shown until the written page reloads.
      expect(await copy.textContent()).toBe("Typed in the card");

      await host(page, { type: "setTextEditing", selector: "#copy" });
      await host(page, { type: "setTextEditing", selector: null });
      expect(await copy.getAttribute("contenteditable")).toBeNull();
      // Typing ended on another element: the typed text stays shown until the written page reloads.
      expect(await copy.textContent()).toBe("Typed in the card");
    }, 30_000);

    it("reports Esc from the page only when nothing in it used the key", async () => {
      const page = await openAgentPage(
        `<input id="field"><dialog id="dlg" open><button id="ok">OK</button></dialog>
         <div id="eater" tabindex="0">eat</div>
         <script>
           document.getElementById('eater').addEventListener('keydown', (e) => e.preventDefault());
         </script>`
      );
      if (!page) return;
      const escapes = async () => (await sent(page)).filter((msg) => msg.type === "escape").length;
      for (const selector of ["#field", "#ok", "#eater"]) {
        await page.focus(selector);
        await page.keyboard.press("Escape");
      }
      expect(await escapes()).toBe(0);
      await page.evaluate("document.activeElement.blur()");
      await page.keyboard.press("Escape");
      expect(await escapes()).toBe(1);
    }, 30_000);

    it("outlines also changed elements dashed, and drops them with the selection", async () => {
      const page = await openAgentPage('<p class="x">one</p><p class="x">two</p>');
      if (!page) return;
      const dashed = (): Promise<string[]> =>
        page.evaluate(() =>
          [...document.querySelectorAll("mokun-pick-overlay")].flatMap((host) =>
            [...(host.shadowRoot?.querySelectorAll("div") ?? [])].map(
              (box) => box.style.borderStyle
            )
          )
        );
      await host(page, { type: "setSelection", selector: "#cta" });
      await host(page, { type: "setAlsoChanged", selectors: ["p.x", "p.x + p", "#gone"] });
      expect(await dashed()).toEqual(["dashed", "dashed"]);
      await host(page, { type: "setSelection", selector: "h1" });
      expect(await dashed()).toEqual([]);
      await host(page, { type: "setAlsoChanged", selectors: ["p.x"] });
      expect(await dashed()).toEqual(["dashed"]);
      await host(page, { type: "setSelection", selector: null });
      expect(await dashed()).toEqual([]);
    });
  }
);
