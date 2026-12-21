import { describe, expect, it } from "vitest";
import {
  shellModalImageSize,
  shellModalShowsSidebar,
  shellModalSize
} from "./shell-modal-metrics.js";

describe("shell modal metrics", () => {
  it("caps the dialog at its content width and 880 high, keeping the 48/40 margins below that", () => {
    expect(shellModalSize(1600, 1200, 1100)).toEqual({ width: 1100, height: 880 });
    expect(shellModalSize(1000, 700, 1100)).toEqual({ width: 904, height: 620 });
    expect(shellModalSize(60, 50, 1100)).toEqual({ width: 0, height: 0 });
  });

  it("gives the bare image the whole window inside the 48/40 margins", () => {
    expect(shellModalImageSize(1600, 1200)).toEqual({ width: 1504, height: 1120 });
    expect(shellModalImageSize(60, 50)).toEqual({ width: 0, height: 0 });
  });

  it("collapses the pane list below a 720 px dialog", () => {
    expect(shellModalShowsSidebar(720)).toBe(true);
    expect(shellModalShowsSidebar(719)).toBe(false);
  });
});
