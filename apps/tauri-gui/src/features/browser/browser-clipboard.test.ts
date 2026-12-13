// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { pastedText, writeClipboardWhenReady } from "./browser-clipboard.js";

afterEach(() => vi.unstubAllGlobals());

describe("pastedText", () => {
  it("reads the plain text and tolerates a missing clipboard", () => {
    expect(pastedText({ getData: (type) => (type === "text/plain" ? "hi" : "") })).toBe("hi");
    expect(pastedText(null)).toBe("");
  });
});

describe("writeClipboardWhenReady", () => {
  it("writes the answer as text when promise-backed items are unavailable", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.stubGlobal("ClipboardItem", undefined);
    writeClipboardWhenReady(Promise.resolve("some words"));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("some words"));
  });

  it("hands over a promise-backed item so the write starts inside the gesture", async () => {
    const written: Promise<Blob>[] = [];
    class Item {
      constructor(readonly items: Record<string, Promise<Blob>>) {
        written.push(items["text/plain"]!);
      }
    }
    const write = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { write, writeText: vi.fn() } });
    vi.stubGlobal("ClipboardItem", Item);
    writeClipboardWhenReady(Promise.resolve("later"));
    expect(write).toHaveBeenCalledTimes(1);
    await expect(written[0]!.then((blob) => blob.text())).resolves.toBe("later");
  });

  it("leaves the clipboard alone when nothing was selected", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.stubGlobal("ClipboardItem", undefined);
    writeClipboardWhenReady(Promise.resolve(""));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(writeText).not.toHaveBeenCalled();
  });
});
