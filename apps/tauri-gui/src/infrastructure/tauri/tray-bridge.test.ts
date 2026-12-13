import { describe, expect, it } from "vitest";
import { readTrayStatus } from "./tray-bridge.js";

describe("readTrayStatus", () => {
  it("reads the three modes and defaults to unsupported", () => {
    expect(readTrayStatus({ mode: "tray", flatpak: false })).toEqual({
      mode: "tray",
      flatpak: false
    });
    expect(readTrayStatus({ mode: "minimize", flatpak: true })).toEqual({
      mode: "minimize",
      flatpak: true
    });
    expect(readTrayStatus({ mode: "other" })).toEqual({ mode: "unsupported", flatpak: false });
    expect(readTrayStatus(null)).toEqual({ mode: "unsupported", flatpak: false });
  });
});
