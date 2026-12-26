/**
 * The user's clipboard against real Chromium: a paste reaches inputs,
 * contenteditable and iframes as a `paste` event the page can observe or
 * cancel, a copy answers with the selection (or what the page's own handler
 * put on the clipboard), and a cut also removes an editable selection.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BROWSER_PANE_PASTE_MAX_CHARS } from "./browser-pane-clipboard.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

// The ad blocker downloads its filter lists into the user's config dir.
vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const PAGE = `<title>clipboard</title>
<style>
  body { margin: 0 } * { box-sizing: border-box; font: 14px sans-serif }
  .at { position: absolute; left: 10px; width: 300px }
</style>
<input id="in" class="at" style="top:10px;height:30px">
<textarea id="ta" class="at" style="top:60px;height:100px"></textarea>
<div id="ce" class="at" contenteditable style="top:180px;height:60px;border:1px solid #888"></div>
<input id="guard" class="at" style="top:260px;height:30px">
<input id="pw" type="password" class="at" style="top:310px;height:30px">
<input id="custom" class="at" style="top:360px;height:30px">
<input id="locked" class="at" readonly value="read only text" style="top:410px;height:30px">
<p id="para" class="at" style="top:460px">Plain paragraph text</p>
<iframe src="/frame" style="position:absolute;left:400px;top:10px;width:300px;height:120px"></iframe>
<script>
  window.log = [];
  document.addEventListener("paste", (e) => {
    window.log.push({ id: e.target.id, text: e.clipboardData.getData("text/plain"), trusted: e.isTrusted });
  });
  document.getElementById("guard").addEventListener("paste", (e) => {
    e.preventDefault();
    document.getElementById("guard").value = "handled:" + e.clipboardData.getData("text/plain");
  });
  document.getElementById("custom").addEventListener("copy", (e) => {
    const field = e.target;
    e.clipboardData.setData("text/plain", "custom:" + field.value.slice(field.selectionStart, field.selectionEnd));
    e.preventDefault();
  });
</script>`;

const FRAME = `<style>body{margin:0} input{width:100%;height:40px}</style><input id="fin">`;

const SPOT = {
  in: { x: 100, y: 25 },
  ta: { x: 100, y: 110 },
  ce: { x: 100, y: 210 },
  guard: { x: 100, y: 275 },
  pw: { x: 100, y: 325 },
  custom: { x: 100, y: 375 },
  locked: { x: 100, y: 425 },
  frameInput: { x: 500, y: 30 }
};

let host: BrowserPaneHost | null = null;
let server: Server | null = null;

async function listen(): Promise<string> {
  server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(req.url?.startsWith("/frame") ? FRAME : PAGE);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function page<T>(expression: string): Promise<T> {
  const result = await host!.agent.evaluate(expression);
  if (!result.ok) throw new Error(result.error);
  return result.value as T;
}

async function focus(spot: { x: number; y: number }): Promise<void> {
  await host!.userInput({ kind: "click", ...spot });
}

async function pasteAt(spot: { x: number; y: number }, text: string): Promise<void> {
  await focus(spot);
  await host!.userInput({ kind: "paste", text });
}

const value = (id: string): Promise<string> =>
  page(`document.getElementById(${JSON.stringify(id)}).value`);

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("pane clipboard (Chromium)", () => {
  let available = false;

  beforeAll(async () => {
    if (!(await loadPlaywrightModule())) return;
    available = true;
    const base = await listen();
    host = new BrowserPaneHost({ developerMode: () => true });
    await host.navigate(`${base}/`, "agent");
  }, 60_000);

  beforeEach(async () => {
    if (!available) return;
    await page(`(() => {
        for (const id of ["in", "ta", "guard", "pw", "custom"]) document.getElementById(id).value = "";
        document.getElementById("ce").textContent = "";
        window.log = [];
        getSelection().removeAllRanges();
      })()`);
  });

  afterAll(async () => {
    await host?.dispose();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  });

  it("pastes into an input and lets the page's paste listener see the text", async () => {
    if (!available) return;
    await pasteAt(SPOT.in, "Ada Lovelace");
    expect(await value("in")).toBe("Ada Lovelace");
    expect(await page("window.log")).toEqual([{ id: "in", text: "Ada Lovelace", trusted: false }]);
  }, 30_000);

  it("pastes multi-line text into a textarea and contenteditable with line breaks normalized", async () => {
    if (!available) return;
    await pasteAt(SPOT.ta, "first\r\nsecond\rthird");
    expect(await value("ta")).toBe("first\nsecond\nthird");
    await pasteAt(SPOT.ce, "alpha\nbeta");
    expect(await page("document.getElementById('ce').innerText")).toBe("alpha\nbeta");
  }, 30_000);

  it("inserts at the caret, replacing a selection", async () => {
    if (!available) return;
    await pasteAt(SPOT.in, "hello world");
    await page("document.getElementById('in').setSelectionRange(0, 5)");
    await host!.userInput({ kind: "paste", text: "howdy" });
    expect(await value("in")).toBe("howdy world");
  }, 30_000);

  it("leaves the insertion to a page that cancels the paste", async () => {
    if (!available) return;
    await pasteAt(SPOT.guard, "secret-ish");
    expect(await value("guard")).toBe("handled:secret-ish");
  }, 30_000);

  it("pastes into the input of a focused iframe", async () => {
    if (!available) return;
    await pasteAt(SPOT.frameInput, "inside frame");
    const inner = await host!.agent.evaluate(
      "document.querySelector('iframe').contentDocument.getElementById('fin').value"
    );
    expect(inner.value).toBe("inside frame");
  }, 30_000);

  it("caps a paste longer than the measured limit", async () => {
    if (!available) return;
    await pasteAt(SPOT.in, "x".repeat(BROWSER_PANE_PASTE_MAX_CHARS + 500));
    expect(await page<number>("document.getElementById('in').value.length")).toBe(
      BROWSER_PANE_PASTE_MAX_CHARS
    );
  }, 30_000);

  it("copies the selected part of an input and nothing when the caret is collapsed", async () => {
    if (!available) return;
    await pasteAt(SPOT.in, "hello world");
    await page("document.getElementById('in').setSelectionRange(6, 11)");
    expect(await host!.userInput({ kind: "copy" })).toEqual({ text: "world" });
    expect(await value("in")).toBe("hello world");
    await page("document.getElementById('in').setSelectionRange(3, 3)");
    expect(await host!.userInput({ kind: "copy" })).toEqual({ text: "" });
  }, 30_000);

  it("copies a document selection outside any field", async () => {
    if (!available) return;
    await page(`(() => {
        document.activeElement.blur();
        getSelection().selectAllChildren(document.getElementById("para"));
      })()`);
    expect(await host!.userInput({ kind: "copy" })).toEqual({ text: "Plain paragraph text" });
  }, 30_000);

  it("gives the text a page's own copy handler put on the clipboard", async () => {
    if (!available) return;
    await pasteAt(SPOT.custom, "abcdef");
    await page("document.getElementById('custom').setSelectionRange(1, 4)");
    expect(await host!.userInput({ kind: "copy" })).toEqual({ text: "custom:bcd" });
  }, 30_000);

  it("never copies out of a password field", async () => {
    if (!available) return;
    await pasteAt(SPOT.pw, "hunter2");
    await page("document.getElementById('pw').select()");
    expect(await host!.userInput({ kind: "copy" })).toEqual({ text: "" });
    expect(await host!.userInput({ kind: "cut" })).toEqual({ text: "" });
    expect(await value("pw")).toBe("hunter2");
  }, 30_000);

  it("cuts an editable selection out of the page", async () => {
    if (!available) return;
    await pasteAt(SPOT.in, "hello world");
    await page("document.getElementById('in').setSelectionRange(0, 6)");
    expect(await host!.userInput({ kind: "cut" })).toEqual({ text: "hello " });
    expect(await value("in")).toBe("world");

    await pasteAt(SPOT.ce, "one two");
    await page(`(() => {
        const text = document.getElementById("ce").firstChild;
        getSelection().setBaseAndExtent(text, 0, text, 4);
      })()`);
    expect(await host!.userInput({ kind: "cut" })).toEqual({ text: "one " });
    expect(await page("document.getElementById('ce').innerText")).toBe("two");
  }, 30_000);

  it("leaves a read-only field and plain text alone on cut", async () => {
    if (!available) return;
    await focus(SPOT.locked);
    await page("document.getElementById('locked').select()");
    expect(await host!.userInput({ kind: "copy" })).toEqual({ text: "read only text" });
    expect(await host!.userInput({ kind: "cut" })).toEqual({ text: "" });
    expect(await value("locked")).toBe("read only text");
    await page(`(() => {
        document.activeElement.blur();
        getSelection().selectAllChildren(document.getElementById("para"));
      })()`);
    expect(await host!.userInput({ kind: "cut" })).toEqual({ text: "" });
    expect(await page("document.getElementById('para').textContent")).toBe("Plain paragraph text");
  }, 30_000);

  it("answers a click with whether the focus now takes typed text", async () => {
    if (!available) return;
    const clickAt = (spot: { x: number; y: number }) => host!.userInput({ kind: "click", ...spot });
    for (const spot of [SPOT.in, SPOT.ta, SPOT.ce, SPOT.pw, SPOT.frameInput]) {
      expect(await clickAt(spot)).toEqual({ editable: true });
    }
    expect(await clickAt(SPOT.locked)).toEqual({ editable: false });
    expect(await clickAt({ x: 100, y: 470 })).toEqual({ editable: false });
  }, 30_000);
});
