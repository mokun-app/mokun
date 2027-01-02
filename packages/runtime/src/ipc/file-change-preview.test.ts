import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { CheckpointManager } from "../checkpoints/checkpoint-manager.js";
import {
  generateCoworkCorpus,
  type CoworkCorpus
} from "../tools/document/fixtures/cowork-corpus.js";
import { assertIpcMethodParams } from "./parameter-validation.js";
import { fileChangePreview } from "./file-change-preview.js";
import { changePreview } from "./processors/workspace-inspector-actions.js";

let corpus: CoworkCorpus;
beforeAll(async () => {
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-change-preview-corpus-"));
}, 60_000);

async function workspaceWith(name: string, content: string | Buffer) {
  const root = await makeTempDir("mokun-change-preview-");
  const file = path.join(root, "artifacts", name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
  return { root, file, manager: new CheckpointManager(root) };
}

describe("fileChangePreview", () => {
  it("diffs a text file against its state before the newest run that changed it", async () => {
    const { root, file, manager } = await workspaceWith("plan.md", "# Plan\n\nErster Entwurf\n");
    manager.beginRun("draft the plan");
    manager.recordBeforeWrite(file);
    await writeFile(file, "# Plan\n\nZweiter Entwurf\n");
    manager.beginRun("polish the plan");
    manager.recordBeforeWrite(file);
    await writeFile(file, "# Plan\n\nZweiter Entwurf\n\nMit Budget\n");

    const result = await fileChangePreview(root, file, [], manager);
    expect(result).toMatchObject({
      success: true,
      label: "polish the plan",
      compared: "text",
      additions: 2,
      deletions: 0
    });
    expect(result.diff).toContain("+Mit Budget");
    // Read only: the pre-image is still there for Undo / rewind.
    expect(manager.listRuns()).toHaveLength(2);
    expect(manager.rewindLast()?.restored).toEqual([path.join("artifacts", "plan.md")]);
    expect(await readFile(file, "utf8")).toBe("# Plan\n\nZweiter Entwurf\n");
  });

  it("says when the run created the file, and when the agent never changed it", async () => {
    const { root, file, manager } = await workspaceWith("old.md", "untouched");
    expect((await fileChangePreview(root, file, [], manager)).error).toMatch(/No earlier version/);
    const created = path.join(root, "artifacts", "new.md");
    manager.beginRun("write a new file");
    manager.recordBeforeWrite(created);
    await writeFile(created, "fresh");
    expect(await fileChangePreview(root, created, [], manager)).toMatchObject({
      success: true,
      created: true,
      label: "write a new file"
    });
  });

  it("compares PDFs and Office files as the document plane's text", async () => {
    const { root, file, manager } = await workspaceWith(
      "report.pdf",
      await readFile(corpus.files.pdf)
    );
    manager.beginRun("revise the report");
    manager.recordBeforeWrite(file);
    await copyFile(corpus.files.mixedPdf, file);
    const result = await fileChangePreview(root, file, [], manager);
    expect(result).toMatchObject({ success: true, compared: "document" });
    expect((result.additions ?? 0) + (result.deletions ?? 0)).toBeGreaterThan(0);
  }, 60_000);

  it("stays inside the chat's folders and validates its parameters", async () => {
    const { root, manager } = await workspaceWith("a.md", "a");
    const outside = await makeTempDir("mokun-change-preview-out-");
    await writeFile(path.join(outside, "b.md"), "b");
    expect(await fileChangePreview(root, path.join(outside, "b.md"), [], manager)).toEqual({
      success: false,
      error: "This file is outside the chat's folders."
    });
    expect(() => assertIpcMethodParams("fileChangePreview", { path: "a.md" })).not.toThrow();
    expect(() => assertIpcMethodParams("fileChangePreview", { path: 3 })).toThrow(
      "fileChangePreview path must be a non-empty string"
    );
  });

  it("shows a worktree chat's final file, not the draft its run replaced", async () => {
    const project = await makeTempDir("mokun-change-preview-project-");
    const worktree = await makeTempDir("mokun-change-preview-worktree-");
    const file = path.join(worktree, "src", "toll.js");
    const manager = new CheckpointManager(worktree);
    manager.beginRun("add the toll");
    const runId = manager.currentRunId();
    for (const content of ["export const toll = 300;\n", "export const toll = 330;\n"]) {
      manager.recordBeforeWrite(file);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content);
    }

    const shown = await changePreview(
      {
        checkpointManager: manager,
        getPreviewRoots: () => [worktree],
        getWorkingCopyRoot: () => worktree,
        workspaceRoot: project
      },
      { path: "src/toll.js", sessionId: "s1", runId }
    );
    expect(shown).toMatchObject({ success: true, additions: 1, deletions: 0 });
    expect((shown as { diff?: string }).diff).toContain("+export const toll = 330;");
  });
});
