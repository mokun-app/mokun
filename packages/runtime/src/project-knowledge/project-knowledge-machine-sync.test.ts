/**
 * Machine output in a real sync pass: a file that is nothing but a payload
 * keeps its card and says so, prose in any script indexes as before, and a
 * note with an embedded picture keeps its prose without the payload.
 */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { FolderIndexProgressTracker } from "./project-knowledge-progress.js";
import type { ProjectKnowledgeSourceKind } from "./project-knowledge-types.js";
import {
  machineFixtures,
  markdownWithImage
} from "../utils/project-knowledge-machine-text-fixtures.js";
import { prose } from "../utils/project-knowledge-prose-fixtures.js";

const opened: ProjectKnowledgeIndex[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
});

async function syncFolder(
  files: Record<string, string>,
  kind: ProjectKnowledgeSourceKind = "document"
) {
  const root = await makeTempDir("mokun-machine-folder-");
  for (const [name, content] of Object.entries(files))
    writeFileSync(path.join(root, name), content);
  const index = new ProjectKnowledgeIndex({
    workspaceRoot: await makeTempDir("mokun-machine-ws-"),
    embeddingsEnabled: false
  });
  opened.push(index);
  const progress = new FolderIndexProgressTracker(() => {});
  await index.sync([{ path: root, kind }], { progress });
  return { index, snapshot: progress.snapshot(), root };
}

const payload = (bytes: number) => randomBytes(bytes).toString("base64");

describe("a file that is a payload", () => {
  it("keeps its card, names the reason and counts the file", async () => {
    const data = payload(2_500_000);
    const json = JSON.stringify({ name: "scan-0042.png", mime: "image/png", data });
    const { index, snapshot } = await syncFolder({ "scan-0042.json": json });

    expect(json.length).toBeGreaterThan(3_000_000);
    expect(await index.status()).toMatchObject({ fileCount: 1, chunkCount: 1 });
    expect(snapshot.skipped.generatedFiles).toBe(1);
    expect(snapshot.searchableFiles).toBe(1);
    expect(snapshot.partial.first).toEqual([
      "scan-0042.json: machine-generated content (base64 data, 100 % of the text) — only the file card was indexed"
    ]);
    expect((await index.storage()).storageBytes).toBeLessThan(600_000);

    const [card, ...rest] = await index.search("scan-0042", 5, { level: "files" });
    expect(rest).toEqual([]);
    expect(card).toMatchObject({ kind: "card" });
    expect(card!.text).toContain("File: scan-0042.json");
    expect(card!.text).toMatch(/\(text, 3\.\d+MB\)/);
    expect(card!.text).toContain("Generated: base64 data, 100 % of the text; not indexed");
    expect(card!.text).toContain('"mime":"image/png"');
    expect(card!.text).not.toContain(data.slice(100, 140));
  });

  it("leaves a second pass on an unchanged file alone", async () => {
    const { index, root } = await syncFolder({ "dump.b64": payload(200_000) });
    const again = new FolderIndexProgressTracker(() => {});
    await index.sync([{ path: root, kind: "document" }], { progress: again });
    expect(again.snapshot().skipped.generatedFiles).toBe(0);
    expect((await index.status()).chunkCount).toBe(1);
  });

  it("does the same for a minified bundle in a code workspace, beside code that indexes", async () => {
    const bundle = machineFixtures()["minified-js-200k"]!.text;
    const { index, snapshot } = await syncFolder(
      {
        "app.min.js": bundle,
        "report.ts":
          "export function sumReport(rows: number[]): number {\n  return rows.reduce((a, b) => a + b, 0);\n}\n"
      },
      "code"
    );
    expect(snapshot.skipped.generatedFiles).toBe(1);
    expect(snapshot.partial.first).toEqual([
      "app.min.js: machine-generated content (minified code, 100 % of the text) — only the file card was indexed"
    ]);
    expect((await index.status()).fileCount).toBe(2);
    expect(await index.searchFts("sumReport", 5)).not.toHaveLength(0);
    const cards = (await index.search("app", 5, { level: "files" })).filter((hit) =>
      hit.path.endsWith("app.min.js")
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]!.text).toContain("(code, 195.");
  });
});

describe("a source map", () => {
  /** Invented bundle output: readable code inside `sourcesContent`, which the span detector keeps. */
  const sourceMap = (name: string) =>
    JSON.stringify({
      version: 3,
      file: `${name}.js`,
      sources: [`webpack://shop/src/${name}.ts`],
      sourcesContent: [
        Array.from(
          { length: 400 },
          (_, i) =>
            `export function rabattStufe${i}(betrag: number): number {\n  return betrag * ${i};\n}\n`
        ).join("\n")
      ],
      mappings: "AAAA,SAASA,EAAWC;AACpB,OAAOA".repeat(200),
      names: ["rabattStufe0"]
    });

  it("keeps its card only in a folder and in a code workspace", async () => {
    // A code workspace does not admit `.map`; a map saved as `.json` takes the code path.
    for (const [kind, name] of [
      ["read-only", "kasse.js.map"],
      ["code", "kasse.map.json"]
    ] as const) {
      const { index, snapshot } = await syncFolder(
        { [name]: sourceMap("kasse"), "Notiz.md": "Die Kasse rundet auf volle Cent.\n" },
        kind
      );
      expect(snapshot.skipped.generatedFiles).toBe(1);
      expect(snapshot.partial.first).toEqual([
        `${name}: machine-generated content (source map) — only the file card was indexed`
      ]);
      expect(await index.searchFts("rabattStufe17", 5)).toEqual([]);
      const cards = (await index.search("kasse", 5, { level: "files" })).filter((hit) =>
        hit.path.endsWith(name)
      );
      expect(cards).toHaveLength(1);
      expect(cards[0]!.text).toContain("Generated: source map; not indexed");
    }
  });

  it("leaves JSON that only mentions mappings as it was", async () => {
    const config = JSON.stringify({ version: 3, mappings: { kunde: "Kundennummer" }, sources: [] });
    const { index, snapshot } = await syncFolder({ "felder.json": config });
    expect(snapshot.skipped.generatedFiles).toBe(0);
    expect(await index.searchFts("Kundennummer", 5)).not.toHaveLength(0);
  });
});

describe("readable files beside it", () => {
  it("index Chinese prose and a long unwrapped German paragraph as before", async () => {
    const german = prose("de", 40_000, 7);
    const { index, snapshot } = await syncFolder({
      "projekt-zh.md": `# 项目\n\n${prose("zh", 6_000, 8)}\n`,
      "bericht-de.txt": german,
      "tabelle.csv": `id,name,anhang\n${Array.from({ length: 40 }, (_, i) => `${i},Anna Beispiel,${payload(300)}`).join("\n")}\n`
    });
    expect(german).not.toContain("\n");
    expect((await index.status()).fileCount).toBe(3);
    expect((await index.status()).chunkCount).toBeGreaterThan(6);
    expect(snapshot.skipped.generatedFiles).toBe(0);
    expect(snapshot.partial.count).toBe(0);
    expect(await index.searchFts("Projektbericht", 5)).not.toHaveLength(0);
    const german_hits = (await index.searchFts("Projektbericht", 50)).filter((hit) =>
      hit.path.endsWith("bericht-de.txt")
    );
    expect(german_hits.length).toBeGreaterThan(1);
  });
});

describe("a note with an embedded picture", () => {
  it("indexes the prose and leaves the payload out", async () => {
    const note = markdownWithImage(60_000);
    const { index, snapshot } = await syncFolder({ "protokoll.md": note.text });

    expect(snapshot.skipped.generatedFiles).toBe(0);
    expect(snapshot.partial.first).toEqual([
      expect.stringMatching(
        /^protokoll\.md: machine-generated content \(base64 data, 9\d % of the text\) was left out$/
      )
    ]);
    const hits = await index.searchFts("Projektbericht", 50);
    expect(hits.length).toBeGreaterThan(0);
    const joined = hits.map((hit) => hit.text).join("\n");
    expect(joined).toContain(note.proseBefore.slice(0, 80));
    expect(joined).toContain(note.proseAfter.slice(-80));
    const [marked] = await index.searchFts("base64", 5);
    expect(marked!.text).toContain("](data:image/png;base64,…)");
    for (const hit of hits) expect(hit.text).not.toMatch(/[A-Za-z0-9+/]{160,}/);
    expect((await index.status()).chunkCount).toBeLessThan(12);
  });
});
