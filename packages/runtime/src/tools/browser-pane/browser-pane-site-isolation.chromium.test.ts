/**
 * The pane with site isolation on, against real Chromium: a frame on another
 * site really runs out of process, and everything that crosses into it still
 * works through the real host (user input, composition, paste, the agent's
 * refs, reads, find in page, the frames clients are shown).
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { launchChromium } from "./browser-pane-chromium.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const FRAME = `<title>widget</title><body style="margin:0;font:16px sans-serif">
<input id="field" aria-label="Card holder" style="position:absolute;left:10px;top:10px;width:220px;height:30px">
<button id="pay" style="position:absolute;left:10px;top:60px">Pay invoice</button>
<p id="echo" style="position:absolute;left:10px;top:100px;margin:0">idle</p>
<script>
  const echo = document.getElementById("echo");
  const field = document.getElementById("field");
  field.addEventListener("input", () => { echo.textContent = "field=" + field.value; });
  document.getElementById("pay").addEventListener("click", () => { echo.textContent = "paid"; });
</script>`;

const parent = (frameUrl: string): string => `<title>shop</title><body style="margin:0">
<p style="margin:0;height:100px">Checkout</p>
<iframe src="${frameUrl}" style="border:0;width:500px;height:200px;display:block"></iframe>`;

const FRAME_TOP = 100;

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "pane with site isolation (Chromium)",
  () => {
    let available = false;
    let server: Server | null = null;
    let host: BrowserPaneHost | null = null;
    let parentUrl = "";
    let frameUrl = "";

    async function frameText(expected: string): Promise<void> {
      const deadline = Date.now() + 8_000;
      let text = "";
      while (Date.now() < deadline) {
        text = (await host!.agent.readText()).text;
        if (text.includes(expected)) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error(`"${expected}" never appeared in: ${text}`);
    }

    async function focusField(): Promise<void> {
      await host!.userInput({ kind: "click", x: 40, y: FRAME_TOP + 25, clickCount: 3 });
    }

    beforeAll(async () => {
      if (!(await loadPlaywrightModule())) return;
      available = true;
      server = createServer((req, res) => {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(req.url === "/frame" ? FRAME : parent(frameUrl));
      });
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
      const { port } = server.address() as AddressInfo;
      parentUrl = `http://127.0.0.1:${port}/`;
      frameUrl = `http://localhost:${port}/frame`;
      host = new BrowserPaneHost({ developerMode: () => true });
      await host.navigate(parentUrl, "user");
      await frameText("idle");
    }, 60_000);

    afterAll(async () => {
      await host?.dispose();
      await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    });

    it("launches with a cross-site frame in a process of its own", async () => {
      if (!available) return;
      const browser = await launchChromium();
      try {
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto(parentUrl);
        const frame = page.frames().find((candidate) => candidate.url() === frameUrl);
        expect(frame).toBeDefined();
        // Only a frame with a target of its own can have a DevTools session.
        await expect(context.newCDPSession(frame!)).resolves.toBeDefined();
      } finally {
        await browser.close();
      }
    }, 30_000);

    it("takes the user's click and keys inside the frame", async () => {
      if (!available) return;
      await focusField();
      await host!.userInput({ kind: "text", text: "Ada" });
      await frameText("field=Ada");
    }, 30_000);

    it("composes text inside the frame", async () => {
      if (!available) return;
      await focusField();
      await host!.userInput({ kind: "composition", text: "に" });
      await host!.userInput({ kind: "compositionEnd", text: "日本" });
      await frameText("field=日本");
    }, 30_000);

    it("pastes into the frame", async () => {
      if (!available) return;
      await focusField();
      await host!.userInput({ kind: "paste", text: "Grace" });
      await frameText("field=Grace");
    }, 30_000);

    it("lets the agent read and act on the frame", async () => {
      if (!available) return;
      const { snapshot } = await host!.agent.snapshot();
      const ref = /button "Pay invoice"[^\n]*\[ref=(\w+)\]/.exec(snapshot)?.[1];
      expect(ref).toBeDefined();
      const clicked = await host!.agent.click({ ref: ref! });
      expect(clicked.ok).toBe(true);
      await frameText("paid");
    }, 30_000);

    it("finds text in the frame and still shows it to clients", async () => {
      if (!available) return;
      expect(await host!.tools.findInPage("paid", "next")).toEqual({ count: 1, current: 1 });
      await host!.tools.findInPage("", "clear");
      const shot = await host!.agent.screenshot();
      expect(shot.width).toBeGreaterThan(0);
      const frame = await host!.nextFrame(0, { waitMs: 3_000 });
      expect(frame).toBeTruthy();
    }, 30_000);
  }
);
