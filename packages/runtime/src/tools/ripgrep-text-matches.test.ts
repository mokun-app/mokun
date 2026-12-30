import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { findTextMatches } from "./ripgrep-text-matches.js";

let root = "";

function file(rel: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), content);
}

const marked = (match: { text: string; ranges: Array<[number, number]> }) =>
  match.ranges.map(([start, end]) => match.text.slice(start, end));

beforeEach(() => {
  root = makeTempDirSync("mokun-text-search-");
});

describe("findTextMatches", () => {
  it("groups the matching lines by file and marks the match", async () => {
    file("src/tint.ts", "export const a = 1;\n    return mixTint(base, mixTint(a));\n");
    file("src/legend.ts", 'import { mixTint } from "./tint";\n');
    file("README.md", "Nothing here\n");

    const found = await findTextMatches(root, "mixtint", { limit: 50 });

    expect(found.files.map((entry) => entry.path)).toEqual(["src/legend.ts", "src/tint.ts"]);
    const [line] = found.files[1]!.matches;
    expect(line).toMatchObject({ line: 2, text: "return mixTint(base, mixTint(a));" });
    expect(marked(line!)).toEqual(["mixTint", "mixTint"]);
    expect(found).toMatchObject({ matchCount: 2, truncated: false });
  });

  it("marks the right characters behind text of more than one byte", async () => {
    file("notes.txt", "Größe 📐 der Übersicht: breit\n");
    const found = await findTextMatches(root, "breit", { limit: 5 });
    expect(marked(found.files[0]!.matches[0]!)).toEqual(["breit"]);
  });

  it("takes the query as typed, not as a pattern", async () => {
    file("a.ts", "call(a[0]);\ncalla0;\n");
    const found = await findTextMatches(root, "(a[0])", { limit: 5 });
    expect(found.files[0]!.matches.map((match) => match.line)).toEqual([1]);
  });

  it("cuts a long line around its match", async () => {
    file("data.txt", `${"x".repeat(5000)}needle${"y".repeat(5000)}\n`);
    const [match] = (await findTextMatches(root, "needle", { limit: 5 })).files[0]!.matches;
    expect(match!.text.length).toBeLessThan(300);
    expect(marked(match!)).toEqual(["needle"]);
  });

  it("starts a line shortly before a match that stands far in", async () => {
    file("tint.ts", `  const shade = blend(base, overlay, 0.35) + needle(1);\n`);
    const [match] = (await findTextMatches(root, "needle", { limit: 5 })).files[0]!.matches;
    expect(match!.ranges[0]![0]).toBeLessThan(20);
    expect(match!.text.endsWith("needle(1);")).toBe(true);
    expect(marked(match!)).toEqual(["needle"]);
  });

  it("leaves out credentials, dependencies and build output", async () => {
    file(".env", "TOKEN=needle\n");
    file("node_modules/pkg/index.js", "needle\n");
    file("dist/app.js", "needle\n");
    file(".github/workflows/ci.yml", "name: needle\n");
    const found = await findTextMatches(root, "needle", { limit: 5 });
    expect(found.files.map((entry) => entry.path)).toEqual([".github/workflows/ci.yml"]);
  });

  it("says that more lines match than it lists", async () => {
    file("many.txt", "needle\n".repeat(30));
    const found = await findTextMatches(root, "needle", { limit: 10 });
    expect(found).toMatchObject({ matchCount: 10, truncated: true });
  });

  it("finds nothing without an error for a missing text or a blank query", async () => {
    file("a.txt", "text\n");
    const nothing = { files: [], matchCount: 0, truncated: false };
    expect(await findTextMatches(root, "absent", { limit: 5 })).toEqual(nothing);
    expect(await findTextMatches(root, "  ", { limit: 5 })).toEqual(nothing);
  });
});
