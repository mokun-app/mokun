import { mkdirSync, truncateSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { estimateFolderIndex, isCloudSyncPath, planFolderIndex } from "./project-knowledge-plan.js";

async function folder(files: Record<string, string>): Promise<string> {
  const root = await makeTempDir("mokun-knowledge-plan-");
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

describe("planFolderIndex", () => {
  it("counts what the real walk would admit and reads no content", async () => {
    const root = await folder({
      "a.md": "alpha",
      "sub/b.txt": "beta beta",
      "node_modules/skip.md": "ignored",
      "photo.bin": "\u0000\u0001"
    });
    const plan = await planFolderIndex(root, { maxFiles: 100 });
    expect(plan).toMatchObject({
      path: root,
      files: 2,
      sizeBytes: 14,
      truncated: false,
      maxFiles: 100,
      cloudOnlyFiles: 0,
      cloudOnlyBytes: 0,
      cloudFolder: false,
      alreadyIndexedFiles: 0
    });
    expect(plan.estimatedSeconds).toBeGreaterThan(0);
    expect(plan.estimatedIndexBytes).toBeGreaterThan(0);
  });

  it("charges no embedding time for source files", async () => {
    const text = "Die Anlage wird vierteljährlich geprüft. ".repeat(20_000);
    const docs = await planFolderIndex(await folder({ "Bericht.md": text }), {
      embedDevice: "cpu"
    });
    const code = await planFolderIndex(await folder({ "bericht.py": text }), {
      embedDevice: "cpu"
    });
    const off = await planFolderIndex(await folder({ "Bericht.md": text }), { embedDevice: null });
    expect(code.estimatedSeconds).toBe(off.estimatedSeconds);
    expect(docs.estimatedSeconds!).toBeGreaterThan(code.estimatedSeconds!);
  });

  it("marks the cap, and counts online-only files without spending the cap on them", async () => {
    const root = await folder({ "1.md": "a", "2.md": "b", "3.md": "c" });
    const placeholder = path.join(root, "0-remote.docx");
    writeFileSync(placeholder, "");
    truncateSync(placeholder, 200_000);

    const plan = await planFolderIndex(root, { maxFiles: 2 });
    expect(plan.files).toBe(2);
    expect(plan.truncated).toBe(true);
    expect(plan.cloudOnlyFiles).toBe(1);
    expect(plan.cloudOnlyBytes).toBe(200_000);
    expect(plan.sizeBytes).toBe(2);
  });

  it("reports rows already in the index and plans an empty folder as nothing to do", async () => {
    const root = await folder({});
    const plan = await planFolderIndex(root, { maxFiles: 10, alreadyIndexedFiles: 7 });
    expect(plan).toMatchObject({
      files: 0,
      estimatedSeconds: 0,
      estimatedIndexBytes: 0,
      alreadyIndexedFiles: 7
    });
  });

  it("rejects a folder that does not exist", async () => {
    await expect(planFolderIndex("/nonexistent/mokun-plan", { maxFiles: 10 })).rejects.toThrow();
  });
});

describe("estimateFolderIndex", () => {
  const measured = { files: 1_638, sizeBytes: 4.2e9, embeddedBytes: 4.2e9 };

  it("sizes the folder the chunk density was measured on at the schema v5 cost per chunk", () => {
    const { estimatedIndexBytes, estimatedSeconds } = estimateFolderIndex({
      ...measured,
      embedDevice: "cpu"
    });
    expect(estimatedIndexBytes).toBeGreaterThan(1.1e9);
    expect(estimatedIndexBytes).toBeLessThan(1.3e9);
    // 165,775 chunks at 5.3 chunks/s on the CPU is about 8.7 hours.
    expect(estimatedSeconds).toBeGreaterThan(30_000);
    expect(estimatedSeconds).toBeLessThan(33_000);
    // WebGPU is about 2.4 times faster.
    const gpu = estimateFolderIndex({ ...measured, embedDevice: "webgpu" }).estimatedSeconds;
    expect(estimatedSeconds / gpu).toBeGreaterThan(2.2);
    expect(estimatedSeconds / gpu).toBeLessThan(2.5);
  });

  it("charges vectors only for the files that get them", () => {
    const all = estimateFolderIndex({ ...measured, embedDevice: "cpu" });
    const half = estimateFolderIndex({ ...measured, embeddedBytes: 2.1e9, embedDevice: "cpu" });
    const off = estimateFolderIndex({ ...measured, embedDevice: null });
    expect(half.estimatedSeconds).toBeLessThan(all.estimatedSeconds * 0.55);
    expect(half.estimatedIndexBytes).toBeLessThan(all.estimatedIndexBytes);
    // Without meaning search only reading costs time.
    expect(off.estimatedSeconds).toBe(Math.round(1_638 * 0.15));
  });

  it("charges a small file at least a couple of chunks", () => {
    expect(
      estimateFolderIndex({ files: 1, sizeBytes: 10, embeddedBytes: 10, embedDevice: "cpu" })
        .estimatedIndexBytes
    ).toBeGreaterThan(10_000);
  });
});

describe("isCloudSyncPath", () => {
  it("recognizes the sync clients' folders", () => {
    for (const p of [
      "/Users/ada/Library/CloudStorage/OneDrive-Acme/Reports",
      "/Users/ada/Library/Mobile Documents/com~apple~CloudDocs/Notes",
      "/Users/ada/OneDrive - Acme/Projects",
      "C:\\Users\\ada\\Dropbox\\Taxes",
      "/Users/ada/Google Drive/My Drive/Plans",
      "/Volumes/Cloud/My Drive/Plans"
    ]) {
      expect(isCloudSyncPath(p), p).toBe(true);
    }
  });

  it("leaves ordinary folders alone", () => {
    for (const p of [
      "/Users/ada/Documents/Reports",
      "/Users/ada/Library/Application Support/Notes",
      "/home/ada/work/importer"
    ]) {
      expect(isCloudSyncPath(p), p).toBe(false);
    }
  });
});

describe("ProjectKnowledgeIndex.countFilesUnder", () => {
  it("counts rows at or below a folder, not a sibling with the same prefix", async () => {
    const base = await makeTempDir("mokun-knowledge-count-");
    const inside = path.join(base, "docs");
    const sibling = path.join(base, "docs-old");
    for (const dir of [inside, sibling]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, "a.md"), "alpha");
    }
    mkdirSync(path.join(inside, "deep"), { recursive: true });
    writeFileSync(path.join(inside, "deep", "b.md"), "beta");
    const index = new ProjectKnowledgeIndex({ workspaceRoot: path.join(base, "ws") });
    await index.sync([
      { path: inside, kind: "read-only" },
      { path: sibling, kind: "read-only" }
    ]);
    expect(await index.countFilesUnder(inside)).toBe(2);
    expect(await index.countFilesUnder(sibling)).toBe(1);
    expect(await index.countFilesUnder(path.join(base, "nothing"))).toBe(0);
    await index.close();
  });
});
