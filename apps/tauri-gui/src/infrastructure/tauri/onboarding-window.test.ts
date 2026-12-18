import { describe, expect, it } from "vitest";
import { enterOnboardingWindow } from "./onboarding-window.js";

describe("enterOnboardingWindow", () => {
  it("leaves the window alone outside the Tauri webview", async () => {
    const restore = await enterOnboardingWindow();
    await expect(restore()).resolves.toBeUndefined();
  });
});
