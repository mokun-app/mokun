import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { LEGACY_UNSCOPED_WORKSPACE_HASH } from "../memory/workspace-scope.js";

import { admitMemoryLinks, resolveMemoryLinks } from "./memory-links.js";
import { hashWorkspace } from "../utils/canonical-path.js";
import { makeTempDirSync } from "@mokun/core/test-support";

let tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots) {
    fs.rmSync(root, { recursive: true, force: true });
  }
  tempRoots = [];
});

function makeTempRoot(): string {
  const root = makeTempDirSync("mokun-memory-links-");
  tempRoots.push(root);
  return root;
}

describe("resolveMemoryLinks", () => {
  it("resolves linked project IDs to hashes and labels", () => {
    const configDir = makeTempRoot();
    const linkedRoot = path.join(configDir, "Chat Projects", "Projects", "other-abc");
    fs.mkdirSync(linkedRoot, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, "Chat Projects", "index.json"),
      JSON.stringify({
        projects: [
          {
            id: "other-abc",
            name: "Other Project",
            rootPath: linkedRoot
          }
        ]
      })
    );

    const resolved = resolveMemoryLinks({
      configDir,
      self: { projectId: "self-xyz" },
      memoryLinks: ["other-abc", "self-xyz", "default-chat", "missing"]
    });

    expect(resolved.linkedProjectNames).toEqual(["Other Project"]);
    expect(resolved.hashes).toContain(hashWorkspace(linkedRoot));
    expect(resolved.labels[hashWorkspace(linkedRoot)]).toBe("Other Project");
  });

  it("returns empty when configDir or links are missing", () => {
    expect(
      resolveMemoryLinks({
        configDir: undefined,
        self: { projectId: "a" },
        memoryLinks: ["b"]
      })
    ).toEqual({ hashes: [], labels: {}, linkedProjectNames: [] });
  });
  it("resolves absolute workspace folders for a code workspace, skipping itself and missing folders", () => {
    const root = makeTempRoot();
    const own = path.join(root, "own-app");
    const other = path.join(root, "other-app");
    fs.mkdirSync(own, { recursive: true });
    fs.mkdirSync(other, { recursive: true });

    const resolved = resolveMemoryLinks({
      configDir: undefined,
      self: { root: own },
      memoryLinks: [own, other, path.join(root, "gone")]
    });

    expect(resolved.linkedProjectNames).toEqual(["other-app"]);
    expect(resolved.hashes).toContain(hashWorkspace(other));
    expect(resolved.hashes).not.toContain(hashWorkspace(own));
    expect(resolved.labels[hashWorkspace(other)]).toBe("other-app");
  });

  it("links the legacy unscoped bucket only when asked", () => {
    const own = makeTempRoot();
    expect(
      resolveMemoryLinks({ configDir: undefined, self: { root: own }, memoryLinks: [] }).hashes
    ).toEqual([]);
    const linked = resolveMemoryLinks({
      configDir: undefined,
      self: { root: own },
      memoryLinks: [LEGACY_UNSCOPED_WORKSPACE_HASH]
    });
    expect(linked.hashes).toEqual([LEGACY_UNSCOPED_WORKSPACE_HASH]);
  });
});

/** An index with one chat project and one design, both folders on disk. */
function indexWithDesign(): { configDir: string; chatRoot: string; designRoot: string } {
  const configDir = makeTempRoot();
  const chatRoot = path.join(configDir, "Chat Projects", "Projects", "notes-1");
  const designRoot = path.join(configDir, "Chat Projects", "Projects", "poster-2");
  fs.mkdirSync(chatRoot, { recursive: true });
  fs.mkdirSync(designRoot, { recursive: true });
  fs.writeFileSync(
    path.join(configDir, "Chat Projects", "index.json"),
    JSON.stringify({
      projects: [
        { id: "notes-1", name: "Garden Notes", rootPath: chatRoot },
        {
          id: "poster-2",
          name: "Spring Poster",
          rootPath: designRoot,
          design: { outputType: "website" }
        }
      ]
    })
  );
  return { configDir, chatRoot, designRoot };
}

describe("design projects and memory links", () => {
  it("never resolves a design as a link target", () => {
    const { configDir, chatRoot, designRoot } = indexWithDesign();
    const resolved = resolveMemoryLinks({
      configDir,
      self: { projectId: "self-xyz" },
      memoryLinks: ["poster-2", "notes-1"]
    });
    expect(resolved.linkedProjectNames).toEqual(["Garden Notes"]);
    expect(resolved.hashes).toContain(hashWorkspace(chatRoot));
    expect(resolved.hashes).not.toContain(hashWorkspace(designRoot));
  });

  it("stores no link to a design, and none for a design", () => {
    const { configDir } = indexWithDesign();
    expect(admitMemoryLinks(configDir, { id: "self-xyz" }, ["poster-2", " notes-1 "])).toEqual([
      "notes-1"
    ]);
    expect(
      admitMemoryLinks(configDir, { id: "poster-2", design: { outputType: "website" } }, [
        "notes-1"
      ])
    ).toEqual([]);
  });
});
