import { describe, expect, it } from "vitest";

import { ImageBudgetManager } from "./image-budget-manager.js";

describe("ImageBudgetManager", () => {
  it("blocks oversized image and recommends compression", () => {
    const manager = new ImageBudgetManager({
      maxImageSizeBytes: 5 * 1024 * 1024,
      maxLongEdgePixels: 2048
    });

    const result = manager.evaluate([
      {
        id: "a",
        sessionId: "s1",
        originalPath: "/tmp/a.png",
        tempPath: "/tmp/a.png",
        mimeType: "image/png",
        extension: ".png",
        sizeBytes: 6 * 1024 * 1024,
        width: 1200,
        height: 900,
        createdAt: Date.now()
      }
    ]);

    expect(result.allowed).toBe(false);
    expect(result.recommendations).toContain("compress");
  });

  it("separates the encoded provider-body cap from the source image cap", () => {
    const manager = new ImageBudgetManager({
      maxImageSizeBytes: 20 * 1024 * 1024,
      maxLongEdgePixels: 8192
    });
    const attachment = {
      id: "transport",
      sessionId: "s1",
      originalPath: "/tmp/transport.jpg",
      tempPath: "/tmp/transport.jpg",
      mimeType: "image/jpeg" as const,
      extension: ".jpg" as const,
      sizeBytes: 4 * 1024 * 1024,
      width: 2048,
      height: 2048,
      createdAt: Date.now()
    };

    expect(manager.evaluate([attachment]).allowed).toBe(true);
    const transport = manager.evaluateTransport([attachment]);
    expect(transport.allowed).toBe(false);
    expect(transport.issues[0]?.code).toBe("transport_encoded_size_exceeded");
  });
});
