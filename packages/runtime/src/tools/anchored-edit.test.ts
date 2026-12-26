import { afterEach, describe, expect, it } from "vitest";
import { chmod, lstat, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { resolveAnchorTarget } from "./anchored-edit-resolve.js";
import {
  applyAnchoredEditsBatch,
  applyAnchoredEditsToFile,
  type AnchoredEdit
} from "./anchored-edit.js";
import { AnchorStateManager } from "../workspace/anchor-state-manager.js";
import { hashLinesStateful } from "../workspace/anchor-state-manager.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("resolveAnchorTarget (local-model tolerance)", () => {
  const lines = [
    "<!DOCTYPE html>",
    '<canvas id="game-canvas" width="640" height="480"></canvas>',
    "</html>"
  ];
  const hashes = ["Manual", "Straight", "Center"];

  it("accepts canonical Word§exact content", () => {
    const exact = resolveAnchorTarget(
      "anchor",
      'Straight§<canvas id="game-canvas" width="640" height="480"></canvas>',
      hashes,
      lines
    );
    expect(exact.index).toBe(1);
    expect(exact.error).toBeUndefined();
  });

  it("accepts Word alone when the word exists", () => {
    const r = resolveAnchorTarget("anchor", "Straight", hashes, lines);
    expect(r.index).toBe(1);
    expect(r.error).toBeUndefined();
  });

  it("accepts bare unique line content without Word§", () => {
    const r = resolveAnchorTarget(
      "anchor",
      '<canvas id="game-canvas" width="640" height="480"></canvas>',
      hashes,
      lines
    );
    expect(r.index).toBe(1);
    expect(r.normalization).toMatch(/unique line content/i);
  });

  it("accepts invented lowercase word§content via unique content", () => {
    const r = resolveAnchorTarget(
      "anchor",
      'canvas§<canvas id="game-canvas" width="640" height="480"></canvas>',
      hashes,
      lines
    );
    expect(r.index).toBe(1);
    expect(r.normalization).toMatch(/unique line content/i);
  });

  it("recovers when Word§ points at the wrong line but content is unique", () => {
    const fileLines = [
      "/**",
      " * Jump Run Magucken - Main Game Controller",
      " */",
      "",
      "// ===== INPUT SYSTEM =====",
      "const Input = {"
    ];
    const fileHashes = ["Syntax", "Distribution", "Overflow", "Snapshot", "Disease", "Virgin"];
    const r = resolveAnchorTarget(
      "anchor",
      "Distribution§// ===== INPUT SYSTEM =====",
      fileHashes,
      fileLines
    );
    expect(r.index).toBe(4);
    expect(r.normalization).toMatch(/different line|unique line content/i);
  });

  it("fails content mismatch when content is not uniquely found", () => {
    const r = resolveAnchorTarget(
      "anchor",
      "Straight§this line does not exist anywhere",
      hashes,
      lines
    );
    expect(r.index).toBe(-1);
    expect(r.error).toMatch(/content mismatch/i);
  });

  it("names the missing line text and shows a real Tag§line example when the anchor is a bare placeholder tag", () => {
    const r = resolveAnchorTarget("anchor", "Word§Difference", hashes, lines);
    expect(r.index).toBe(-1);
    expect(r.error).toContain("must include the line text");
    expect(r.error).toContain("e.g. Manual§<!DOCTYPE html>");
    expect(r.error).toContain("placeholder");
  });

  it("says the line text is missing when only an unknown tag is given", () => {
    const r = resolveAnchorTarget("anchor", "Whisper", hashes, lines);
    expect(r.error).toContain("the source line text is missing");
  });
});

describe("applyAnchoredEditsToFile local-model cases", () => {
  let dir: string;

  afterEach(async () => {
    AnchorStateManager.reset();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("replaces a line from bare content without end_anchor", async () => {
    dir = await makeTempDir("mokun-anchored-");
    const file = path.join(dir, "index.html");
    await writeFile(
      file,
      `<!DOCTYPE html>\n<canvas id="game-canvas" width="640" height="480"></canvas>\n</html>\n`,
      "utf8"
    );

    const result = await applyAnchoredEditsToFile(file, "index.html", [
      {
        anchor: '<canvas id="game-canvas" width="640" height="480"></canvas>',
        text: '<canvas id="game-canvas" width="800" height="480"></canvas>'
      }
    ]);

    expect(result.success).toBe(true);
    expect(result.normalizations?.some((n) => /end_anchor defaulted/i.test(n))).toBe(true);
    const out = await readFile(file, "utf8");
    expect(out).toContain('width="800"');
    expect(out).not.toContain('width="640"');
  });

  it("applies replace when Word§ content was paired with the wrong dictionary word", async () => {
    dir = await makeTempDir("mokun-anchored-");
    const file = path.join(dir, "main.js");
    const source = [
      "/**",
      " * Game",
      " */",
      "",
      "// ===== INPUT SYSTEM =====",
      "const Input = {",
      "    keys: {},",
      "};",
      "const Game = {};",
      ""
    ].join("\n");
    await writeFile(file, source, "utf8");

    const anchored = hashLinesStateful(file, source, "task-mix");
    const inputHeader = anchored
      .split("\n")
      .find((l) => l.includes("// ===== INPUT SYSTEM ====="))!;
    const wrongWord = anchored.split("\n")[1]!.split("§")[0]!; // comment line's word
    const mixed = `${wrongWord}§// ===== INPUT SYSTEM =====`;
    expect(mixed).not.toBe(inputHeader);

    const result = await applyAnchoredEditsToFile(
      file,
      "main.js",
      [
        {
          edit_type: "replace",
          anchor: mixed,
          end_anchor: "const Input = {",
          text: "// Input from engine\n"
        }
      ],
      "task-mix"
    );

    expect(result.success).toBe(true);
    expect(result.normalizations?.length).toBeGreaterThan(0);
    const out = await readFile(file, "utf8");
    expect(out).toContain("// Input from engine");
    expect(out).not.toContain("// ===== INPUT SYSTEM =====");
  });

  it("still applies canonical Word§..Word§ replace (regression)", async () => {
    dir = await makeTempDir("mokun-anchored-");
    const file = path.join(dir, "sample.ts");
    await writeFile(file, "const a = 1;\nconst b = 2;\n", "utf8");
    const anchored = hashLinesStateful(file, "const a = 1;\nconst b = 2;\n", "task-1");
    const [anchorLine, endLine] = anchored.split("\n");

    const result = await applyAnchoredEditsToFile(
      file,
      "sample.ts",
      [
        {
          edit_type: "replace",
          anchor: anchorLine!,
          end_anchor: endLine!,
          text: "const a = 10;\nconst b = 20;"
        }
      ],
      "task-1"
    );

    expect(result.success).toBe(true);
    expect((await readFile(file, "utf8")).trimEnd()).toBe("const a = 10;\nconst b = 20;");
  });
});

describe("applyAnchoredEditsBatch", () => {
  afterEach(() => AnchorStateManager.reset());

  it("reports a bad second file next to the first one it wrote", async () => {
    const root = await makeTempDir("mokun-anchored-batch-");
    await writeFile(path.join(root, "a.txt"), "alpha\nbeta\n", "utf8");
    await writeFile(path.join(root, "b.txt"), "gamma\n", "utf8");
    const resolve = (rel: string): string => {
      if (rel === "outside.txt") throw new Error("Path escapes workspace sandbox");
      return path.join(root, rel);
    };
    const edit = { anchor: "alpha", text: "omega" };

    const results = await applyAnchoredEditsBatch(
      [
        { path: "a.txt", edits: [edit] },
        { path: "outside.txt", edits: [edit] },
        { path: "b.txt", edits: { anchor: "gamma" } as unknown as AnchoredEdit[] },
        { path: "b.txt", edits: [null as unknown as AnchoredEdit] }
      ],
      resolve
    );

    expect(results.map((r) => r.success)).toEqual([true, false, false, false]);
    expect(results[1]?.error).toContain("escapes workspace sandbox");
    expect(await readFile(path.join(root, "a.txt"), "utf8")).toBe("omega\nbeta\n");
    expect(await readFile(path.join(root, "b.txt"), "utf8")).toBe("gamma\n");
  });

  it("replaces the file in one step and keeps a link pointing at its target", async () => {
    const root = await makeTempDir("mokun-anchored-atomic-");
    const target = path.join(root, "a.txt");
    const link = path.join(root, "link.txt");
    await writeFile(target, "alpha\n", "utf8");
    await symlink(target, link);
    const before = (await stat(target)).ino;

    const result = await applyAnchoredEditsToFile(link, "link.txt", [
      { anchor: "alpha", text: "omega" }
    ]);

    expect(result.success).toBe(true);
    expect((await lstat(link)).isSymbolicLink()).toBe(true);
    expect(await readFile(target, "utf8")).toBe("omega\n");
    expect((await stat(target)).ino).not.toBe(before);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "leaves a read-only file alone",
    async () => {
      const root = await makeTempDir("mokun-anchored-readonly-");
      const target = path.join(root, "a.txt");
      await writeFile(target, "alpha\n", "utf8");
      await chmod(target, 0o444);

      const result = await applyAnchoredEditsToFile(target, "a.txt", [
        { anchor: "alpha", text: "omega" }
      ]);

      expect(result.success).toBe(false);
      expect(await readFile(target, "utf8")).toBe("alpha\n");
    }
  );
});
