/** The fake camera on the real Chromium: what a page that asks for the webcam gets. */

import { createRequire } from "node:module";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { workspaceBrowserVerifyFromArgs } from "../workspace-browser-verify.js";
import { cameraWindow, prepareFakeCamera } from "./fake-camera.js";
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

/** Starts the camera on a click and keeps the center color of the first frame. */
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mirror</title></head><body>
<h1>Mirror</h1><button id="start">Start camera</button><p id="state">off</p><video id="view" muted playsinline></video>
<script>
document.getElementById("start").addEventListener("click", async () => {
  const state = document.getElementById("state");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    const view = document.getElementById("view");
    view.srcObject = stream;
    await view.play();
    const canvas = document.createElement("canvas");
    canvas.width = view.videoWidth; canvas.height = view.videoHeight;
    const draw = canvas.getContext("2d");
    draw.drawImage(view, 0, 0);
    window.center = [...draw.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data];
    state.textContent = "on " + canvas.width + "x" + canvas.height;
  } catch (error) { state.textContent = error.name; }
});
</script></body></html>`;

interface Report {
  success: boolean;
  summary?: string;
  camera?: string;
  evaluate_results: Array<{ value?: unknown; success: boolean }>;
}

async function verify(root: string, camera?: string): Promise<Report> {
  const raw = await workspaceBrowserVerifyFromArgs(root, {
    html_path: "index.html",
    ...(camera ? { camera } : {}),
    click: [{ selector: "#start", wait_after_ms: 1500 }],
    post_click_evaluate: [
      "document.getElementById('state').textContent",
      "JSON.stringify(window.center ?? 'none')"
    ],
    auto_behavioral_recipe: false,
    screenshot: false
  });
  return JSON.parse(raw) as Report;
}

const answers = (report: Report) => report.evaluate_results.map((entry) => entry.value);

describe("the clip's motion", () => {
  it("holds still first, moves one way at a time, and stays inside the scene", () => {
    const rest = cameraWindow(0);
    expect(cameraWindow(1.9)).toEqual(rest);
    expect(cameraWindow(2.5)).toMatchObject({ top: rest.top, width: rest.width });
    expect(cameraWindow(2.5).left).toBeGreaterThan(rest.left);
    expect(cameraWindow(4.5)).toMatchObject({ left: rest.left, width: rest.width });
    expect(cameraWindow(7).width).toBeLessThan(rest.width);
    for (let second = 0; second < 8; second += 1 / 30) {
      const view = cameraWindow(second);
      expect(Math.min(view.left, view.top)).toBeGreaterThanOrEqual(0);
      expect(view.left + view.width).toBeLessThanOrEqual(1600);
      expect(view.top + view.height).toBeLessThanOrEqual(1200);
    }
  });
});

describe.skipIf(!chromiumAvailable())("the camera of a verify page", () => {
  const root = makeTempDirSync("mokun-fake-camera-");
  writeFileSync(path.join(root, "index.html"), PAGE);

  afterEach(() => resetBrowserVerifyLoopTrackers());
  afterAll(() => disposeAllWarmBrowsers());

  it("shows a picture of the workspace through the page's own getUserMedia", async () => {
    const red = await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r: 220, g: 30, b: 30 } }
    })
      .png()
      .toBuffer();
    writeFileSync(path.join(root, "face.png"), red);
    const report = await verify(root, "face.png");
    expect(report.camera).toMatch(/^face\.png: .*0-2 s still/);
    const [state, center] = answers(report);
    expect(state).toBe("on 640x480");
    const [r, g, b] = JSON.parse(String(center)) as number[];
    expect(r).toBeGreaterThan(180);
    expect(Math.max(g!, b!)).toBeLessThan(80);
  }, 60_000);

  it("has a test pattern, a refusal, and no camera by default", async () => {
    expect(String(answers(await verify(root, "test_pattern"))[0])).toMatch(/^on \d+x\d+$/);
    expect(answers(await verify(root, "denied"))[0]).toBe("NotAllowedError");
    expect(answers(await verify(root))[0]).toMatch(/^Not(?:Found|Allowed)Error$/);
  }, 60_000);

  it("leaves no clip behind", async () => {
    const made = await prepareFakeCamera(root, "face.png");
    if (!made.ok) throw new Error(made.error);
    const clip = made.camera.launchArgs.at(-1)!.split("=")[1]!;
    expect(existsSync(clip)).toBe(true);
    await made.camera.dispose?.();
    expect(existsSync(path.dirname(clip))).toBe(false);
  });

  it("says what it takes when the value is neither", async () => {
    for (const camera of ["missing.png", "../outside.png", "index.html"]) {
      const report = await verify(root, camera);
      expect(report.success).toBe(false);
      expect(report.summary).toContain(camera);
    }
  });
});
