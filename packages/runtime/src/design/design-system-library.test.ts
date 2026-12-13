import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { DesignPackCatalog } from "./design-pack.js";
import {
  applyLibraryDesignSystem,
  importDesignSystemToLibrary,
  listDesignSystemLibrary,
  readDesignCatalog,
  readDesignSystemPreview,
  removeDesignSystemFromLibrary,
  renameDesignSystemInLibrary
} from "./design-system-library.js";

const PACK: DesignPackCatalog = {
  available: true,
  outputTypes: [],
  defaultOutputType: "auto",
  templates: [],
  designSystems: [
    { id: "minimal", title: "Minimal", category: "", summary: "", swatches: ["#111111"] }
  ]
};

function writeTree(files: Record<string, string>): string {
  const root = makeTempDirSync("design-library-src-");
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), body);
  }
  return root;
}

const library = (): string => path.join(makeTempDirSync("design-library-"), "design-systems");

describe("design-system library", () => {
  it("keeps an imported system for every design until it is removed", async () => {
    const dir = library();
    const source = writeTree({
      "DESIGN.md": "# Acme Brand\n\nWarm and quiet. Accent `#D9480F`.",
      "fonts/a.woff2": "x"
    });
    const result = await importDesignSystemToLibrary(source, dir, PACK);
    expect(result.ok && result.system).toMatchObject({
      id: "acme-brand",
      title: "Acme Brand",
      summary: "Warm and quiet. Accent #D9480F.",
      swatches: ["#D9480F"],
      imported: true,
      layout: "markdown",
      // The font; DESIGN.md is the entry, never a second copy among the files.
      files: 1
    });

    expect(readDesignSystemPreview(dir, "acme-brand", PACK)).toMatchObject({
      system: { id: "acme-brand", imported: true },
      markdown: expect.stringContaining("Warm and quiet.")
    });
    expect(readDesignSystemPreview(dir, "unknown", PACK)).toBeNull();
    const catalog = readDesignCatalog(dir, PACK);
    expect(catalog.designSystems.map((system) => system.id)).toEqual(["minimal", "acme-brand"]);
    expect(catalog.designSystems[1]).toMatchObject({ imported: true });

    const root = makeTempDirSync("design-library-project-");
    expect(applyLibraryDesignSystem(dir, "acme-brand", root)).toBe("Acme Brand");
    expect(readFileSync(path.join(root, "DESIGN.md"), "utf8")).toContain("Warm and quiet.");
    expect(existsSync(path.join(root, "design-system", "fonts", "a.woff2"))).toBe(true);

    expect(removeDesignSystemFromLibrary(dir, "acme-brand")).toBe(true);
    expect(listDesignSystemLibrary(dir)).toEqual([]);
    // The project keeps its own copy.
    expect(existsSync(path.join(root, "DESIGN.md"))).toBe(true);
    expect(removeDesignSystemFromLibrary(dir, "acme-brand")).toBe(false);
    expect(applyLibraryDesignSystem(dir, "acme-brand", root)).toBeNull();
  });

  it("renames a library system without changing its id, folder or files", async () => {
    const dir = library();
    const imported = await importDesignSystemToLibrary(
      writeTree({ "DESIGN.md": "# Acme Brand\n\nWarm and quiet.", "fonts/a.woff2": "x" }),
      dir,
      PACK
    );
    expect(imported.ok).toBe(true);
    const before = readdirSync(path.join(dir, "acme-brand")).sort();

    const renamed = renameDesignSystemInLibrary(dir, "acme-brand", "  Acme\n  Studio \t 2 ");
    expect(renamed.ok && renamed.system).toMatchObject({
      id: "acme-brand",
      title: "Acme Studio 2",
      summary: "Warm and quiet.",
      imported: true
    });
    expect(listDesignSystemLibrary(dir).map((system) => system.title)).toEqual(["Acme Studio 2"]);
    expect(readDesignSystemPreview(dir, "acme-brand", PACK)?.system.title).toBe("Acme Studio 2");
    // No stray temp file and the stored source survives for later re-imports.
    expect(readdirSync(path.join(dir, "acme-brand")).sort()).toEqual(before);
    expect(
      JSON.parse(readFileSync(path.join(dir, "acme-brand", "system.json"), "utf8"))
    ).toMatchObject({ title: "Acme Studio 2", source: expect.any(String) });
  });

  it("refuses to rename pack ids, unknown ids and empty titles, and cuts a long title", async () => {
    const dir = library();
    await importDesignSystemToLibrary(writeTree({ "DESIGN.md": "# Acme Brand\n\nx" }), dir, PACK);

    expect(renameDesignSystemInLibrary(dir, "minimal", "Mine")).toMatchObject({
      ok: false,
      code: "unknown_design_system"
    });
    expect(renameDesignSystemInLibrary(dir, "../x", "Mine")).toMatchObject({
      ok: false,
      code: "unknown_design_system"
    });
    expect(renameDesignSystemInLibrary(dir, "acme-brand", " \n ")).toMatchObject({
      ok: false,
      code: "name_required"
    });
    expect(listDesignSystemLibrary(dir)[0]?.title).toBe("Acme Brand");

    const long = renameDesignSystemInLibrary(dir, "acme-brand", `${"ab".repeat(60)}👨‍👩‍👧`);
    expect(long.ok && long.system.title).toBe("ab".repeat(40));
    const wide = renameDesignSystemInLibrary(dir, "acme-brand", "品".repeat(200));
    expect(wide.ok && [...wide.system.title].length).toBeLessThan(80);
    expect(wide.ok && wide.system.title.length).toBeGreaterThan(0);
  });

  it("replaces a system re-imported from the same source and never takes a pack id", async () => {
    const dir = library();
    const source = writeTree({ "DESIGN.md": "# Minimal\n\nv1" });
    const first = await importDesignSystemToLibrary(source, dir, PACK);
    expect(first.ok && first.system.id).toBe("minimal-2");
    writeFileSync(path.join(source, "DESIGN.md"), "# Minimal\n\nv2");
    const second = await importDesignSystemToLibrary(source, dir, PACK);
    expect(second.ok && second.system.id).toBe("minimal-2");
    expect(listDesignSystemLibrary(dir).map((system) => system.summary)).toEqual(["v2"]);
  });

  it("replaces an entry stored before sources were recorded when the content is identical", async () => {
    const dir = library();
    const files = { "DESIGN.md": "# Acme Brand\n\nWarm and quiet.", "fonts/a.woff2": "x" };
    const source = writeTree(files);
    const first = await importDesignSystemToLibrary(source, dir, PACK);
    const entryFile = path.join(dir, "acme-brand", "system.json");
    const legacy = JSON.parse(readFileSync(entryFile, "utf8")) as Record<string, unknown>;
    delete legacy.source;
    writeFileSync(entryFile, JSON.stringify(legacy));

    const again = await importDesignSystemToLibrary(writeTree(files), dir, PACK);
    expect(first.ok && again.ok && again.system.id).toBe("acme-brand");
    expect(listDesignSystemLibrary(dir).map((system) => system.id)).toEqual(["acme-brand"]);

    const changed = await importDesignSystemToLibrary(
      writeTree({ ...files, "fonts/a.woff2": "y" }),
      dir,
      PACK
    );
    expect(changed.ok && changed.system.id).toBe("acme-brand-2");
  });

  it("keeps different systems whose titles share a slug instead of overwriting one", async () => {
    const dir = library();
    const ids: string[] = [];
    for (const title of ["Acme!", "Acme?", "Acme"]) {
      const result = await importDesignSystemToLibrary(
        writeTree({ "DESIGN.md": `# ${title}\n\nsummary of ${title}` }),
        dir,
        PACK
      );
      if (result.ok) ids.push(result.system.id);
    }
    expect(ids).toEqual(["acme", "acme-2", "acme-3"]);
    expect(listDesignSystemLibrary(dir).map((system) => system.title)).toEqual([
      "Acme!",
      "Acme?",
      "Acme"
    ]);
  });

  it("names a title without ASCII letters by a fixed stem and refuses foreign ids", async () => {
    const dir = library();
    const result = await importDesignSystemToLibrary(
      writeTree({ "DESIGN.md": "# 品牌\n\n安静" }),
      dir,
      PACK
    );
    expect(result.ok && result.system).toMatchObject({ id: "design-system", title: "品牌" });
    const other = await importDesignSystemToLibrary(
      writeTree({ "DESIGN.md": "# 設計\n\n静か" }),
      dir,
      PACK
    );
    expect(other.ok && other.system.id).toBe("design-system-2");
    expect(listDesignSystemLibrary(dir)).toHaveLength(2);
    expect(removeDesignSystemFromLibrary(dir, "../design-systems")).toBe(false);
    expect(applyLibraryDesignSystem(dir, "../x", makeTempDirSync("design-library-p-"))).toBeNull();
  });

  it("returns a typed error when the files cannot be written and leaves no staging folder", async () => {
    const dir = library();
    const zip = path.join(makeTempDirSync("design-library-zip-"), "clash.zip");
    writeFileSync(
      zip,
      zipSync({
        "DESIGN.md": strToU8("# Clash\n\nfile and folder share a name"),
        assets: strToU8("a plain file"),
        "assets/logo.svg": strToU8("<svg xmlns='http://www.w3.org/2000/svg'/>")
      })
    );
    const result = await importDesignSystemToLibrary(zip, dir, PACK);
    expect(result.ok).toBe(false);
    expect(listDesignSystemLibrary(dir)).toEqual([]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("reports a source it cannot read without touching the library", async () => {
    const dir = library();
    const result = await importDesignSystemToLibrary(writeTree({ "a.txt": "x" }), dir, PACK);
    expect(result.ok).toBe(false);
    expect(listDesignSystemLibrary(dir)).toEqual([]);
  });
});
