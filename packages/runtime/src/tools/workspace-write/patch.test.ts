import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { extractWritePathsFromArgs } from "../tool-effects.js";
import { applyWorkspacePatch } from "./patch.js";
import { parseWorkspacePatch } from "./patch-parse.js";
import { makeTempDir } from "@mokun/core/test-support";

async function rootWith(files: Record<string, string>): Promise<string> {
  const root = await makeTempDir("mokun-patch-");
  for (const [name, content] of Object.entries(files)) {
    await writeFile(path.join(root, name), content, "utf8");
  }
  return root;
}

describe("workspace_replace patch transaction", () => {
  it("parses and atomically applies add, update, delete, and move operations", async () => {
    const root = await rootWith({
      "app.ts": "const value = 1;\n",
      "remove.ts": "remove me\n",
      "old.ts": "export const moved = true;\n"
    });
    const patch = [
      "*** Begin Patch",
      "*** Update File: app.ts",
      "@@",
      "-const value = 1;",
      "+const value = 2;",
      "*** Add File: nested/added.ts",
      "+export const added = true;",
      "*** Delete File: remove.ts",
      "*** Update File: old.ts",
      "*** Move to: moved.ts",
      "@@",
      " export const moved = true;",
      "*** End Patch"
    ].join("\n");

    const result = await applyWorkspacePatch(patch, { workspaceRoot: root });

    expect(result.writtenPaths.sort()).toEqual(
      ["nested/added.ts", "app.ts", "moved.ts", "old.ts", "remove.ts"].sort()
    );
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("const value = 2;\n");
    await expect(readFile(path.join(root, "nested/added.ts"), "utf8")).resolves.toContain(
      "added = true"
    );
    await expect(readFile(path.join(root, "moved.ts"), "utf8")).resolves.toContain("moved = true");
    await expect(readFile(path.join(root, "old.ts"), "utf8")).rejects.toThrow();
    await expect(readFile(path.join(root, "remove.ts"), "utf8")).rejects.toThrow();
  });

  it("leaves every file unchanged when a late hunk misses", async () => {
    const root = await rootWith({ "a.ts": "const a = 1;\n", "b.ts": "const b = 2;\n" });
    const patch = [
      "*** Begin Patch",
      "*** Update File: a.ts",
      "@@",
      "-const a = 1;",
      "+const a = 10;",
      "*** Update File: b.ts",
      "@@",
      "-missing",
      "+const b = 20;",
      "*** End Patch"
    ].join("\n");

    await expect(applyWorkspacePatch(patch, { workspaceRoot: root })).rejects.toThrow(
      /failed_hunk/
    );
    await expect(readFile(path.join(root, "a.ts"), "utf8")).resolves.toBe("const a = 1;\n");
    await expect(readFile(path.join(root, "b.ts"), "utf8")).resolves.toBe("const b = 2;\n");
  });

  it("rejects path escape and duplicate path operations before mutation", async () => {
    const root = await rootWith({ "a.ts": "a\n" });
    const escape = "*** Begin Patch\n*** Add File: ../escape.ts\n+x\n*** End Patch";
    await expect(applyWorkspacePatch(escape, { workspaceRoot: root })).rejects.toThrow(
      /escapes workspace sandbox/
    );

    const duplicate = [
      "*** Begin Patch",
      "*** Delete File: a.ts",
      "*** Add File: a.ts",
      "+replacement",
      "*** End Patch"
    ].join("\n");
    await expect(applyWorkspacePatch(duplicate, { workspaceRoot: root })).rejects.toThrow(
      /duplicate or conflicting paths/
    );
    await expect(readFile(path.join(root, "a.ts"), "utf8")).resolves.toBe("a\n");
  });

  it("rejects one file named under two spellings without hanging or leaving a lock", async () => {
    const root = await rootWith({ "a.ts": "a\n" });
    const aliased = [
      "*** Begin Patch",
      "*** Update File: a.ts",
      "@@",
      "-a",
      "+b",
      "*** Update File: ./a.ts",
      "@@",
      "-a",
      "+c",
      "*** End Patch"
    ].join("\n");
    const outcome = await Promise.race([
      applyWorkspacePatch(aliased, { workspaceRoot: root }).then(
        () => "applied",
        (error: Error) => error.message
      ),
      new Promise<string>((resolve) => setTimeout(() => resolve("hung"), 1500))
    ]);
    expect(outcome).toMatch(/duplicate or conflicting paths/);

    const single = ["*** Begin Patch", "*** Update File: a.ts", "@@", "-a", "+z", "*** End Patch"];
    await expect(
      Promise.race([
        applyWorkspacePatch(single.join("\n"), { workspaceRoot: root }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("lock leaked")), 1500))
      ])
    ).resolves.toMatchObject({ writtenPaths: ["a.ts"] });
  });

  it("accepts CRLF envelopes and exposes every checkpoint path", () => {
    const raw = [
      "*** Begin Patch",
      "*** Update File: old.ts",
      "*** Move to: new.ts",
      "@@",
      "-old",
      "+new",
      "*** Add File: add.ts",
      "+added",
      "*** End Patch",
      ""
    ].join("\r\n");
    expect(parseWorkspacePatch(raw).operations).toHaveLength(2);
    expect(extractWritePathsFromArgs("workspace_replace", { patch: raw })).toEqual([
      "old.ts",
      "new.ts",
      "add.ts"
    ]);
  });
});

describe("workspace_replace patch write checks", () => {
  it("reports a JSON file the hunks break, as a plain replace does", async () => {
    const root = await rootWith({ "data.json": '{\n  "a": 1,\n  "b": 2\n}\n' });
    const patch = [
      "*** Begin Patch",
      "*** Update File: data.json",
      "@@",
      '-  "b": 2',
      '+  "b": [2',
      "*** End Patch"
    ].join("\n");

    const result = await applyWorkspacePatch(patch, { workspaceRoot: root });

    expect(result.warning ?? result.stored_differs?.join()).toMatch(/data\.json/);
  });

  it("ends an added file with a newline", async () => {
    const root = await rootWith({});
    const patch = [
      "*** Begin Patch",
      "*** Add File: note.txt",
      "+first",
      "+second",
      "*** End Patch"
    ].join("\n");

    await applyWorkspacePatch(patch, { workspaceRoot: root });

    await expect(readFile(path.join(root, "note.txt"), "utf8")).resolves.toBe("first\nsecond\n");
  });
});
