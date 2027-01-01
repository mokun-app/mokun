import { describe, expect, it } from "vitest";
import {
  classifyReadFailure,
  defaultViewMode,
  filePresentation,
  imageDataUrl,
  supportsPreview,
  svgDataUrl
} from "./editor-file-kind.js";

describe("filePresentation", () => {
  it("classifies markdown, svg, renderable images and text", () => {
    expect(filePresentation("docs/README.md")).toBe("markdown");
    expect(filePresentation("logo.SVG")).toBe("svg");
    expect(filePresentation("shot.png")).toBe("image");
    expect(filePresentation("photo.avif")).toBe("image");
    expect(filePresentation("raw.heic")).toBe("text");
    expect(filePresentation("src/app.ts")).toBe("text");
    expect(defaultViewMode("svg")).toBe("preview");
    expect(defaultViewMode("markdown")).toBe("code");
    expect(supportsPreview("markdown")).toBe(true);
    expect(supportsPreview("text")).toBe(false);
  });

  it("opens what the Canvas can show rendered", () => {
    for (const path of ["rows.CSV", "tides.ipynb", "report.pdf", "brief.docx", "clip.mp4"])
      expect(filePresentation(path)).toBe("rendered");
    expect(filePresentation("page.html")).toBe("text");
    expect(defaultViewMode("rendered")).toBe("preview");
    expect(supportsPreview("rendered")).toBe(true);
  });
});

describe("classifyReadFailure", () => {
  it("reads the runtime's reason whatever the text says", () => {
    expect(classifyReadFailure({ error: "Datei fehlt", reason: "file_not_found" })).toBe("missing");
    expect(classifyReadFailure({ error: "Keine Textdatei", reason: "not_text_file" })).toBe(
      "binary"
    );
  });

  it("maps the refusals of a runtime without one", () => {
    expect(classifyReadFailure({ error: "File too large (5.1MB)", sizeBytes: 5_300_000 })).toBe(
      "too-large"
    );
    expect(classifyReadFailure({ error: "Not a text file: a.bin", sizeBytes: 10 })).toBe("binary");
    expect(classifyReadFailure({ error: "File not found: a.ts" })).toBe("missing");
    expect(classifyReadFailure({ error: "offline" })).toBe("error");
  });
});

describe("data urls", () => {
  it("builds image and svg urls", () => {
    expect(imageDataUrl("AAA", "image/png")).toBe("data:image/png;base64,AAA");
    expect(svgDataUrl('<svg a="1"/>')).toBe(
      "data:image/svg+xml;charset=utf-8,%3Csvg%20a%3D%221%22%2F%3E"
    );
  });
});
