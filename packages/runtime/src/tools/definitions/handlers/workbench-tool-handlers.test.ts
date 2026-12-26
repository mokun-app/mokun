import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { BrowserPaneDrive } from "../../browser-pane/browser-pane-drive.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { parseToolVisionMarker } from "../../tool-result-vision.js";
import { handleWorkbenchTool, type WorkbenchToolDeps } from "./workbench-tool-handlers.js";

const pane = {
  agent: {
    screenshot: vi.fn(async () => ({
      mime: "image/png",
      base64: Buffer.from("png").toString("base64"),
      width: 2,
      height: 1
    }))
  },
  state: vi.fn(() => ({ url: "http://localhost:3000/", title: "App" })),
  blockingPrompt: vi.fn(() => null),
  drive: new BrowserPaneDrive(() => undefined),
  recorder: { isActive: () => false, add: vi.fn() },
  isOpen: () => true,
  engine: {}
} as unknown as BrowserPaneHost;

function attachDouble() {
  return vi.fn(async (sessionId: string, sourcePath: string) => ({
    id: "img-1",
    sessionId,
    originalPath: sourcePath,
    tempPath: sourcePath,
    mimeType: "image/png" as const,
    extension: ".png" as const,
    sizeBytes: 3,
    width: 2,
    height: 1,
    createdAt: 0
  }));
}

async function screenshotWith(deps: WorkbenchToolDeps, root: string) {
  const raw = await handleWorkbenchTool(
    "browser",
    root,
    { action: "screenshot" },
    {
      browserPane: pane,
      sessionId: "s1",
      ...deps
    }
  );
  return { raw: raw ?? "", marker: parseToolVisionMarker(raw ?? "") };
}

describe("browser screenshot vision follows the live turn", () => {
  it("attaches when the turn's serving-aware answer is yes, whatever model id it runs", async () => {
    const root = await makeTempDir("mokun-workbench-shot-");
    const attach = attachDouble();
    const { marker } = await screenshotWith(
      {
        attachImageFromPath: attach,
        getWarmTurnSurface: () => ({ imagesAccepted: true })
      },
      root
    );
    expect(attach).toHaveBeenCalledTimes(1);
    expect(marker.refs).toHaveLength(1);
  });

  it("keeps a workspace path when the turn cannot see images", async () => {
    const root = await makeTempDir("mokun-workbench-shot-");
    const attach = attachDouble();
    const { raw, marker } = await screenshotWith(
      {
        attachImageFromPath: attach,
        getWarmTurnSurface: () => ({ imagesAccepted: false })
      },
      root
    );
    expect(attach).not.toHaveBeenCalled();
    expect(marker.refs).toEqual([]);
    const { screenshot_path } = JSON.parse(raw) as { screenshot_path: string };
    expect(screenshot_path.startsWith(`.mokun${path.sep}`)).toBe(true);
    expect(existsSync(path.join(root, screenshot_path))).toBe(true);
  });
});
