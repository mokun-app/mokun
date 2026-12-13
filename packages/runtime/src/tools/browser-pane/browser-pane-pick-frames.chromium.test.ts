/**
 * The element picker over iframes, against real Chromium through the real
 * host: the element inside a same-origin, cross-site (out-of-process) and
 * nested frame is outlined in the document that holds it and picked with the
 * frame named; the outline never outlives the move, Escape or the pick.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Frame, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";
import { formatPickedElementReference } from "./browser-pane-pick-reference.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const BODY = '<body style="margin:0;font:14px sans-serif">';
const box = (id: string, label: string, left: number, top: number, w: number, h: number): string =>
  `<button id="${id}" style="position:absolute;left:${left}px;top:${top}px;width:${w}px;height:${h}px">${label}</button>`;

const SAME = `${BODY}${box("same-btn", "Same origin", 10, 20, 120, 30)}`;
const CROSS = `${BODY}${box("pay", "Pay invoice", 12, 24, 140, 30)}`;
const LEAF = `${BODY}${box("leaf", "Leaf action", 5, 6, 110, 24)}`;

/** The visible hover outline of the document it runs in, as page script. */
const OUTLINE_BOX = `(() => {
  const slot = window.__mokunPickOverlay;
  if (!slot || !slot.host.isConnected || slot.box.style.display !== "block") return null;
  return { left: parseFloat(slot.box.style.left), top: parseFloat(slot.box.style.top) };
})()`;

const frameTag = (id: string, src: string, css: string): string =>
  `<iframe id="${id}" src="${src}" style="position:absolute;border:0;${css}"></iframe>`;

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "element picker over iframes (Chromium)",
  () => {
    let available = false;
    let server: Server | null = null;
    let host: BrowserPaneHost | null = null;
    let page: Page;

    const pageOf = (): Page => {
      const live = (host as unknown as { life: { live(): { page: Page } | null } }).life.live();
      if (!live) throw new Error("no live pane page");
      return live.page;
    };

    /** Outline boxes by frame URL: viewport px of each frame that holds one. */
    async function outlines(): Promise<Record<string, { left: number; top: number }>> {
      const out: Record<string, { left: number; top: number }> = {};
      for (const frame of page.frames()) {
        const rect = await frame
          .evaluate<{ left: number; top: number } | null>(OUTLINE_BOX)
          .catch(() => null);
        if (rect) out[frame.url()] = rect;
      }
      return out;
    }

    async function hover(x: number, y: number): Promise<void> {
      await host!.userInput({ kind: "move", x, y });
    }

    beforeAll(async () => {
      if (!(await loadPlaywrightModule())) return;
      available = true;
      let sibling = "";
      let other = "";
      server = createServer((req, res) => {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        switch (req.url) {
          case "/same":
            return res.end(SAME);
          case "/cross":
            return res.end(CROSS);
          case "/leaf":
            return res.end(LEAF);
          case "/deep":
            return res.end(
              `${BODY}${frameTag("inner", `${sibling}/leaf`, "left:15px;top:25px;width:300px;height:150px")}`
            );
          default:
            return res.end(
              `${BODY}<h1 id="title" style="position:absolute;left:20px;top:10px;margin:0">Checkout</h1>` +
                frameTag("same", "/same", "left:20px;top:80px;width:300px;height:100px") +
                frameTag(
                  "cross",
                  `${other}/cross`,
                  "left:360px;top:80px;width:300px;height:100px"
                ) +
                frameTag("deep", `${other}/deep`, "left:20px;top:220px;width:400px;height:250px") +
                frameTag("cold", `${other}/cross`, "left:460px;top:220px;width:300px;height:100px")
            );
        }
      });
      await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
      const { port } = server.address() as AddressInfo;
      sibling = `http://127.0.0.1:${port}`;
      other = `http://localhost:${port}`;
      host = new BrowserPaneHost({ developerMode: () => true });
      await host.navigate(`${sibling}/`, "user");
      page = pageOf();
      await vi.waitFor(() => expect(page.frames().length).toBe(6), { timeout: 15_000 });
      await Promise.all(page.frames().map((frame: Frame) => frame.waitForLoadState("load")));
    }, 60_000);

    afterAll(async () => {
      await host?.dispose();
      await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    });

    it("falls back to the iframe when its frame cannot be reached", async () => {
      if (!available) return;
      const context = page.context();
      const open = context.newCDPSession.bind(context);
      const refuse = vi.spyOn(context, "newCDPSession").mockImplementation(async (target) => {
        if ("mainFrame" in target) return open(target);
        throw new Error("frame refuses");
      });
      try {
        await host!.setPicking(true);
        await hover(500, 260);
        expect(Object.keys(await outlines())).toEqual([page.mainFrame().url()]);
        const picked = await host!.pickElementAt(500, 260);
        expect(picked.ok).toBe(true);
        if (picked.ok) expect(picked.element).toMatchObject({ tag: "iframe" });
      } finally {
        refuse.mockRestore();
        await host!.setPicking(false);
      }
      expect(await outlines()).toEqual({});
    }, 30_000);

    it("keeps a main-document pick as it was", async () => {
      if (!available) return;
      await host!.setPicking(true);
      await hover(40, 20);
      expect(Object.keys(await outlines())).toEqual([page.mainFrame().url()]);
      const picked = await host!.pickElementAt(40, 20);
      expect(picked.ok).toBe(true);
      if (!picked.ok) return;
      expect(picked.element).toMatchObject({ tag: "h1", rect: { x: 20, y: 10 } });
      expect(picked.element.frame).toBeUndefined();
      expect(picked.element.frameUrl).toBeUndefined();
      expect(await outlines()).toEqual({});
    }, 30_000);

    it("picks inside a same-origin frame in top-page coordinates", async () => {
      if (!available) return;
      await host!.setPicking(true);
      const picked = await host!.pickElementAt(60, 110);
      expect(picked.ok).toBe(true);
      if (!picked.ok) return;
      expect(picked.element).toMatchObject({
        tag: "button",
        role: "button",
        name: "Same origin",
        rect: { x: 30, y: 100, width: 120, height: 30 }
      });
      expect(picked.element.frameUrl).toMatch(/\/same$/);
      expect(picked.element.frame?.selector).toBe("#same");
    }, 30_000);

    it("outlines and picks the element inside a cross-site frame, naming the frame", async () => {
      if (!available) return;
      await host!.setPicking(true);
      await hover(400, 130);
      const lit = await outlines();
      expect(lit).toEqual({
        [page
          .frames()
          .find((f) => f.url().endsWith("/cross"))!
          .url()]: { left: 12, top: 24 }
      });
      const picked = await host!.pickElementAt(400, 130);
      expect(picked.ok).toBe(true);
      if (!picked.ok) return;
      const { element } = picked;
      expect(element).toMatchObject({
        tag: "button",
        role: "button",
        name: "Pay invoice",
        rect: { x: 372, y: 104, width: 140, height: 30 }
      });
      expect(element.viewport.width).toBeGreaterThan(600);
      expect(element.frame?.origin).toMatch(/^http:\/\/localhost:\d+$/);
      expect(element.frame?.selector).toBe("#cross");
      const markdown = formatPickedElementReference(element, {
        url: picked.url,
        title: ""
      }).markdown;
      expect(markdown).toContain("iframe selector `#cross`");
      expect(markdown).toContain("Pay invoice");
      expect(await outlines()).toEqual({});
    }, 30_000);

    it("follows nested frames across processes", async () => {
      if (!available) return;
      await host!.setPicking(true);
      await hover(60, 260);
      expect(Object.keys(await outlines())).toEqual([expect.stringMatching(/\/leaf$/)]);
      const picked = await host!.pickElementAt(60, 260);
      expect(picked.ok).toBe(true);
      if (!picked.ok) return;
      expect(picked.element).toMatchObject({
        tag: "button",
        name: "Leaf action",
        rect: { x: 40, y: 251, width: 110, height: 24 }
      });
      expect(picked.element.frame?.selector).toBe("#deep >> #inner");
      expect(picked.element.frame?.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    }, 30_000);

    it("removes the outline when the pointer leaves the frame, and on Escape", async () => {
      if (!available) return;
      await host!.setPicking(true);
      await hover(400, 130);
      expect(Object.keys(await outlines())).toHaveLength(1);
      await hover(40, 20);
      expect(Object.keys(await outlines())).toEqual([page.mainFrame().url()]);
      await hover(400, 130);
      await hover(60, 110);
      expect(Object.keys(await outlines())).toEqual([page.mainFrame().url()]);
      await hover(400, 130);
      await host!.userInput({ kind: "key", key: "Escape" });
      expect(await outlines()).toEqual({});
    }, 30_000);
  }
);
