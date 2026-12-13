import { describe, expect, it } from "vitest";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { resolveFsSearchScope } from "./fs-search-scope.js";
import { astGrepSearch } from "./ast-grep.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("resolveFsSearchScope", () => {
  it("keeps directories and scopes files to parent + basename", async () => {
    const dir = await makeTempDir("mokun-fs-scope-");
    const file = path.join(dir, "app.py");
    await writeFile(file, "def foo():\n  pass\n", "utf8");
    try {
      expect(await resolveFsSearchScope(dir)).toEqual({
        ok: true,
        cwd: dir,
        targets: ["."]
      });
      expect(await resolveFsSearchScope(file)).toEqual({
        ok: true,
        cwd: dir,
        targets: ["app.py"]
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("astGrepSearch file scope", () => {
  it("does not ENOTDIR when path is a file", async () => {
    const dir = await makeTempDir("mokun-sg-file-");
    const file = path.join(dir, "app.ts");
    await writeFile(file, "console.log(1);\n", "utf8");
    try {
      const result = await astGrepSearch(file, "console.log($$$)", { lang: "ts" });
      if (!result.ok) {
        expect(result.error).not.toMatch(/ENOTDIR/i);
        expect(result.error).toMatch(/ast-grep is not installed|ast-grep:/);
        return;
      }
      expect(result.matches.length).toBeGreaterThanOrEqual(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
