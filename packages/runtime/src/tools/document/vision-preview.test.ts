import { describe, expect, it, vi } from "vitest";

import { attachDocumentVisionPreviews } from "./vision-preview.js";

vi.mock("./page-render.js", () => ({
  renderDocumentVisionPages: vi.fn(async () => ({
    paths: ["/tmp/unit-1.png"],
    warnings: []
  }))
}));

const makeImage = (id: string) => ({
  id,
  sessionId: "s1",
  originalPath: "/tmp/unit-1.png",
  tempPath: "/tmp/unit-1.png",
  mimeType: "image/png" as const,
  extension: ".png" as const,
  width: 1280,
  height: 720,
  sizeBytes: 1000,
  createdAt: Date.now()
});

describe("attachDocumentVisionPreviews", () => {
  it("attaches one preview for a renderable document when no images exist", async () => {
    const attachImageFromPath = vi.fn(async () => makeImage("img-1"));

    const previews = await attachDocumentVisionPreviews({
      documents: [
        {
          id: "doc-1",
          filename: "deck.pptx",
          text: "## Slide 1",
          originalPath: "/ws/uploads/deck.pptx",
          visionCapable: true
        }
      ],
      existingImages: [],
      sessionId: "s1",
      workspaceRoot: "/ws",
      attachImageFromPath
    });

    expect(previews).toHaveLength(1);
    expect(attachImageFromPath).toHaveBeenCalledWith("s1", "/tmp/unit-1.png");
  });

  it("attaches one preview PER renderable document within the caller's cap", async () => {
    const attachImageFromPath = vi.fn(async (_sessionId: string, sourcePath: string) =>
      makeImage(sourcePath)
    );

    const previews = await attachDocumentVisionPreviews({
      documents: [
        {
          id: "doc-1",
          filename: "one.pdf",
          text: "page 1",
          originalPath: "/ws/uploads/one.pdf",
          visionCapable: true
        },
        {
          id: "doc-2",
          filename: "two.pdf",
          text: "page 1",
          originalPath: "/ws/uploads/two.pdf",
          visionCapable: true
        },
        {
          id: "doc-3",
          filename: "notes.txt",
          text: "plain",
          originalPath: "/ws/uploads/notes.txt",
          visionCapable: false
        }
      ],
      existingImages: [],
      sessionId: "s1",
      workspaceRoot: "/ws",
      attachImageFromPath,
      // Caller-derived: remaining turn vision budget.
      maxPreviews: 3
    });

    // Two renderable docs → two previews; the plain-text doc gets none.
    expect(previews).toHaveLength(2);
    expect(attachImageFromPath).toHaveBeenCalledTimes(2);
  });

  it("respects an explicit per-turn preview cap (caller-computed vision budget)", async () => {
    const attachImageFromPath = vi.fn(async (_s: string, p: string) => makeImage(p));

    const previews = await attachDocumentVisionPreviews({
      documents: [
        {
          id: "doc-1",
          filename: "one.pdf",
          text: "a",
          originalPath: "/ws/uploads/one.pdf",
          visionCapable: true
        },
        {
          id: "doc-2",
          filename: "two.pdf",
          text: "b",
          originalPath: "/ws/uploads/two.pdf",
          visionCapable: true
        },
        {
          id: "doc-3",
          filename: "three.pdf",
          text: "c",
          originalPath: "/ws/uploads/three.pdf",
          visionCapable: true
        }
      ],
      existingImages: [],
      sessionId: "s1",
      workspaceRoot: "/ws",
      attachImageFromPath,
      maxPreviews: 2
    });

    expect(previews).toHaveLength(2);
  });

  it("skips when the caller computed zero remaining vision budget", async () => {
    const attachImageFromPath = vi.fn();
    const previews = await attachDocumentVisionPreviews({
      documents: [
        {
          id: "doc-1",
          filename: "deck.pptx",
          text: "x",
          originalPath: "/ws/uploads/deck.pptx",
          visionCapable: true
        }
      ],
      existingImages: [
        {
          id: "existing",
          sessionId: "s1",
          originalPath: "/ws/photo.jpg",
          tempPath: "/ws/photo.jpg",
          mimeType: "image/jpeg" as const,
          extension: ".jpg" as const,
          width: 100,
          height: 100,
          sizeBytes: 10,
          createdAt: Date.now()
        }
      ],
      sessionId: "s1",
      workspaceRoot: "/ws",
      attachImageFromPath,
      maxPreviews: 0
    });
    expect(previews).toHaveLength(0);
    expect(attachImageFromPath).not.toHaveBeenCalled();
  });
});
