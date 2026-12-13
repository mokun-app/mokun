import { describe, expect, it } from "vitest";

import { appPaletteCss, appPaletteTokens } from "./app-palette-css.js";
import { APP_PALETTE } from "./app-palette.generated.js";

describe("appPaletteCss", () => {
  it("carries the light palette on :root and the dark one behind prefers-color-scheme", () => {
    const css = appPaletteCss();
    const [root, dark] = css.split("@media (prefers-color-scheme:dark)");
    expect(root).toContain(`--bg:${APP_PALETTE.light.windowBackground}`);
    expect(root).toContain(`--accent:${APP_PALETTE.light.accent}`);
    expect(root).toContain(`--accent-fill:${APP_PALETTE.light.accentFill}`);
    expect(dark).toContain(`--bg:${APP_PALETTE.dark.windowBackground}`);
    expect(dark).toContain(`--ink:${APP_PALETTE.dark.ink}`);
  });

  it("names every token once per mode", () => {
    const names = appPaletteTokens("light")
      .split(";")
      .map((pair) => pair.split(":")[0]);
    expect(new Set(names).size).toBe(names.length);
  });
});
