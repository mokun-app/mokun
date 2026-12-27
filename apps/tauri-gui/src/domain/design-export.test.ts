import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DESIGN_VIDEO_DURATIONS,
  DESIGN_VIDEO_FORMATS,
  designUnitExports,
  exportFileExtension,
  exportNoteLine,
  parseExportNote,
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

describe("export note", () => {
  it("reads the slides that stayed pictures, sorted and once each", () => {
    expect(parseExportNote("image-only-slides=5,2,5")).toEqual({ imageOnlySlides: [2, 5] });
  });

  it("ignores a note it does not know or a malformed one", () => {
    for (const note of [null, undefined, "", "image-only-slides=", "image-only-slides=0", "x=1"]) {
      expect(parseExportNote(note), String(note)).toBeNull();
      expect(exportNoteLine(note), String(note)).toBeNull();
    }
  });

  it("reads the fonts that could not be embedded, decoded, next to the slides", () => {
    expect(parseExportNote("missing-fonts=Nunito,Brand%20Sans")).toEqual({
      missingFonts: ["Nunito", "Brand Sans"]
    });
    expect(parseExportNote("image-only-slides=3;missing-fonts=Zeta")).toEqual({
      imageOnlySlides: [3],
      missingFonts: ["Zeta"]
    });
    expect(parseExportNote("missing-fonts=")).toBeNull();
    expect(exportNoteLine("image-only-slides=3;missing-fonts=Brand%20Sans")).toBe(
      "Slides kept as pictures, not editable: 3. Fonts not embedded, PowerPoint may substitute them: Brand Sans."
    );
  });

  it("reads the declared charts that stayed pictures, with the reason, and lists their slides once", () => {
    expect(parseExportNote("chart-fallbacks=3:data,5:kind,5:layout,x:y,0:data")).toEqual({
      chartFallbacks: [
        { slide: 3, reason: "data" },
        { slide: 5, reason: "kind" },
        { slide: 5, reason: "layout" }
      ]
    });
    expect(parseExportNote("chart-fallbacks=")).toBeNull();
    expect(exportNoteLine("image-only-slides=2;chart-fallbacks=5:kind,3:data,5:layout")).toBe(
      "Slides kept as pictures, not editable: 2. Charts kept as pictures, not editable (slides): 3, 5."
    );
  });

  it("reads the tables that stayed text and pictures, with the reason, and lists their slides once", () => {
    expect(parseExportNote("table-fallbacks=2:content,4:paint,4:layout,x:y,0:text")).toEqual({
      tableFallbacks: [
        { slide: 2, reason: "content" },
        { slide: 4, reason: "paint" },
        { slide: 4, reason: "layout" }
      ]
    });
    expect(parseExportNote("table-fallbacks=")).toBeNull();
    expect(
      exportNoteLine("chart-fallbacks=3:data;table-fallbacks=6:spacing,4:paint,6:layout")
    ).toBe(
      "Charts kept as pictures, not editable (slides): 3. Tables kept as text boxes and pictures, not editable as tables (slides): 4, 6."
    );
  });

  it("reads the template a deck was built on, its blank-layout slides and its ratio", () => {
    expect(
      parseExportNote(
        "template=Northwind%20Corporate%2C%20v2.potx;template-layout-fallbacks=5,2,5;template-letterboxed=4:3"
      )
    ).toEqual({
      template: "Northwind Corporate, v2.potx",
      templateLayoutFallbacks: [2, 5],
      templateLetterboxed: "4:3"
    });
    for (const note of [
      "template=",
      "template-layout-fallbacks=",
      "template-layout-fallbacks=0",
      "template-letterboxed=wide",
      "template-letterboxed=4:"
    ]) {
      expect(parseExportNote(note), note).toBeNull();
    }
    expect(
      exportNoteLine(
        "image-only-slides=3;template=Northwind.potx;template-layout-fallbacks=2,5;template-letterboxed=4:3"
      )
    ).toBe(
      "Built on template “Northwind.potx”. Slides on the template's blank layout, no matching layout declared: 2, 5. Template is 4:3: slides are letterboxed. Slides kept as pictures, not editable: 3."
    );
  });

  it("says a video came out silent and why, per reason", () => {
    const lines = {
      opus: "The video has no sound: this computer could not encode WebM audio.",
      encoder: "The video has no sound: the sound could not be added to the MP4.",
      failed: "The video has no sound: the page's sound could not be created."
    } as const;
    for (const [reason, line] of Object.entries(lines)) {
      expect(parseExportNote(`sound-skipped=${reason}`)).toEqual({ soundSkipped: reason });
      expect(exportNoteLine(`sound-skipped=${reason}`)).toBe(line);
    }
  });

  it("ignores a sound reason it does not know, like any unknown key", () => {
    for (const note of ["sound-skipped=", "sound-skipped=quota", "sound-skipped=toString"]) {
      expect(parseExportNote(note), note).toBeNull();
      expect(exportNoteLine(note), note).toBeNull();
    }
  });

  it("words the note and shortens a long list", () => {
    expect(exportNoteLine("image-only-slides=3")).toBe("Slides kept as pictures, not editable: 3.");
    expect(exportNoteLine("image-only-slides=1,2,3,4,5,6,7,8,9,10")).toBe(
      "Slides kept as pictures, not editable: 1, 2, 3, 4, 5, 6, 7, 8 +2."
    );
  });
});
