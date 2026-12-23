import { describe, expect, it } from "vitest";
import { spaceCjkDeviceBoundary } from "./ui-text.js";

describe("spaceCjkDeviceBoundary", () => {
  it("inserts a half-width space after a Latin-ending device before CJK text", () => {
    expect(spaceCjkDeviceBoundary("この PCで動作 · llama.cpp を使用", "この PC")).toBe(
      "この PC で動作 · llama.cpp を使用"
    );
    expect(spaceCjkDeviceBoundary("在这台 Mac上运行", "这台 Mac")).toBe("在这台 Mac 上运行");
  });

  it("keeps full-width punctuation and CJK-ending devices untouched", () => {
    expect(spaceCjkDeviceBoundary("この PC、空き 20 GB", "この PC")).toBe("この PC、空き 20 GB");
    expect(spaceCjkDeviceBoundary("このコンピュータで動作", "このコンピュータ")).toBe(
      "このコンピュータで動作"
    );
    expect(spaceCjkDeviceBoundary("在这台电脑上运行", "这台电脑")).toBe("在这台电脑上运行");
  });

  it("does not double-space text that already separates the device", () => {
    expect(spaceCjkDeviceBoundary("この PC で動作", "この PC")).toBe("この PC で動作");
  });
});
