import { execFileSync } from "node:child_process";
import { mkdirSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { isCloudPlaceholder } from "./project-knowledge-helpers.js";
import { FolderIndexProgressTracker } from "./project-knowledge-progress.js";
import { type FolderIndexProgress } from "./project-knowledge-progress-types.js";
import { walkKnowledgeSources, type KnowledgeWalkStat } from "./project-knowledge-walk.js";

const OPTIONS = { maxFiles: 100, maxDepth: 8, maxFileBytes: 8 * 1024 * 1024 };

/** A sparse file reports its size and owns no blocks, like an online-only placeholder. */
function writeSparse(file: string, size: number): void {
  writeFileSync(file, "");
  truncateSync(file, size);
}

async function folder(files: Record<string, string>): Promise<string> {
  const root = await makeTempDir("mokun-knowledge-walk-");
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

describe("isCloudPlaceholder", () => {
  it("needs a logical size above the inline threshold and no blocks", () => {
    expect(isCloudPlaceholder({ size: 10_000, blocks: 0 })).toBe(true);
    expect(isCloudPlaceholder({ size: 10_000, blocks: 24 })).toBe(false);
    expect(isCloudPlaceholder({ size: 4096, blocks: 0 })).toBe(false);
    expect(isCloudPlaceholder({ size: 0, blocks: 0 })).toBe(false);
  });

  it("does not guess when the platform reports no block count", () => {
    expect(isCloudPlaceholder({ size: 10_000 })).toBe(false);
  });
});

describe("walkKnowledgeSources", () => {
  it("admits indexable files, skips ignored directories and dotfiles", async () => {
    const root = await folder({
      "a.md": "alpha",
      "notes/b.txt": "beta",
      "node_modules/c.md": "ignored",
      ".hidden/d.md": "ignored",
      "image.bin": "\u0000\u0001\u0002"
    });
    const walk = await walkKnowledgeSources([{ path: root, kind: "document" }], OPTIONS);
    expect(walk.candidates.map((c) => c.label)).toEqual(["a.md", path.join("notes", "b.txt")]);
    expect(walk.admittedBytes).toBe(9);
    expect(walk.skipped).toEqual({ cloudOnlyFiles: 0, cloudOnlyBytes: 0, limitReached: false });
  });

  it("leaves out the directories a repository's .gitignore ignores, and only those", async () => {
    const root = await folder({
      ".gitignore": "staticfiles/\ndist/\n*.log\n",
      "Handbuch.md": "eigener Text",
      "staticfiles/vendor/picker.js": "fremd",
      "events/dist/bundle.js": "gebaut",
      "events/Ablauf.md": "eigener Text",
      "server.log": "ein ignorierter Datei-Eintrag"
    });
    execFileSync("git", ["init", "-q"], { cwd: root });
    const walk = await walkKnowledgeSources([{ path: root, kind: "document" }], OPTIONS);
    // Ignored files stay: the rule is about directories of copies and build output.
    expect(walk.candidates.map((c) => c.label).sort()).toEqual(
      ["Handbuch.md", path.join("events", "Ablauf.md"), "server.log"].sort()
    );
  });

  it("walks a folder outside any repository by the name rules alone", async () => {
    const root = await folder({ "dist/Protokoll.md": "Text", "a.md": "alpha" });
    const walk = await walkKnowledgeSources(
      [{ path: root, kind: "document" }],
      OPTIONS,
      stat,
      async () => new Set()
    );
    expect(walk.candidates.map((c) => c.label).sort()).toEqual(
      ["a.md", path.join("dist", "Protokoll.md")].sort()
    );
  });

  it("flags the cap only when another admissible file existed", async () => {
    const root = await folder({ "a.md": "a", "b.md": "b", "c.md": "c" });
    const source = [{ path: root, kind: "document" as const }];
    const capped = await walkKnowledgeSources(source, { ...OPTIONS, maxFiles: 2 });
    expect(capped.candidates).toHaveLength(2);
    expect(capped.skipped.limitReached).toBe(true);
    const exact = await walkKnowledgeSources(source, { ...OPTIONS, maxFiles: 3 });
    expect(exact.candidates).toHaveLength(3);
    expect(exact.skipped.limitReached).toBe(false);
  });

  it("counts online-only files and does not spend the cap on them", async () => {
    const root = await folder({ "a.md": "a", "b.md": "b" });
    const placeholder = path.join(root, "Report.docx");
    writeFileSync(placeholder, "x");
    const statFile = async (target: string): Promise<KnowledgeWalkStat> =>
      target === placeholder
        ? { size: 5_000_000, blocks: 0, isDirectory: () => false, isFile: () => true }
        : stat(target);
    const walk = await walkKnowledgeSources(
      [{ path: root, kind: "document" }],
      { ...OPTIONS, maxFiles: 2 },
      statFile
    );
    expect(walk.candidates.map((c) => c.label)).toEqual(["a.md", "b.md"]);
    expect(walk.skipped).toEqual({
      cloudOnlyFiles: 1,
      cloudOnlyBytes: 5_000_000,
      limitReached: false
    });
    expect([...walk.cloudOnlyPaths]).toEqual([placeholder]);
  });

  it("walks the same file once when sources overlap", async () => {
    const root = await folder({ "sub/a.md": "a" });
    const walk = await walkKnowledgeSources(
      [
        { path: root, kind: "document" },
        { path: path.join(root, "sub"), kind: "read-only" }
      ],
      OPTIONS
    );
    expect(walk.candidates).toHaveLength(1);
  });
});

describe("cloud placeholders in the index", () => {
  it("never reads a placeholder and keeps the rows of one that went online-only", async () => {
    const root = await folder({ "keep.md": "Spezifikation der Wartung" });
    const target = path.join(root, "keep.md");
    const index = new ProjectKnowledgeIndex({
      workspaceRoot: await makeTempDir("mokun-knowledge-walk-ws-"),
      embeddingsEnabled: false
    });
    await index.sync([{ path: root, kind: "document" }]);
    expect((await index.status()).fileCount).toBe(1);

    // The same path turns into a placeholder: nothing is read, nothing is dropped.
    writeSparse(target, 50_000);
    await index.sync([{ path: root, kind: "document" }]);
    await index.syncPaths([target], [{ path: root, kind: "document" }]);
    expect((await index.status()).fileCount).toBe(1);

    const fresh = path.join(root, "online.md");
    writeSparse(fresh, 50_000);
    await index.syncPaths([fresh], [{ path: root, kind: "document" }]);
    expect((await index.status()).fileCount).toBe(1);
    await index.close();
  });

  it("reports what the pass skipped through the progress snapshot", async () => {
    const root = await folder({ "a.md": "a", "b.md": "b" });
    writeSparse(path.join(root, "0-gone.md"), 50_000);
    const index = new ProjectKnowledgeIndex({
      workspaceRoot: await makeTempDir("mokun-knowledge-walk-ws-"),
      embeddingsEnabled: false
    });
    const snapshots: FolderIndexProgress[] = [];
    await index.sync([{ path: root, kind: "document" }], {
      maxFiles: 1,
      progress: new FolderIndexProgressTracker((p) => snapshots.push(p))
    });
    expect(snapshots.at(-1)?.skipped).toEqual({
      cloudOnlyFiles: 1,
      cloudOnlyBytes: 50_000,
      limitReached: true,
      maxFiles: 1,
      budgetFiles: 0,
      generatedFiles: 0
    });
    await index.close();
  });

  it("does not open an extension-less placeholder to sniff its type", async () => {
    const root = await folder({});
    const target = path.join(root, "Export");
    writeSparse(target, 50_000);
    const walk = await walkKnowledgeSources([{ path: root, kind: "document" }], OPTIONS);
    expect(walk.candidates).toEqual([]);
  });
});

describe("targeted re-index and symlinks", () => {
  it("does not index a link to a file outside the source, like the directory walk", async () => {
    const root = await folder({ "inside.md": "Dienstplan der Woche" });
    const outside = await makeTempDir("mokun-knowledge-walk-outside-");
    const secret = path.join(outside, "geheim.md");
    writeFileSync(secret, "Zugangsdaten Tresorraum");
    const link = path.join(root, "link.md");
    symlinkSync(secret, link);
    const sources = [{ path: root, kind: "document" as const }];

    const index = new ProjectKnowledgeIndex({
      workspaceRoot: await makeTempDir("mokun-knowledge-walk-ws-"),
      embeddingsEnabled: false
    });
    await index.sync(sources);
    expect((await index.status()).fileCount).toBe(1);

    await index.syncPaths([link], sources);
    expect((await index.status()).fileCount).toBe(1);
    expect(await index.search("Tresorraum")).toEqual([]);
    await index.close();
  });
});
