import { describe, expect, it } from "vitest";
import { readNotebookPreviewResult } from "./notebook-preview.js";

describe("readNotebookPreviewResult", () => {
  it("takes the blocks it knows and no picture type that could run something", () => {
    const view = readNotebookPreviewResult({
      success: true,
      blocks: [
        { kind: "markdown", text: "# Tides" },
        { kind: "image", mimeType: "image/png", base64: "iVBO" },
        { kind: "image", mimeType: "image/svg+xml", base64: "PHN2" },
        { kind: "later", text: "x" }
      ]
    });
    expect(view).toEqual({
      kind: "blocks",
      blocks: [
        { kind: "markdown", text: "# Tides" },
        { kind: "image", src: "data:image/png;base64,iVBO" }
      ]
    });
  });

  it("gives the runtime's reason", () => {
    expect(readNotebookPreviewResult({ success: false, error: "Not JSON" })).toEqual({
      kind: "error",
      message: "Not JSON"
    });
  });
});
