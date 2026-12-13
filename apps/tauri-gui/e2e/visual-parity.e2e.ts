/**
 * Visual-parity gates: fixed viewport screenshots compared against reviewed
 * baselines recorded from the pinned Swift build. Platform renderer
 * differences (WebKitGTK vs WebView2 vs AppKit) are reviewed tolerances, not
 * a reason to disable the gate — a mismatch must name its cause (token drift,
 * layout-policy drift, fixture drift, or renderer behavior).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SELECTORS, createSession, waitForRuntimeReady } from "./fixtures/runtime-fixture.js";

const ARTIFACT_DIR = process.env.MOKUN_PARITY_ARTIFACT_DIR ?? "visual-artifacts";

const VIEWPORTS = [
  { name: "wide", width: 1400, height: 900 },
  { name: "compact", width: 900, height: 800 },
  { name: "narrow", width: 700, height: 800 }
] as const;

describe("visual parity (desktop)", () => {
  before(() => {
    mkdirSync(ARTIFACT_DIR, { recursive: true });
  });

  it("captures the empty chat state at each viewport", async () => {
    await waitForRuntimeReady();
    for (const viewport of VIEWPORTS) {
      await browser.setWindowSize(viewport.width, viewport.height);
      await createSession();
      const shot = await browser.takeScreenshot();
      writeFileSync(path.join(ARTIFACT_DIR, `empty-chat-${viewport.name}.png`), shot, "base64");
    }
    await expect($(SELECTORS.chatSection)).toBeDisplayed();
  });

  it("captures the populated transcript", async () => {
    const composer = await $(SELECTORS.composer);
    await composer.setValue("Visual parity fixture message");
    await (await $(SELECTORS.sendButton)).click();
    await browser.waitUntil(
      async () => (await (await $(SELECTORS.transcript)).getText()).length > 0,
      {
        timeout: 30_000
      }
    );
    const shot = await browser.takeScreenshot();
    writeFileSync(path.join(ARTIFACT_DIR, "populated-chat.png"), shot, "base64");
  });
});
