import { writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  chunkForKind,
  chunkSourceByDefinitionsSteps,
  chunkTitle,
  definitionLabel
} from "./project-knowledge-chunking.js";
import { makeTempDir } from "@mokun/core/test-support";
import { CooperativeSlice, runSteps } from "../utils/cooperative-slice.js";

const chunkSourceByDefinitions = (
  source: string,
  definitions: Array<{ lineIndex: number; text: string }>
) => runSteps(chunkSourceByDefinitionsSteps(source, definitions));

describe("definitionLabel", () => {
  it("pulls the declared name out of common definition lines", () => {
    expect(definitionLabel("export function resolveBudget(input: number) {")).toBe("resolveBudget");
    expect(definitionLabel("class ContextWindowCache {")).toBe("ContextWindowCache");
    expect(definitionLabel("def compute_ratio(self, value):")).toBe("compute_ratio");
    expect(definitionLabel("  async fetchContextWindow(baseUrl: string) {")).toBe(
      "fetchContextWindow"
    );
    expect(definitionLabel("func applyCeiling(_ tokens: Int) -> Int {")).toBe("applyCeiling");
  });

  it("returns undefined when there is no usable identifier", () => {
    expect(definitionLabel("")).toBeUndefined();
    expect(definitionLabel("   ")).toBeUndefined();
    expect(definitionLabel("// just a comment")).toBeUndefined();
  });
});

describe("chunkSourceByDefinitions", () => {
  const source = [
    'import { a } from "./a.js";',
    'import { b } from "./b.js";',
    "",
    "export function first() {",
    "  return 1;",
    "}",
    "",
    "export function second() {",
    "  return 2;",
    "}"
  ].join("\n");

  it("splits at symbol boundaries so a chunk is one symbol", () => {
    const { chunks } = chunkSourceByDefinitions(source, [
      { lineIndex: 3, text: "export function first() {" },
      { lineIndex: 7, text: "export function second() {" }
    ]);

    expect(chunks).toHaveLength(3);
    expect(chunks[1]?.text).toContain("function first");
    expect(chunks[1]?.text).not.toContain("function second");
    expect(chunks[2]?.text).toContain("function second");
  });

  it("keeps the pre-definition preamble as its own chunk", () => {
    const { chunks } = chunkSourceByDefinitions(source, [
      { lineIndex: 3, text: "export function first() {" }
    ]);

    expect(chunks[0]?.text).toContain("import { a }");
    expect(chunks[0]?.heading).toBeUndefined();
  });

  it("labels chunks with the symbol name", () => {
    const { chunks } = chunkSourceByDefinitions(source, [
      { lineIndex: 3, text: "export function first() {" },
      { lineIndex: 7, text: "export function second() {" }
    ]);

    expect(chunks[1]?.heading).toBe("first");
    expect(chunks[2]?.heading).toBe("second");
  });

  it("ignores definition lines outside the file", () => {
    const { chunks } = chunkSourceByDefinitions("one\ntwo\n", [
      { lineIndex: 99, text: "nonsense" }
    ]);
    expect(chunks).toHaveLength(1);
  });

  it("returns nothing for empty source", () => {
    expect(chunkSourceByDefinitions("", []).chunks).toEqual([]);
  });
});

describe("chunkTitle", () => {
  it("appends the symbol so FTS and the reranker can see it", () => {
    expect(chunkTitle("src/app.ts", { text: "…", heading: "resolveBudget" })).toBe(
      "src/app.ts › resolveBudget"
    );
  });

  it("leaves prose chunks untouched", () => {
    expect(chunkTitle("notes.md", { text: "…" })).toBe("notes.md");
  });
});

describe("chunkForKind", () => {
  it("uses paragraph chunking for documents", async () => {
    const { chunks } = await chunkForKind(
      "document",
      "notes.md",
      "Para one.\n\nPara two.",
      new CooperativeSlice()
    );
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((chunk) => chunk.heading === undefined)).toBe(true);
  });

  it("chunks real source at symbol boundaries", async () => {
    const dir = await makeTempDir("mokun-chunk-");
    const file = path.join(dir, "sample.ts");
    const source = [
      'import { helper } from "./helper.js";',
      "",
      "export function alpha(): number {",
      "  return helper(1);",
      "}",
      "",
      "export function beta(): number {",
      "  return helper(2);",
      "}"
    ].join("\n");
    await writeFile(file, source, "utf8");

    const { chunks } = await chunkForKind("code", file, source, new CooperativeSlice());

    const headings = chunks.map((chunk) => chunk.heading).filter(Boolean);
    expect(headings).toContain("alpha");
    expect(headings).toContain("beta");
  });

  it.each([".mts", ".cts"])("chunks %s source at symbol boundaries", async (ext) => {
    const dir = await makeTempDir("mokun-chunk-");
    const file = path.join(dir, `sample${ext}`);
    const source = [
      "export function alpha(): number {",
      "  return 1;",
      "}",
      "",
      "export function beta(): number {",
      "  return 2;",
      "}"
    ].join("\n");
    await writeFile(file, source, "utf8");

    const { chunks } = await chunkForKind("code", file, source, new CooperativeSlice());
    expect(chunks.map((chunk) => chunk.heading)).toEqual(expect.arrayContaining(["alpha", "beta"]));
  });

  it("degrades to prose chunking for a language without a parser", async () => {
    const dir = await makeTempDir("mokun-chunk-");
    const file = path.join(dir, "script.unknownlang");
    const source = "line one\n\nline two";
    await writeFile(file, source, "utf8");

    const { chunks } = await chunkForKind("code", file, source, new CooperativeSlice());
    expect(chunks.length).toBeGreaterThan(0);
  });
});
