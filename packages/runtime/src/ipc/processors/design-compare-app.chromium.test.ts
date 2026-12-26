/** `compareMockupWithApp` on the real Chromium: an invented mockup against an invented running route. */

import { createRequire } from "node:module";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  startStaticServer,
  type StaticServer
} from "../../tools/workspace/workspace-static-server.js";
import { disposeAllWarmBrowsers } from "../../tools/browser-verify/warm-session.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { compareMockupWithApp } from "./design-compare-app.js";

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
<main><h1>Plans</h1><p>Pick a plan.</p><button>Start</button></main>
</body></html>`;

const MOCKUP = screen(
  "h1 { font: 700 28px Georgia, serif; } button { background: #0e7490; color: #fff; border: 0; border-radius: 4px; padding: 8px 16px; }"
);
const APP = screen(
  "h1 { font: 700 28px Verdana, sans-serif; } button { background: #7c3aed; color: #fff; border: 0; border-radius: 12px; padding: 8px 16px; }"
);

const SESSION = "11111111-2222-4333-8444-555555555555";
const PNG_MAGIC = "iVBORw0KGgo";

describe.skipIf(!chromiumAvailable())("compareMockupWithApp (Chromium)", () => {
  const servers: StaticServer[] = [];
  afterAll(async () => {
    await Promise.all(servers.map((server) => server.close()));
    await disposeAllWarmBrowsers();
  });

  it("returns both pictures and the differences in plain-word ids for a loopback route", async () => {
    const worktree = realpathSync(makeTempDirSync("mokun-compare-ipc-ws-"));
    const mockup = path.join(worktree, ".mokun", "mockups", "plans", "index.html");
    mkdirSync(path.dirname(mockup), { recursive: true });
    writeFileSync(mockup, MOCKUP);
    const appDir = makeTempDirSync("mokun-compare-ipc-app-");
    writeFileSync(path.join(appDir, "plans.html"), APP);
    const server = await startStaticServer(appDir);
    servers.push(server);
    const deps = {
      store: { getState: () => ({ sessionId: SESSION }) },
      agentController: { workspaceRoot: worktree },
      workspaceRoot: worktree,
      getPreviewRoots: () => [worktree]
    } as unknown as IpcServerDeps;

    const url = `http://127.0.0.1:${server.port}/plans.html`;
    const outcome = (await compareMockupWithApp(deps, {
      ref: ".mokun/mockups/plans/index.html",
      url,
      device: "desktop"
    })) as { result: Record<string, any> };
    const result = outcome.result;

    expect(result.success).toBe(true);
    expect(result.identical).toBe(false);
    expect(result.appUrl).toBe(url);
    expect(result.mockupPngBase64.startsWith(PNG_MAGIC)).toBe(true);
    expect(result.appPngBase64.startsWith(PNG_MAGIC)).toBe(true);
    expect(result.differences).toContainEqual({
      kind: "color",
      subject: "button",
      property: "backgroundColor",
      mockup: "#0e7490",
      app: "#7c3aed"
    });
    expect(result.differences).toContainEqual({
      kind: "radius",
      subject: "button",
      property: "cornerRadius",
      mockup: "4px",
      app: "12px"
    });
  }, 60_000);
});
