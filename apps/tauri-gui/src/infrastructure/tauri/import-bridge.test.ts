import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

import { forgetImportPaths, previewImportFromPicker } from "./import-bridge.js";

describe("import bridge", () => {
  beforeEach(() => invoke.mockReset());

  it("asks the picker command, which names no path itself", async () => {
    invoke.mockResolvedValue({ id: "1", result: { success: false, cancelled: true } });
    const result = await previewImportFromPicker("conn-1", "files", true);
    expect(result).toEqual({ success: false, cancelled: true });
    const [command, args] = invoke.mock.calls[0] as [string, Record<string, unknown>];
    expect(command).toBe("preview_import_from_picker");
    expect(args).toMatchObject({ connectionId: "conn-1", kind: "files", add: true, sort: true });
    expect(Object.keys(args)).not.toContain("paths");
  });

  it("throws the runtime's error", async () => {
    invoke.mockResolvedValue({ id: "1", error: { code: 1, message: "No runtime" } });
    await expect(previewImportFromPicker("c", "folder", false)).rejects.toThrow("No runtime");
  });

  it("forgets the granted paths", async () => {
    invoke.mockResolvedValue(undefined);
    await forgetImportPaths();
    expect(invoke).toHaveBeenCalledWith("forget_import_paths");
  });
});
