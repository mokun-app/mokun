import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { workingFolderIpcDeps } from "./ipc-deps-project.js";
import { CHAT_KNOWLEDGE_MAX_FILES } from "./project-knowledge-config.js";

function contextWith(parts: {
  index?: { clear: () => void; storage: () => { storageBytes: number } };
  freshness?: { clearIndex: (input: { rebuild: boolean }) => void; isPaused: () => boolean };
}): GuiRuntimeContext {
  return {
    projectKnowledgeIndex: parts.index,
    projectKnowledgeFreshness: parts.freshness
  } as unknown as GuiRuntimeContext;
}

describe("getFolderIndexPlan dep", () => {
  it("plans with the chat index cap and the rows the index already holds", async () => {
    const folder = makeTempDirSync("mokun-plan-dep-");
    writeFileSync(path.join(folder, "a.md"), "alpha");
    const chat = {
      isChatMode: true,
      projectKnowledgeIndex: { countFilesUnder: () => 4, isEmbeddingsEnabled: () => false }
    } as unknown as GuiRuntimeContext;
    const plan = await workingFolderIpcDeps(chat).getFolderIndexPlan(folder);
    expect(plan).toMatchObject({
      files: 1,
      maxFiles: CHAT_KNOWLEDGE_MAX_FILES,
      alreadyIndexedFiles: 4
    });
    // Meaning search is off: reading is all the time it takes.
    expect(plan.estimatedSeconds).toBe(0);

    const code = { isChatMode: false } as unknown as GuiRuntimeContext;
    const codePlan = await workingFolderIpcDeps(code).getFolderIndexPlan(folder);
    expect(codePlan.maxFiles).toBeLessThan(CHAT_KNOWLEDGE_MAX_FILES);
    expect(codePlan.alreadyIndexedFiles).toBe(0);
  });
});

describe("clearProjectKnowledgeIndex dep", () => {
  it("refuses when the index is switched off", async () => {
    const deps = workingFolderIpcDeps(contextWith({}));
    expect(await deps.clearProjectKnowledgeIndex({ rebuild: true })).toEqual({
      success: false,
      storageBytes: 0,
      paused: false
    });
  });

  it("clears through the freshness service so pause and progress stay consistent", async () => {
    const clearIndex = vi.fn();
    const indexClear = vi.fn();
    const deps = workingFolderIpcDeps(
      contextWith({
        index: { clear: indexClear, storage: () => ({ storageBytes: 8192 }) },
        freshness: { clearIndex, isPaused: () => true }
      })
    );
    expect(await deps.clearProjectKnowledgeIndex({ rebuild: false })).toEqual({
      success: true,
      storageBytes: 8192,
      paused: true
    });
    expect(clearIndex).toHaveBeenCalledWith({ rebuild: false });
    expect(indexClear).not.toHaveBeenCalled();
  });

  it("clears the index directly when no freshness service runs", async () => {
    const indexClear = vi.fn();
    const deps = workingFolderIpcDeps(
      contextWith({ index: { clear: indexClear, storage: () => ({ storageBytes: 0 }) } })
    );
    expect(await deps.clearProjectKnowledgeIndex({ rebuild: true })).toMatchObject({
      success: true,
      paused: false
    });
    expect(indexClear).toHaveBeenCalledTimes(1);
  });
});
