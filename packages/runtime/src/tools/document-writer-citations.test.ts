import { describe, expect, it } from "vitest";

import {
  collapseFakeTocBlocks,
  expandDocxGeneratedBlocks,
  formatBibliographyEntry,
  formatInTextCitation,
  parseCitationStyle
} from "./document-writer-citations.js";
import { buildDocx } from "./document-writer.js";
import type { DocumentBlock } from "./document-writer-types.js";
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";

async function unzipEntry(buffer: Buffer, entry: string): Promise<string> {
  const dir = await makeTempDir("mokun-cite-");
  const file = path.join(dir, "doc.zip");
  await writeFile(file, buffer);
  return execFileSync("unzip", ["-p", file, entry], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024
  });
}

describe("citation styles", () => {
  it("parses aliases and formats APA / DIN", () => {
    expect(parseCitationStyle("DIN 1505")).toBe("din1505");
    expect(parseCitationStyle("APA")).toBe("apa");
    const cite = {
      id: "s1",
      author: "Müller",
      year: "2020",
      title: "Harnesses",
      source: "Journal"
    };
    expect(formatInTextCitation("apa", cite)).toBe("(Müller, 2020)");
    expect(formatBibliographyEntry("din1505", cite)).toContain("Müller:");
  });
});

describe("expandDocxGeneratedBlocks", () => {
  it("builds figure list, bibliography, index, and resolves xref text", () => {
    const expanded = expandDocxGeneratedBlocks({
      citationStyle: "apa",
      blocks: [
        { heading: "Method", id: "method" },
        {
          image: { src: "a.png", caption: "Pipeline overview" },
          indexEntry: "pipeline"
        },
        { citation: { id: "smith", author: "Smith", year: "2019", title: "Notes" } },
        { xref: { target: "method", kind: "heading" } },
        { figureList: true },
        { bibliography: true },
        { index: true }
      ]
    });
    const headings = expanded.blocks.map((block) => block.heading).filter(Boolean);
    expect(headings).toContain("List of Figures");
    expect(headings).toContain("Bibliography");
    expect(headings).toContain("Index");
    expect(
      expanded.blocks.some((block) => block.bullets?.some((item) => item.includes("Figure 1")))
    ).toBe(true);
    expect(
      expanded.blocks.some((block) => block.bullets?.some((item) => item.includes("Smith")))
    ).toBe(true);
    expect(
      expanded.blocks.some(
        (block) => block.paragraph === "Method" || block.runs?.[0]?.text === "Method"
      )
    ).toBe(true);
  });
});

describe("heading bookmarks", () => {
  it("gives headings of any script distinct, readable bookmark ids", () => {
    const headings = ["Methode", "Метод исследования", "研究方法", "منهج البحث", "★★"];
    const expanded = expandDocxGeneratedBlocks({
      blocks: headings.map((heading) => ({ heading }))
    });
    const ids = expanded.blocks.map((block) => block.id);
    expect(new Set(ids).size).toBe(headings.length);
    expect(ids).toContain("h-研究方法");
    expect(ids).toContain("h-метод-исследования");
    expect(ids.every((id) => id !== "h-")).toBe(true);
  });
});

describe("collapseFakeTocBlocks", () => {
  it("collapses outline lines that repeat later headings and reports it", () => {
    const { blocks, dropped } = collapseFakeTocBlocks([
      { heading: "Inhaltsverzeichnis", level: 1 },
      { paragraph: "1. Einleitung", numbered: true },
      { paragraph: "2. Analyse", numbered: true },
      { pageBreak: true },
      { heading: "1. Einleitung", level: 1 },
      { heading: "Analyse", level: 1 }
    ]);
    expect(blocks.filter((block) => block.toc).length).toBe(1);
    expect(blocks[1]?.toc).toEqual({ depth: 3 });
    expect(blocks.some((block) => block.paragraph === "2. Analyse")).toBe(false);
    expect(dropped).toHaveLength(1);
  });

  it("collapses lines with page-number leaders and any-language labels", () => {
    const { blocks, dropped } = collapseFakeTocBlocks([
      { heading: "Spis tresci", level: 1 },
      { paragraph: "Wstep ........ 3" },
      { paragraph: "Wyniki ........ 7" },
      { heading: "Rozdzial", level: 1 }
    ]);
    expect(blocks.map((block) => block.toc ?? block.heading)).toEqual([
      "Spis tresci",
      { depth: 3 },
      "Rozdzial"
    ]);
    expect(dropped).toHaveLength(1);
  });

  it("keeps a numbered package list under a Contents heading", () => {
    const input: DocumentBlock[] = [
      { heading: "Contents", level: 1 },
      { paragraph: "1. Charger", numbered: true },
      { paragraph: "2. Cable", numbered: true }
    ];
    const { blocks, dropped } = collapseFakeTocBlocks(input);
    expect(blocks).toEqual(input);
    expect(dropped).toEqual([]);
  });

  it("keeps an explicit toc block and drops the typed duplicate", () => {
    const { blocks } = collapseFakeTocBlocks([
      { toc: { depth: 2 } },
      { paragraph: "Einleitung ..... 1" },
      { paragraph: "Fazit ..... 4" },
      { heading: "Einleitung", level: 1 }
    ]);
    expect(blocks.filter((block) => block.toc).length).toBe(1);
    expect(blocks[0]?.toc).toEqual({ depth: 2 });
    expect(blocks).toHaveLength(2);
  });
});

describe("buildDocx citations", () => {
  it("writes bibliography text into the document xml", async () => {
    const buffer = await buildDocx({
      citationStyle: "apa",
      blocks: [
        { heading: "Intro" },
        { citation: { id: "a1", author: "Ada", year: "2024", title: "On Tools" } },
        { bibliography: true }
      ]
    });
    const xml = await unzipEntry(buffer, "word/document.xml");
    expect(xml).toContain("Bibliography");
    expect(xml).toContain("Ada");
    expect(xml).toContain("On Tools");
  });
});
