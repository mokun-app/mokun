import { describe, expect, it } from "vitest";
import { normalizeAppearanceThemeId } from "./theme.js";

describe("normalizeAppearanceThemeId", () => {
  it("keeps system/light/dark", () => {
    expect(normalizeAppearanceThemeId("system")).toBe("system");
    expect(normalizeAppearanceThemeId("light")).toBe("light");
    expect(normalizeAppearanceThemeId("dark")).toBe("dark");
  });

  it("maps legacy TUI palettes", () => {
    expect(normalizeAppearanceThemeId("rosepinedawn")).toBe("light");
    expect(normalizeAppearanceThemeId("rosepine")).toBe("dark");
    expect(normalizeAppearanceThemeId("catppuccin")).toBe("dark");
    expect(normalizeAppearanceThemeId("unknown")).toBe("system");
  });
});
