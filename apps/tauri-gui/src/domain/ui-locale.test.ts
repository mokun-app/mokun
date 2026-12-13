import { describe, expect, it, vi } from "vitest";

vi.mock("../i18n/ui-text.js", () => ({ activeUiLocale: "zh-Hans" }));

import { localeParam } from "./ui-locale.js";

describe("localeParam", () => {
  it("reports the language the UI is drawn in, not the system's or a pick not yet applied", () => {
    vi.stubGlobal("navigator", { language: "de-DE" });
    try {
      expect(localeParam()).toEqual({ locale: "zh-Hans" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
