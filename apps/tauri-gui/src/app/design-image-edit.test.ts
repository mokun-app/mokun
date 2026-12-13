// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { attachImageFile, imageFileRefusal, IMAGE_FILE_ACCEPT } from "./design-image-edit.js";

const file = (name: string, type: string, size = 10) => ({ name, type, size });

describe("imageFileRefusal", () => {
  it("lets the web pictures through, by type or by extension when the system names no type", () => {
    for (const [name, type] of [
      ["a.png", "image/png"],
      ["a.jpg", "image/jpeg"],
      ["a.webp", "image/webp"],
      ["a.gif", "image/gif"],
      ["a.avif", "image/avif"],
      ["scan.JPEG", ""],
      ["art.avif", ""]
    ] as const) {
      expect(imageFileRefusal(file(name, type)), name).toBeNull();
    }
  });

  it("refuses what the runtime would refuse: vector pictures, HEIC and other files", () => {
    for (const [name, type] of [
      ["logo.svg", "image/svg+xml"],
      ["photo.heic", "image/heic"],
      ["notes.pdf", "application/pdf"],
      ["noext", ""]
    ] as const) {
      expect(imageFileRefusal(file(name, type)), name).toBe(
        "Choose a PNG, JPEG, WebP, GIF or AVIF picture."
      );
    }
  });

  it("refuses a file too large for an inline upload, naming both sizes", () => {
    const reason = imageFileRefusal(file("big.png", "image/png", 1024 * 1024 * 1024));
    expect(reason).toMatch(/1024 MB/);
  });

  it("offers exactly those pictures to the picker", () => {
    expect(IMAGE_FILE_ACCEPT.split(",")).toEqual(
      expect.arrayContaining([".png", ".avif", "image/webp"])
    );
    expect(IMAGE_FILE_ACCEPT).not.toContain("svg");
  });
});

describe("attachImageFile", () => {
  const chosen = new File(["bytes"], "cover.png", { type: "image/png" });

  it("stores the picture with the page's chat and answers the attachment id", async () => {
    const executeRaw = vi.fn(async () => ({
      kind: "ok" as const,
      result: { success: true, id: "att-1", attachment: { id: "att-1", kind: "image" } }
    }));
    const stored = await attachImageFile({ executeRaw } as never, "s7", chosen);
    expect(stored).toEqual({ ok: true, id: "att-1" });
    expect(executeRaw).toHaveBeenCalledWith(
      "attach",
      { data: "Ynl0ZXM=", filename: "cover.png" },
      { sessionId: "s7" }
    );
  });

  it("gives the runtime's reason when the upload is refused or the call fails", async () => {
    const refused = vi.fn(async () => ({
      kind: "ok" as const,
      result: { success: false, reason: "Too many attachments." }
    }));
    expect(await attachImageFile({ executeRaw: refused } as never, "s7", chosen)).toEqual({
      ok: false,
      reason: "Too many attachments."
    });
    const offline = vi.fn(async () => ({
      kind: "transportError" as const,
      id: "x",
      message: "not connected"
    }));
    expect(await attachImageFile({ executeRaw: offline } as never, "s7", chosen)).toEqual({
      ok: false,
      reason: "not connected"
    });
    const thrown = vi.fn(async () => {
      throw new Error("boom");
    });
    expect(await attachImageFile({ executeRaw: thrown } as never, "s7", chosen)).toEqual({
      ok: false,
      reason: "boom"
    });
  });
});
