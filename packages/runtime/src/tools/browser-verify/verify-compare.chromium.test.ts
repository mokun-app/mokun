/** `compare_to` on the real Chromium: two invented pages, one served like a running product. */

import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { workspaceBrowserVerifyFromArgs } from "../workspace/workspace-browser-verify.js";
import { startStaticServer, type StaticServer } from "../workspace/workspace-static-server.js";
import type { CompareReport } from "./verify-compare.js";
import { resetBrowserVerifyLoopTrackers } from "./verify-loop-trackers.js";
import { disposeAllWarmBrowsers } from "./warm-session.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

const screen = (css: string) => `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; background: #ffffff; color: #1f2933; }
${css}
</style></head><body>
<main><h1>Quarterly orders</h1><p>Fourteen orders shipped this week.</p>
<div class="row"><button>Export orders</button><button>Archive</button></div></main>
</body></html>`;

const MOCKUP = screen(`
main { padding: 16px; }
h1 { font: 700 28px Georgia, serif; }
p { font: 400 16px Georgia, serif; }
.row { display: flex; gap: 16px; }
button { background: #0e7490; color: #ffffff; border: 0; border-radius: 4px; font: 600 14px Georgia, serif; padding: 8px 16px; }
`);

const PRODUCT = screen(`
main { padding: 24px; }
h1 { font: 700 28px Verdana, sans-serif; }
p { font: 400 16px Verdana, sans-serif; }
.row { display: flex; gap: 24px; }
button { background: #7c3aed; color: #ffffff; border: 0; border-radius: 12px; font: 600 14px Verdana, sans-serif; padding: 8px 24px; }
`);

interface VerifyReport {
  success?: boolean;
  compare?: CompareReport;
  next_step?: string;
}

describe.skipIf(!chromiumAvailable())("workspace_browser_verify compare_to (Chromium)", () => {
  const servers: StaticServer[] = [];

  afterEach(() => resetBrowserVerifyLoopTrackers());
  afterAll(async () => {
    await Promise.all(servers.map((server) => server.close()));
    await disposeAllWarmBrowsers();
  });

  async function setup(mockup: string, product: string) {
    const workspace = makeTempDirSync("mokun-compare-ws-");
    mkdirSync(path.join(workspace, ".mokun", "mockups", "orders"), { recursive: true });
    writeFileSync(path.join(workspace, ".mokun", "mockups", "orders", "index.html"), mockup);
    const productDir = makeTempDirSync("mokun-compare-app-");
    writeFileSync(path.join(productDir, "orders.html"), product);
    const server = await startStaticServer(productDir);
    servers.push(server);
    return { workspace, productUrl: `http://127.0.0.1:${server.port}/orders.html` };
  }

  const run = async (workspace: string, args: Record<string, unknown>) =>
    JSON.parse(
      await workspaceBrowserVerifyFromArgs(workspace, {
        html_path: ".mokun/mockups/orders/index.html",
        device: "desktop",
        ...args
      })
    ) as VerifyReport;

  it("reports where the mockup and the product differ, grouped by kind, with both pictures", async () => {
    const { workspace, productUrl } = await setup(MOCKUP, PRODUCT);
    const report = await run(workspace, { compare_to: productUrl });

    expect(report.success).toBe(true);
    const compare = report.compare!;
    expect(compare.error).toBeUndefined();
    expect(compare.identical).toBe(false);
    const { differences } = compare;
    expect(differences?.color).toContainEqual({
      at: "button background-color",
      target: "#0e7490",
      compare_to: "#7c3aed"
    });
    expect(differences?.font_family).toContainEqual({
      at: "h1 font-family",
      target: "Georgia",
      compare_to: "Verdana"
    });
    expect(differences?.radius).toContainEqual({
      at: "button border-radius",
      target: "4px",
      compare_to: "12px"
    });
    expect(differences?.spacing).toContainEqual({
      at: "button padding-inline",
      target: "16px",
      compare_to: "24px"
    });
    const spacing = differences?.spacing?.find((entry) => entry.at === "page spacing values");
    expect(spacing).toMatchObject({ target: "16px", compare_to: "24px" });
    expect(compare.screenshot_paths).toHaveLength(2);
    for (const rel of compare.screenshot_paths!) {
      expect(existsSync(path.join(workspace, rel))).toBe(true);
    }
    // The raw measurements never reach the model.
    expect(JSON.stringify(report)).not.toContain("customProperties");
  }, 60_000);

  it("reports no differences for two pages that look the same", async () => {
    const { workspace, productUrl } = await setup(MOCKUP, MOCKUP);
    const report = await run(workspace, { compare_to: productUrl });
    expect(report.compare).toMatchObject({ identical: true, differences: {} });
  }, 60_000);

  it("says so when the other page cannot be loaded and still verifies the first", async () => {
    const { workspace } = await setup(MOCKUP, PRODUCT);
    const report = await run(workspace, { compare_to: "http://127.0.0.1:9/never.html" });
    expect(report.success).toBe(true);
    expect(report.compare?.error).toBeTruthy();
    expect(report.compare?.differences).toBeUndefined();
  }, 60_000);
});
