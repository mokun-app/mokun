import { describe, expect, it } from "vitest";
import {
  SHELL_MODAL_METRICS,
  shellModalSize
} from "../../application/derived/shell-modal-metrics.js";
import { SETTINGS_NAV, settingsCategoryGroups } from "../settings/settings-categories.js";
import { modalSidebarDensity, modalSidebarHeight } from "./modal-sidebar-density.js";

const sizes = settingsCategoryGroups(SETTINGS_NAV).map((group) => group.length);

describe("modalSidebarDensity", () => {
  it("fits every Settings page into the default window without scrolling", () => {
    const { height } = shellModalSize(1200, 800);
    expect(modalSidebarDensity(height, sizes)).toBe("compact");
    expect(modalSidebarHeight("compact", sizes)).toBeLessThanOrEqual(height);
  });

  it("is roomy where the whole list fits, and before the height is known", () => {
    expect(modalSidebarDensity(SHELL_MODAL_METRICS.maxHeight, sizes)).toBe("roomy");
    expect(modalSidebarDensity(null, sizes)).toBe("roomy");
  });

  it("counts the open project's panes", () => {
    expect(modalSidebarDensity(SHELL_MODAL_METRICS.maxHeight, [...sizes, 4])).toBe("compact");
  });
});
