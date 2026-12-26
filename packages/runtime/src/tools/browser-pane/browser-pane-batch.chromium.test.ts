/**
 * The `browser` tool's batch action against real Chromium: a coupon form on an
 * invented shop page is filled, submitted and photographed in one call; a
 * failing step stops the rest; a navigation anywhere but first is refused
 * before the page is touched; the approval lists the steps.
 */

import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { describeBrowserCallForApproval } from "../../agent/presentation/formatters/tool-labels-browser-approval.js";
import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { handleBrowserPaneTool } from "../definitions/handlers/browser-pane-tool-handlers.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const SHOP_PAGE = `<title>Cart</title>
<main>
  <label>Coupon <input id="coupon" placeholder="Coupon code"></label>
  <button id="apply" onclick="document.getElementById('note').textContent = 'Coupon ' + document.getElementById('coupon').value + ' applied'">Apply</button>
  <p id="note">No coupon</p>
  <div style="height: 3000px"></div>
  <button id="contact" onclick="document.getElementById('note').textContent = 'Contact opened'">Contact us</button>
</main>`;

let host: BrowserPaneHost | null = null;
let server: Server | null = null;

afterEach(async () => {
  await host?.dispose();
  host = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function openShop(): Promise<string> {
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(SHOP_PAGE);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  host = new BrowserPaneHost({ resolveHost: async () => ["93.184.216.34"] });
  expect((await host.navigate(base, "agent")).ok).toBe(true);
  return base;
}

async function runBatch(steps: unknown[], workspaceRoot: string) {
  const raw = (await handleBrowserPaneTool("browser", { action: "batch", steps }, host!, {
    workspaceRoot,
    sessionId: "s1"
  }))!;
  return JSON.parse(raw.split("\n")[0]!) as Record<string, unknown>;
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("browser batch (Chromium)", () => {
  it("types, clicks and takes a screenshot in one call", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openShop();
    const workspaceRoot = await makeTempDir("mokun-batch-chromium-");
    const result = await runBatch(
      [
        { action: "type", target: { text: "Coupon code" }, value: "SAVE5" },
        { action: "click", target: { role: "button", name: "Apply" } },
        { action: "screenshot" }
      ],
      workspaceRoot
    );
    expect(result).toMatchObject({
      success: true,
      action: "batch",
      steps: 3,
      ran: 3,
      title: "Cart"
    });
    const lines = result.results as string[];
    expect(lines[0]).toMatch(/^1 type ok/);
    expect(lines[1]).toMatch(/^2 click ok/);
    expect(lines[2]).toBe("3 screenshot ok");
    const shot = (result.output as { screenshot_path: string }).screenshot_path;
    expect(existsSync(path.join(workspaceRoot, shot))).toBe(true);
    expect((await host!.agent.readText()).text).toContain("Coupon SAVE5 applied");
  }, 60_000);

  it("stops at the first failing step and leaves the later ones unrun", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openShop();
    const workspaceRoot = await makeTempDir("mokun-batch-chromium-");
    const result = await runBatch(
      [
        { action: "click", target: { ref: "e9999" } },
        { action: "type", target: { text: "Coupon code" }, value: "NEVER" },
        { action: "click", target: { role: "button", name: "Apply" } }
      ],
      workspaceRoot
    );
    expect(result).toMatchObject({ success: false, ran: 0, failed_step: 1, not_run: 2 });
    expect((result.results as string[])[0]).toMatch(/^1 click FAILED: .*e9999/);
    expect((await host!.agent.readText()).text).toContain("No coupon");
  }, 60_000);

  it("stops before a navigation that is not the first step and runs the steps before it", async () => {
    if (!(await loadPlaywrightModule())) return;
    const base = await openShop();
    const workspaceRoot = await makeTempDir("mokun-batch-chromium-");
    const result = await runBatch(
      [
        { action: "type", target: { text: "Coupon code" }, value: "SAVE5" },
        { action: "navigate", url: `${base}elsewhere` }
      ],
      workspaceRoot
    );
    expect(result.success).toBe(false);
    expect(result.stopped_before_step).toBe(2);
    expect(String(result.stopped_reason)).toMatch(/navigate can only be the first step/);
    const input = await host!.agent.snapshot({ target: { selector: "#coupon" } });
    expect(input.snapshot).toContain("SAVE5");
  }, 60_000);

  it("opens a page as its first step and acts on it", async () => {
    if (!(await loadPlaywrightModule())) return;
    const base = await openShop();
    const workspaceRoot = await makeTempDir("mokun-batch-chromium-");
    const result = await runBatch(
      [
        { action: "navigate", url: base },
        { action: "click", target: { role: "button", name: "Apply" } },
        { action: "read_text" }
      ],
      workspaceRoot
    );
    expect(result).toMatchObject({ success: true, ran: 3 });
    expect((result.output as { text: string }).text).toContain("Coupon applied");
  }, 60_000);

  it("scrolls a target into view and then clicks it", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openShop();
    const workspaceRoot = await makeTempDir("mokun-batch-chromium-");
    const result = await runBatch(
      [
        { action: "scroll", target: { role: "button", name: "Contact us" } },
        { action: "click", target: { role: "button", name: "Contact us" } },
        { action: "read_text" }
      ],
      workspaceRoot
    );
    expect(result).toMatchObject({ success: true, ran: 3 });
    expect((result.results as string[])[0]).toMatch(/^1 scroll ok/);
    expect((result.output as { text: string }).text).toContain("Contact opened");
  }, 60_000);

  it("lists the steps in the approval", async () => {
    if (!(await loadPlaywrightModule())) return;
    const base = await openShop();
    const state = host!.state()!;
    const text = describeBrowserCallForApproval(
      {
        action: "batch",
        steps: [
          { action: "type", target: { text: "Coupon code" }, value: "SAVE5" },
          { action: "click", target: { role: "button", name: "Apply" } }
        ]
      },
      state
    );
    expect(text).toContain("Run 2 browser steps in order:");
    expect(text).toContain("1. Type “SAVE5” into the text “Coupon code”");
    expect(text).toContain("2. Click button “Apply”");
    expect(text).toContain(`on ${new URL(base).host}`);
  }, 60_000);
});
