import { describe, expect, it } from "vitest";

import { safeUploadFilename } from "./upload-files.js";

describe("safeUploadFilename", () => {
  it("preserves Unicode names while removing path components", () => {
    expect(safeUploadFilename("../旅行\\Résumé 2026.pdf")).toBe("Résumé 2026.pdf");
  });

  it("normalizes equivalent Unicode spellings and replaces controls", () => {
    expect(safeUploadFilename("Cafe\u0301\u0000\nnotes.txt")).toBe("Café__notes.txt");
  });

  it("avoids hidden and traversal-only names", () => {
    expect(safeUploadFilename(".env")).toBe("_env");
    expect(safeUploadFilename("..")).toBe("upload");
  });
});
