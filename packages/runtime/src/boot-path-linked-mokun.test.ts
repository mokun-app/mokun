/**
 * Owners built while a workspace opens must survive a `.mokun` that is a
 * symbolic link: the refusal belongs to the write, never to process start.
 */
import { existsSync, readdirSync, symlinkSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { ProjectKnowledgeIndex } from "./project-knowledge/project-knowledge-index.js";
import { WebSearch } from "./tools/web/web-search.js";
import { ImagePasteManager } from "./image/image-paste-manager.js";

function linkedWorkspace(): { workspace: string; target: string } {
  const workspace = makeTempDirSync("mokun-linked-ws-");
  const target = makeTempDirSync("mokun-linked-target-");
  symlinkSync(target, path.join(workspace, ".mokun"));
  return { workspace, target };
}

const closers: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

describe("boot-path owners with a symlinked .mokun", () => {
  it("WebSearch constructs and writes no cache through the link", () => {
    const { workspace, target } = linkedWorkspace();
    expect(() => new WebSearch({ workspaceRoot: workspace })).not.toThrow();
    expect(readdirSync(target)).toEqual([]);
  });

  it("ImagePasteManager constructs; a paste fails instead of writing through the link", () => {
    const { workspace, target } = linkedWorkspace();
    const manager = new ImagePasteManager(workspace);
    expect(manager.handlePaste("A".repeat(400), "image/png").success).toBe(false);
    expect(readdirSync(target)).toEqual([]);
  });

  it("ProjectKnowledgeIndex opens and keeps its database out of the link", async () => {
    const { workspace, target } = linkedWorkspace();
    let index: ProjectKnowledgeIndex | undefined;
    expect(() => {
      index = new ProjectKnowledgeIndex({ workspaceRoot: workspace, embeddingsEnabled: false });
    }).not.toThrow();
    closers.push(() => index?.close());
    expect(readdirSync(target)).toEqual([]);
    expect(existsSync(path.join(workspace, ".mokun", "project-knowledge.db"))).toBe(false);
  });
});
