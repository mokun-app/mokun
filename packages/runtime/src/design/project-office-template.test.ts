import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { parseOfficeTemplate, readOfficeTemplate } from "./project-office-template.js";

const catalog = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  source: "template/Fjord.potx",
  slideSize: { widthEmu: 12192000, heightEmu: 6858000 },
  layouts: [
    {
      name: "Title Slide",
      master: 1,
      picture: "layouts/01-title-slide.png",
      placeholders: [
        { type: "ctrTitle", idx: 0, name: "Title 1", x: 12.5, y: 30.1, w: 75, h: 20.8 }
      ]
    },
    { name: "Two Columns", master: 1 }
  ],
  ...overrides
});

describe("parseOfficeTemplate", () => {
  it("reads the layout names, their pictures and the slide ratio", () => {
    expect(parseOfficeTemplate(catalog())).toEqual({
      source: "template/Fjord.potx",
      slideRatio: "16:9",
      layouts: [
        { name: "Title Slide", picture: "layouts/01-title-slide.png" },
        { name: "Two Columns" }
      ],
      pictureFiles: ["layouts/01-title-slide.png"]
    });
  });

  it("names other slide formats and falls back to a decimal ratio", () => {
    const ratio = (widthEmu: number, heightEmu: number) =>
      parseOfficeTemplate(catalog({ slideSize: { widthEmu, heightEmu } }))?.slideRatio;
    expect(ratio(9144000, 6858000)).toBe("4:3");
    expect(ratio(10972800, 6858000)).toBe("16:10");
    expect(ratio(24384000, 6858000)).toBe("3.56:1");
  });

  it("keeps every layout a slide may declare, up to the read bound", () => {
    const layouts = Array.from({ length: 55 }, (_, i) => ({ name: `Layout ${i + 1}` }));
    const parsed = parseOfficeTemplate(catalog({ layouts }));
    expect(parsed?.layouts).toHaveLength(55);
    expect(parsed?.layouts.at(-1)?.name).toBe("Layout 55");
  });

  it("skips layouts it cannot name safely and keeps the first of a repeated name", () => {
    const parsed = parseOfficeTemplate(
      catalog({
        layouts: [
          { name: "Agenda", picture: "../outside.png" },
          { name: "Agenda" },
          { name: "" },
          { name: "Bad\nname" },
          { name: "x".repeat(121) },
          { name: 7 },
          "Section",
          { name: "Section Header", picture: "/etc/passwd" }
        ]
      })
    );
    expect(parsed?.layouts).toEqual([{ name: "Agenda" }, { name: "Section Header" }]);
    expect(parsed?.pictureFiles).toEqual([]);
  });

  it.each([
    ["not an object", []],
    ["no source", catalog({ source: undefined })],
    ["a source outside the folder", catalog({ source: "../Fjord.potx" })],
    ["no slide size", catalog({ slideSize: undefined })],
    ["a zero slide height", catalog({ slideSize: { widthEmu: 100, heightEmu: 0 } })],
    ["layouts not a list", catalog({ layouts: {} })],
    ["no usable layout", catalog({ layouts: [{ name: "" }] })]
  ])("is absent for %s", (_label, raw) => {
    expect(parseOfficeTemplate(raw)).toBeUndefined();
  });
});

describe("readOfficeTemplate", () => {
  it("reads the file of a design-system folder and ignores one that does not parse", () => {
    const dir = makeTempDirSync("office-template-");
    expect(readOfficeTemplate(dir)).toBeUndefined();
    writeFileSync(path.join(dir, "office-template.json"), "{ not json");
    expect(readOfficeTemplate(dir)).toBeUndefined();
    writeFileSync(path.join(dir, "office-template.json"), JSON.stringify(catalog()));
    expect(readOfficeTemplate(dir)?.layouts.map((layout) => layout.name)).toEqual([
      "Title Slide",
      "Two Columns"
    ]);
  });
});
