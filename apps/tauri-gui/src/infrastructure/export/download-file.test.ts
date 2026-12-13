// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadTextFile, saveBlobFile, saveTextFile } from "./download-file.js";

const mocks = vi.hoisted(() => ({ native: vi.fn(), nativeBinary: vi.fn(), tauri: false }));

vi.mock("../tauri/desktop-bridge.js", () => ({
  saveTextFileNative: mocks.native,
  saveBinaryFileNative: mocks.nativeBinary
}));
vi.mock("../tauri/tauri-transport.js", () => ({ isTauriRuntime: () => mocks.tauri }));

function mockBlobUrl() {
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn(() => "blob:test"),
    revokeObjectURL: vi.fn()
  });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  return { click };
}

describe("downloadTextFile", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("creates a blob anchor, clicks it, and revokes the URL", () => {
    const createObjectURL = vi.fn(() => "blob:test");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    expect(
      downloadTextFile({ filename: "chat.md", content: "hi", mimeType: "text/markdown" })
    ).toBe(true);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test");
  });

  it("reports false when the DOM APIs are unavailable", () => {
    vi.stubGlobal("URL", {});
    expect(downloadTextFile({ filename: "x", content: "y", mimeType: "text/plain" })).toBe(false);
  });
});

describe("saveTextFile", () => {
  beforeEach(() => {
    mocks.native.mockReset();
    mocks.tauri = false;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses the native save dialog first in the desktop runtime", async () => {
    mocks.tauri = true;
    mocks.native.mockResolvedValue("saved");
    expect(await saveTextFile({ filename: "a.md", content: "hi", mimeType: "text/markdown" })).toBe(
      "saved"
    );
    expect(mocks.native).toHaveBeenCalledWith({
      defaultFilename: "a.md",
      content: "hi"
    });
  });

  it("returns cancelled from the native dialog without a webview fallback", async () => {
    const { click } = mockBlobUrl();
    mocks.tauri = true;
    mocks.native.mockResolvedValue("cancelled");
    expect(await saveTextFile({ filename: "a.md", content: "hi", mimeType: "text/markdown" })).toBe(
      "cancelled"
    );
    expect(click).not.toHaveBeenCalled();
  });

  it("falls back to the webview save paths when the native dialog fails", async () => {
    const { click } = mockBlobUrl();
    mocks.tauri = true;
    mocks.native.mockRejectedValue(new Error("dialog unavailable"));
    expect(await saveTextFile({ filename: "a.md", content: "hi", mimeType: "text/markdown" })).toBe(
      "saved"
    );
    expect(click).toHaveBeenCalled();
  });

  it("uses the File System Access picker when present", async () => {
    const write = vi.fn(async () => {});
    const close = vi.fn(async () => {});
    vi.stubGlobal(
      "showSaveFilePicker",
      vi.fn(async () => ({ createWritable: async () => ({ write, close }) }))
    );
    expect(await saveTextFile({ filename: "a.md", content: "hi", mimeType: "text/markdown" })).toBe(
      "saved"
    );
    expect(write).toHaveBeenCalledWith("hi");
    expect(close).toHaveBeenCalled();
  });

  it("returns cancelled on an AbortError without falling back", async () => {
    const { click } = mockBlobUrl();
    vi.stubGlobal(
      "showSaveFilePicker",
      vi.fn(async () => {
        throw new DOMException("cancelled", "AbortError");
      })
    );
    expect(await saveTextFile({ filename: "a.md", content: "hi", mimeType: "text/markdown" })).toBe(
      "cancelled"
    );
    expect(click).not.toHaveBeenCalled();
  });

  it("falls back to the blob download when the picker is absent", async () => {
    const { click } = mockBlobUrl();
    expect(await saveTextFile({ filename: "a.md", content: "hi", mimeType: "text/markdown" })).toBe(
      "saved"
    );
    expect(click).toHaveBeenCalled();
  });
});

describe("saveBlobFile", () => {
  beforeEach(() => {
    mocks.nativeBinary.mockReset();
    mocks.tauri = false;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("writes the blob through the File System Access picker", async () => {
    const write = vi.fn(async () => {});
    const close = vi.fn(async () => {});
    vi.stubGlobal(
      "showSaveFilePicker",
      vi.fn(async () => ({ createWritable: async () => ({ write, close }) }))
    );
    const blob = new Blob(["png"], { type: "image/png" });
    expect(await saveBlobFile("diagram.png", blob)).toBe("saved");
    expect(write).toHaveBeenCalledWith(blob);
  });

  it("falls back to the blob download and reports a picker cancel", async () => {
    const { click } = mockBlobUrl();
    expect(await saveBlobFile("diagram.png", new Blob(["png"], { type: "image/png" }))).toBe(
      "saved"
    );
    expect(click).toHaveBeenCalledTimes(1);
    vi.stubGlobal(
      "showSaveFilePicker",
      vi.fn(async () => {
        throw new DOMException("cancelled", "AbortError");
      })
    );
    expect(await saveBlobFile("diagram.png", new Blob(["png"]))).toBe("cancelled");
    expect(click).toHaveBeenCalledTimes(1);
  });
});

describe("saveBlobFile in the desktop runtime", () => {
  beforeEach(() => {
    mocks.nativeBinary.mockReset();
    mocks.tauri = true;
  });

  afterEach(() => {
    mocks.tauri = false;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("hands the bytes to the native save dialog first", async () => {
    mocks.nativeBinary.mockResolvedValue("saved");
    const blob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff])], { type: "image/png" });
    expect(await saveBlobFile("diagram.png", blob)).toBe("saved");
    const request = mocks.nativeBinary.mock.calls[0]![0] as {
      defaultFilename: string;
      bytes: Uint8Array;
    };
    expect(request.defaultFilename).toBe("diagram.png");
    expect([...request.bytes]).toEqual([0x89, 0x50, 0x4e, 0x47, 0xff]);
  });

  it("returns cancelled from the native dialog without a webview fallback", async () => {
    const { click } = mockBlobUrl();
    mocks.nativeBinary.mockResolvedValue("cancelled");
    expect(await saveBlobFile("diagram.png", new Blob(["x"], { type: "image/png" }))).toBe(
      "cancelled"
    );
    expect(click).not.toHaveBeenCalled();
  });

  it("falls back to the webview save paths when the native dialog fails", async () => {
    const { click } = mockBlobUrl();
    mocks.nativeBinary.mockRejectedValue(new Error("dialog unavailable"));
    expect(await saveBlobFile("diagram.png", new Blob(["x"], { type: "image/png" }))).toBe("saved");
    expect(click).toHaveBeenCalledTimes(1);
  });
});
