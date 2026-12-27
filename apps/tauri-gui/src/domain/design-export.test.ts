import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DESIGN_VIDEO_DURATIONS,
  DESIGN_VIDEO_FORMATS,
  designUnitExports,
  exportFileExtension,
  readExports
} from "./design-export.js";

const contract = JSON.parse(
  readFileSync(
    new URL("../../../../contracts/artifact-export-formats.json", import.meta.url),
    "utf8"
  )
) as {
  formats: Array<{ id: string; kind: string }>;
  durationSeconds: { min: number; max: number };
};

describe("design export formats", () => {
  it("knows exactly the formats of contracts/artifact-export-formats.json", () => {
    const ids = contract.formats.map((format) => format.id);
    expect(readExports(ids)).toEqual(ids);
    expect(contract.formats.filter((format) => format.kind === "video").map((f) => f.id)).toEqual(
      DESIGN_VIDEO_FORMATS
    );
  });

  it("offers only recording lengths the contract accepts", () => {
    const { min, max } = contract.durationSeconds;
    for (const duration of DESIGN_VIDEO_DURATIONS) {
      if (duration === "auto") continue;
      expect(duration).toBeGreaterThanOrEqual(min);
      expect(duration).toBeLessThanOrEqual(max);
    }
  });

  it("lists both PowerPoint forms and drops formats this client does not know", () => {
    expect(readExports(["pdf", "pptx", "pptx_image", "keynote", "pptx"])).toEqual([
      "pdf",
      "pptx",
      "pptx_image"
    ]);
    expect(readExports(undefined)).toBeUndefined();
  });

  it("offers an older runtime's units only the formats it knew", () => {
    expect(designUnitExports({})).not.toContain("pptx_image");
    expect(designUnitExports({ exports: ["pptx", "pptx_image"] })).toEqual(["pptx", "pptx_image"]);
  });

  it("saves a deck of pictures as a PowerPoint file", () => {
    expect(exportFileExtension("pptx_image")).toBe("pptx");
    expect(exportFileExtension("pdf")).toBe("pdf");
  });
});
