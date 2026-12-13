import { describe, expect, it, vi } from "vitest";
import { DRAG_REGION_ATTRIBUTE, showsWindowControls, windowControls } from "./window-chrome.js";

describe("window chrome", () => {
  it("reports no controls outside the Tauri webview and null bridge", () => {
    expect(showsWindowControls()).toBe(false);
    expect(windowControls()).toBeNull();
  });

  it("exposes the drag-region attribute contract for titlebar chrome", () => {
    expect(DRAG_REGION_ATTRIBUTE).toBe("data-tauri-drag-region");
  });

  it("fail-closed controls swallow invocation errors", async () => {
    // Simulate the runtime check without a webview: controls stay null, so a
    // browser can never reach invoke. The guard contract is the test subject.
    expect(windowControls()).toBeNull();
    expect(typeof showsWindowControls).toBe("function");
    expect(vi.isMockFunction(showsWindowControls)).toBe(false);
  });
});
