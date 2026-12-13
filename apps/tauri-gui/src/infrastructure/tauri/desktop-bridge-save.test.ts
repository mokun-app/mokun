import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));

import { saveBinaryFileNative } from "./desktop-bridge.js";

beforeEach(() => mocks.invoke.mockReset());

describe("saveBinaryFileNative", () => {
  it("sends the bytes as a number array with the dialog options", async () => {
    mocks.invoke.mockResolvedValue("/Users/me/diagram.png");
    const outcome = await saveBinaryFileNative({
      defaultFilename: "diagram.png",
      bytes: new Uint8Array([137, 80, 78, 71, 255, 0])
    });
    expect(outcome).toBe("saved");
    expect(mocks.invoke).toHaveBeenCalledWith("save_binary_file", {
      options: { defaultFilename: "diagram.png", extensions: ["png"] },
      bytes: [137, 80, 78, 71, 255, 0]
    });
  });

  it("reports a dismissed dialog as cancelled", async () => {
    mocks.invoke.mockResolvedValue(null);
    expect(
      await saveBinaryFileNative({ defaultFilename: "diagram.png", bytes: new Uint8Array([1]) })
    ).toBe("cancelled");
  });
});
