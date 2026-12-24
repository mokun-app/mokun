import { mkdir, stat, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { generatePresentation } from "./presentation-generator.js";
import { makeTempDir } from "@mokun/core/test-support";

async function tmpRoot(): Promise<string> {
  return await makeTempDir("mokun-pptx-");
}

function unzipEntry(file: string, entry: string): string {
  return execFileSync("unzip", ["-p", file, entry], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024
  });
}

describe("generatePresentation", () => {
  it("renders a native, editable chart from the shared chart spec (Phase 7)", async () => {
    const root = await tmpRoot();
    const result = await generatePresentation(
      {
        title: "Kosten",
        slides: [
          {
            title: "Kosten je Jahr",
            chart: {
              type: "bar",
              categories: ["Lizenzen", "Hardware"],
              series: [
                { name: "2025", values: [13800, 7200] },
                { name: "2026", values: [15180, 6900] }
              ],
              unit: "€",
              source: "Lizenzen.xlsx · Kosten!A3:C5"
            }
          },
          {
            layout: "chart",
            title: "Kaputt",
            chart: { series: [{ name: "x", values: ["13.800"] }] }
          }
        ]
      } as never,
      root
    );
    const file = path.join(root, result.outputPath);
    const chartXml = unzipEntry(file, "ppt/charts/chart1.xml");
    expect(chartXml).toContain("<c:barChart>");
    expect(chartXml).toContain("Lizenzen");
    expect(chartXml).toContain("15180");
    const { extractDocumentArtifact } = await import("../document/extract-artifact.js");
    const artifact = await extractDocumentArtifact(file);
    expect(artifact.text).toContain("Lizenzen");
    expect(artifact.text).toContain("13800");
    expect(artifact.text).toContain("Source: Lizenzen.xlsx · Kosten!A3:C5");
  });

  it("renders a styled table slide with header fill and zebra rows", async () => {
    const root = await tmpRoot();
    const result = await generatePresentation(
      {
        title: "Quartalsdeck",
        theme: { accent: "#7A1F2B" },
        slides: [
          {
            layout: "table",
            title: "Umsatz nach Quartal",
            table: {
              columns: ["Quartal", "Umsatz", "Marge"],
              rows: [
                ["Q1", "1,2 M€", "31%"],
                ["Q2", "1,4 M€", "33%"],
                ["Q3", "1,1 M€", "29%"]
              ],
              zebraFill: "F7EDEE"
            }
          }
        ]
      },
      root
    );

    expect(result.slideCount).toBe(1);
    expect(result.outputPath).toBe("artifacts/presentations/Quartalsdeck.pptx");
    const abs = path.join(root, result.outputPath);
    expect((await stat(abs)).size).toBeGreaterThan(5_000);

    const xml = unzipEntry(abs, "ppt/slides/slide1.xml");
    expect(xml).toContain("<a:tbl>");
    // Header uses the (normalized) accent, zebra fill applied, content intact.
    expect(xml).toContain("7A1F2B");
    expect(xml).toContain("F7EDEE");
    expect(xml).toContain("Quartal");
    expect(xml).toContain("1,4 M€");
  });

  it("normalizes broken theme colors instead of corrupting the file", async () => {
    const root = await tmpRoot();
    const result = await generatePresentation(
      {
        title: "Broken Colors",
        theme: { accent: "not-a-color", background: "#ffffff" },
        slides: [{ layout: "title", title: "Hello" }]
      },
      root
    );
    const xml = unzipEntry(path.join(root, result.outputPath), "ppt/slides/slide1.xml");
    // Falls back to the studio accent instead of writing "NOT-A-COLOR".
    expect(xml).toContain("2B59FF");
    expect(xml).not.toContain("NOT-A-COLOR");
  });

  it("renders the three curated designs distinctly", async () => {
    const root = await tmpRoot();
    const slides = [
      { layout: "title" as const, title: "Launch", subtitle: "2026" },
      { layout: "bullets" as const, title: "Why", bullets: [{ text: "Fast" }, { text: "Local" }] }
    ];
    const render = async (themePreset: string) => {
      const result = await generatePresentation(
        { title: themePreset, themePreset, company: "Mokun", slides },
        root
      );
      return path.join(root, result.outputPath);
    };
    const studio = await render("studio");
    const midnight = await render("midnight");
    const editorial = await render("editorial");

    // Studio: cobalt orbs on the cover, Aptos type.
    const studioCover = unzipEntry(studio, "ppt/slides/slide1.xml");
    expect(studioCover).toContain('prst="ellipse"');
    expect(studioCover).toContain("2B59FF");
    expect(studioCover).toContain('typeface="Aptos"');
    // Midnight: the aurora glow is a PNG carried by the two masters, not per slide.
    const media = execFileSync("unzip", ["-Z1", midnight], { encoding: "utf8" })
      .split("\n")
      .filter((name) => /^ppt\/media\/.*\.png$/.test(name));
    expect(media.length).toBe(2);
    expect(unzipEntry(midnight, "ppt/slides/slide2.xml")).toContain("8F7CFF");
    // Editorial: serif display headlines, vermilion accent.
    const editorialCover = unzipEntry(editorial, "ppt/slides/slide1.xml");
    expect(editorialCover).toContain('typeface="Georgia"');
    expect(editorialCover).toContain("B3401F");
  });

  it("resolves retired preset names and a preset passed in the theme field", async () => {
    const root = await tmpRoot();
    // Local models sometimes put the preset name in `theme` instead of `themePreset`.
    const conflated = await generatePresentation(
      { title: "Serif", theme: "editorial", slides: [{ layout: "title", title: "Eco" }] },
      root
    );
    expect(unzipEntry(path.join(root, conflated.outputPath), "ppt/slides/slide1.xml")).toContain(
      "B3401F"
    );
    // Stored sidecars may still carry a retired name — it maps to the closest design.
    const legacy = await generatePresentation(
      {
        title: "Aurora",
        themePreset: "aurora",
        slides: [{ layout: "section", sectionNumber: "01", title: "Go" }]
      },
      root
    );
    expect(unzipEntry(path.join(root, legacy.outputPath), "ppt/slides/slide1.xml")).toContain(
      "8F7CFF"
    );
  });

  it("renders when a local model stringifies the slides array", async () => {
    const root = await tmpRoot();
    const result = await generatePresentation(
      {
        title: "Dinosaurier",
        slides: JSON.stringify([
          { layout: "title", title: "Dinosaurier" },
          {
            title: "Fakten",
            bullets: ["T-Rex hatte kräftige Kiefer", "Triceratops hatte drei Hörner"]
          }
        ])
      } as any,
      root
    );

    expect(result.slideCount).toBe(2);
    const xml = unzipEntry(path.join(root, result.outputPath), "ppt/slides/slide2.xml");
    expect(xml).toContain("T-Rex hatte kräftige Kiefer");
  });

  it("lays out hero type, card grids, accent bullets and deck-unique shape names", async () => {
    const root = await tmpRoot();
    const result = await generatePresentation(
      {
        title: "Modern",
        slides: [
          { layout: "title", title: "Ship faster", subtitle: "Local AI" },
          { layout: "section", sectionNumber: "01", title: "Why" },
          {
            layout: "bullets",
            title: "Reasons",
            bullets: [{ text: "Offline" }, { text: "Sub", level: 1 }]
          },
          {
            layout: "bullets",
            title: "Pillars",
            bullets: [{ text: "Private" }, { text: "Fast" }, { text: "Cheap" }, { text: "Open" }]
          }
        ]
      },
      root
    );
    const abs = path.join(root, result.outputPath);
    const cover = unzipEntry(abs, "ppt/slides/slide1.xml");
    // Cover title is the hero: large (≥ 54pt) and left-aligned.
    const coverSizes = [...cover.matchAll(/sz="(\d+)"/g)].map((m) => Number(m[1]));
    expect(Math.max(...coverSizes)).toBeGreaterThanOrEqual(5400);
    expect(cover).toContain('algn="l"');
    // Section divider: oversized number (150pt) on the accent field.
    expect(unzipEntry(abs, "ppt/slides/slide2.xml")).toContain('sz="15000"');
    // A single point with a sub-point stays a list; glyphs are colored with the accent.
    const list = unzipEntry(abs, "ppt/slides/slide3.xml");
    expect(list).toContain('char="&#x25A0;"');
    expect(list).toContain('char="&#x2013;"');
    expect(list).toContain('<a:buClr><a:srgbClr val="2B59FF"/></a:buClr>');
    // Four short parallel points become a numbered card grid.
    const cards = unzipEntry(abs, "ppt/slides/slide4.xml");
    expect((cards.match(/prst="roundRect"/g) ?? []).length).toBe(4);
    expect(cards).toContain("<a:t>04</a:t>");
    // pptxgenjs restarts shape names per slide; they are made deck-unique.
    expect(cards).toContain('name="Shape 4.0"');
    expect(cards).not.toContain('name="Shape 0"');
  });

  it("rejects absolute and traversal output paths", async () => {
    const root = await tmpRoot();
    await expect(
      generatePresentation(
        { title: "X", outputPath: "/tmp/evil.pptx", slides: [{ layout: "title", title: "t" }] },
        root
      )
    ).rejects.toThrow(/relative/);
    await expect(
      generatePresentation(
        { title: "X", outputPath: "../evil.pptx", slides: [{ layout: "title", title: "t" }] },
        root
      )
    ).rejects.toThrow(/relative|escape/);
  });

  it("writes artifacts/ decks under the chat session root and checkpoints that path", async () => {
    // The chat session folder is the workspace root: model path = disk path.
    const root = path.join(await tmpRoot(), "chats", "session-1");
    const written: string[] = [];
    const result = await generatePresentation(
      {
        title: "Scoped Deck",
        slides: [{ layout: "title", title: "t" }]
      },
      root,
      { checkpointManager: { recordBeforeWrite: (p) => written.push(p) } }
    );
    expect(result.outputPath).toBe("artifacts/presentations/Scoped Deck.pptx");
    expect(written).toContain("artifacts/presentations/Scoped Deck.pptx");
    const physical = path.join(root, "artifacts/presentations/Scoped Deck.pptx");
    expect((await stat(physical)).size).toBeGreaterThan(1_000);
  });

  it("embeds a local image even when the workspace path contains spaces", async () => {
    const root = path.join(
      await makeTempDir("mokun Chat Workspace-"),
      "chats",
      "a53ff31b-bd57-458d-8ad4-bcffdc9ced1c"
    );
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );
    const dest = path.join(root, "artifacts", "dinosaurs", "t-rex.png");
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, png);

    const result = await generatePresentation(
      {
        title: "Dinosaurier",
        slides: [
          {
            layout: "image-right",
            title: "T-Rex",
            imageUrl: "artifacts/dinosaurs/t-rex.png"
          }
        ]
      },
      root,
      {}
    );

    const physical = path.join(root, "artifacts", "presentations", "Dinosaurier.pptx");
    expect((await stat(physical)).size).toBeGreaterThan(1_000);
    const rels = unzipEntry(physical, "ppt/slides/_rels/slide1.xml.rels");
    expect(rels).toMatch(/image/i);
    expect(result.outputPath).toBe("artifacts/presentations/Dinosaurier.pptx");
  });
});
