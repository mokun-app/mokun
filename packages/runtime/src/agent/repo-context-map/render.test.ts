import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  estimateMapTokens,
  formatRepoContextMapPrompt,
  renderRepoContextMapText,
  repoContextMapHeaderTokens
} from "./render.js";
import type { RankedFileEntry } from "./types.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("repo-context-map render (M5)", () => {
  let tmp: string;

  afterEach(async () => {
    if (tmp) await rm(tmp, { recursive: true, force: true });
  });

  it("prefers signature tags over body dumps when symbols are ranked", async () => {
    tmp = await makeTempDir("mokun-repo-map-");
    const rel = "src/auth.ts";
    await mkdir(path.join(tmp, "src"), { recursive: true });
    await writeFile(
      path.join(tmp, rel),
      [
        "import { x } from './x';",
        "",
        "export function login(user: string): boolean {",
        "  // lots of body that must not flood the map",
        "  const a = 1;",
        "  const b = 2;",
        "  const c = 3;",
        "  return a + b + c > 0;",
        "}",
        "",
        "export class Session {",
        "  constructor() {}",
        "  refresh() { return true; }",
        "}"
      ].join("\n"),
      "utf8"
    );

    const ranked: RankedFileEntry[] = [
      {
        relPath: rel,
        fileRank: 1,
        symbols: [
          { relPath: rel, name: "login", line: 2, rank: 10 },
          { relPath: rel, name: "Session", line: 10, rank: 8 }
        ]
      }
    ];

    const text = await renderRepoContextMapText(tmp, ranked, 2_000);
    expect(text).toContain("src/auth.ts:");
    expect(text).toContain("login:");
    expect(text).toContain("Session:");
    expect(text).not.toContain("lots of body that must not flood");
    expect(estimateMapTokens(text)).toBeLessThanOrEqual(2_000);
  });

  it("marks a file over the read cap and a link out of the workspace, keeping index symbols", async () => {
    tmp = await makeTempDir("mokun-repo-map-");
    const outside = await makeTempDir("mokun-repo-map-outside-");
    try {
      await writeFile(path.join(tmp, "big.ts"), "x".repeat(2 * 1024 * 1024 + 1), "utf8");
      await writeFile(path.join(outside, "pkg.ts"), "export const shared = 1;\n", "utf8");
      await symlink(path.join(outside, "pkg.ts"), path.join(tmp, "linked.ts"));
      const entry = (relPath: string, name: string): RankedFileEntry => ({
        relPath,
        fileRank: 1,
        symbols: [{ relPath, name, line: 1, rank: 1 }]
      });
      const text = await renderRepoContextMapText(
        tmp,
        [entry("big.ts", "bigEntry"), entry("linked.ts", "sharedEntry")],
        2_000
      );
      expect(text).toContain("big.ts:\n  bigEntry\n(too large)");
      expect(text).toContain("linked.ts:\n  sharedEntry\n(file unreadable)");
      expect(text).not.toContain("export const shared");
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("respects the token budget by dropping lower-ranked files", async () => {
    tmp = await makeTempDir("mokun-repo-map-");
    const files: RankedFileEntry[] = [];
    for (let i = 0; i < 20; i++) {
      const rel = `f${i}.ts`;
      await writeFile(
        path.join(tmp, rel),
        `export function fn${i}() {\n  return ${i};\n}\n`,
        "utf8"
      );
      files.push({
        relPath: rel,
        fileRank: 20 - i,
        symbols: [{ relPath: rel, name: `fn${i}`, line: 0, rank: 20 - i }]
      });
    }

    const tiny = await renderRepoContextMapText(tmp, files, 80);
    expect(estimateMapTokens(tiny)).toBeLessThanOrEqual(80);
    expect(tiny.split("\n").filter((l) => l.endsWith(":")).length).toBeLessThan(20);
  });

  it("returns empty when source has nothing to render", async () => {
    tmp = await makeTempDir("mokun-repo-map-");
    const text = await renderRepoContextMapText(tmp, [], 500);
    expect(text).toBe("");
  });

  it("sizes header tokens so the full prompt budget stays honest", () => {
    const header = repoContextMapHeaderTokens("codegraph");
    expect(header).toBeGreaterThan(20);
    const prompt = formatRepoContextMapPrompt(
      "src/a.ts:\n  foo: export function foo()",
      "codegraph"
    );
    expect(estimateMapTokens(prompt)).toBeGreaterThan(header);
  });
});
