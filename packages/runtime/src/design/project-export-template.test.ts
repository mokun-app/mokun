import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { northwindTemplate } from "./fixtures/office/northwind-template.js";
import { readProjectExportTemplate } from "./project-export-template.js";

const CATALOG = {
  source: "template/Northwind Sample.potx",
  slideSize: { widthEmu: 12_192_000, heightEmu: 6_858_000 },
  layouts: [{ name: "Title Slide" }, { name: "Blank" }]
};

/** A project root whose design-system folder holds the catalog and, optionally, the template file. */
async function project(options: { template?: boolean; catalog?: object } = {}): Promise<string> {
  const root = await makeTempDir("mokun-export-template-project-");
  const dir = path.join(root, "design-system");
  mkdirSync(path.join(dir, "template"), { recursive: true });
  writeFileSync(path.join(dir, "office-template.json"), JSON.stringify(options.catalog ?? CATALOG));
  if (options.template !== false) {
    writeFileSync(path.join(dir, "template", "Northwind Sample.potx"), northwindTemplate());
  }
  return root;
}

describe("readProjectExportTemplate", () => {
  it("finds the template file and its layout catalog", async () => {
    const root = await project();
    const found = readProjectExportTemplate(root);
    expect(
      found?.file.endsWith(path.join("design-system", "template", "Northwind Sample.potx"))
    ).toBe(true);
    expect(found?.catalog.slideRatio).toBe("16:9");
    expect(found?.catalog.layouts.map((layout) => layout.name)).toEqual(["Title Slide", "Blank"]);
  });

  it("is undefined when the template file is gone, the catalog does not read or there is none", async () => {
    expect(readProjectExportTemplate(await project({ template: false }))).toBeUndefined();
    expect(readProjectExportTemplate(await project({ catalog: { source: 3 } }))).toBeUndefined();
    expect(
      readProjectExportTemplate(await makeTempDir("mokun-export-template-empty-"))
    ).toBeUndefined();
  });

  it("does not follow a template that links out of the design-system folder", async () => {
    const root = await project({ template: false });
    const outside = path.join(await makeTempDir("mokun-export-template-outside-"), "other.potx");
    writeFileSync(outside, northwindTemplate());
    symlinkSync(outside, path.join(root, "design-system", "template", "Northwind Sample.potx"));
    expect(readProjectExportTemplate(root)).toBeUndefined();
  });
});
