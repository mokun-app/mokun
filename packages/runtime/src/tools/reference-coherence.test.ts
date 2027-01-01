import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  extractRelativeImportSpecifiers,
  findMissingRelativeImports,
  resolveHtmlLocalRef
} from "./reference-coherence.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("reference-coherence", () => {
  it("extracts named, default, side-effect, and dynamic relative imports", () => {
    const specs = extractRelativeImportSpecifiers(`
      import { a } from "./a.js";
      import data from "./data.js";
      import "./side.js";
      const m = await import("../lib/util.js");
      export { x } from "./x.js";
    `);
    expect(specs.sort()).toEqual(["../lib/util.js", "./a.js", "./data.js", "./side.js", "./x.js"]);
  });

  it("ignores unresolved template-literal specifiers — assertion strings, not module paths", () => {
    // Session 75954b4f: a test asserting `import "../lib/${lib}.js"` made the
    // integration check flag a "missing local module" and forced a join hack.
    const specs = extractRelativeImportSpecifiers(`
      assert.ok(source.includes(\`import "../lib/\${lib}.js"\`), "libs imported");
      import real from "./real.js";
      const dyn = await import(\`./generated/\${name}.js\`);
    `);
    expect(specs).toEqual(["./real.js"]);
  });

  it("finds missing side-effect imports that named-only parsers miss", async () => {
    const root = await makeTempDir("mokun-ref-cohere-");
    await mkdir(path.join(root, "js"), { recursive: true });
    const content = `import "./data.js";\n`;
    await writeFile(path.join(root, "js/main.js"), content, "utf8");
    try {
      const missing = await findMissingRelativeImports(root, "js/main.js", content);
      expect(missing).toEqual([
        expect.objectContaining({
          importer: "js/main.js",
          specifier: "./data.js"
        })
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("resolves existing relative modules", async () => {
    const root = await makeTempDir("mokun-ref-ok-");
    await mkdir(path.join(root, "js"), { recursive: true });
    await writeFile(path.join(root, "js/data.js"), "export const x = 1;\n", "utf8");
    try {
      const missing = await findMissingRelativeImports(
        root,
        "js/main.js",
        `import { x } from "./data.js";\n`
      );
      expect(missing).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("takes the page's own folder as the site root where only it holds the file", async () => {
    const root = await makeTempDir("mokun-ref-root-");
    await mkdir(path.join(root, "public"));
    await writeFile(path.join(root, "public/style.css"), "", "utf8");
    const htmlDir = path.join(root, "public");
    expect(resolveHtmlLocalRef("/style.css", htmlDir, root)).toBe("public/style.css");
    expect(resolveHtmlLocalRef("/missing.css", htmlDir, root)).toBe("missing.css");
  });

  it("resolves site-root HTML script src against the workspace, not the OS root", () => {
    const root = "/Users/demo/omnitool";
    const htmlDir = path.join(root, "nested");
    expect(resolveHtmlLocalRef("/js/app.js", htmlDir, root)).toBe("js/app.js");
    expect(resolveHtmlLocalRef("js/deep-clone.js", htmlDir, root)).toBe("nested/js/deep-clone.js");
    expect(resolveHtmlLocalRef("../../../../js/app.js", htmlDir, root)).toBeNull();
    expect(resolveHtmlLocalRef("https://cdn.example/app.js", htmlDir, root)).toBeNull();
  });
});
