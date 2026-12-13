import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it, vi } from "vitest";

import { grantedFolderRoots, grantedFoldersChanged } from "./granted-folders.js";

const PROJECT_A = path.join("/cfg", "Chat Projects", "Projects", "alpha");
const PROJECT_B = path.join("/cfg", "Chat Projects", "Projects", "beta");

function context(
  scopes: Array<{ workingFolder: string | null; workspaceOverride: string | null }>
) {
  return {
    isChatMode: true,
    configDir: "/cfg",
    workspaceRoot: "/cfg/Chat Workspace",
    sessionHost: { liveScopes: () => scopes },
    projects: { get: () => ({ workingFolder: null }) }
  } as never;
}

describe("granted folders", () => {
  it("lists the project and the working folder of each live chat of it once", () => {
    const roots = grantedFolderRoots(
      context([
        { workingFolder: "/docs", workspaceOverride: PROJECT_A },
        { workingFolder: null, workspaceOverride: PROJECT_A },
        { workingFolder: "/docs", workspaceOverride: PROJECT_A },
        { workingFolder: PROJECT_A, workspaceOverride: PROJECT_A }
      ]),
      [PROJECT_A]
    );
    expect(roots).toEqual([
      { uri: pathToFileURL(PROJECT_A).href, name: "workspace" },
      { uri: "file:///docs", name: "working folder" }
    ]);
  });

  it("keeps another project's working folder out of a project's roots", () => {
    const scopes = [
      { workingFolder: "/notes-of-a", workspaceOverride: PROJECT_A },
      { workingFolder: "/notes-of-b", workspaceOverride: PROJECT_B }
    ];
    const uris = (roots: string[]) =>
      grantedFolderRoots(context(scopes), roots).map((root) => root.uri);
    expect(uris([PROJECT_A])).toContain("file:///notes-of-a");
    expect(uris([PROJECT_A])).not.toContain("file:///notes-of-b");
    // A server both projects launch (a global one) sees both.
    expect(uris([PROJECT_A, PROJECT_B])).toEqual(
      expect.arrayContaining(["file:///notes-of-a", "file:///notes-of-b"])
    );
  });

  it("tells the indexer, every MCP server and the explorers' feed when the set changes", () => {
    const sourcesChanged = vi.fn();
    const notifyRootsChanged = vi.fn();
    const notifyFoldersChanged = vi.fn();
    grantedFoldersChanged({
      projectKnowledgeFreshness: { sourcesChanged },
      mcpStacks: { notifyRootsChanged },
      sessionHost: { notifyFoldersChanged }
    } as never);
    expect(sourcesChanged).toHaveBeenCalledOnce();
    expect(notifyRootsChanged).toHaveBeenCalledOnce();
    expect(notifyFoldersChanged).toHaveBeenCalledOnce();
  });
});
