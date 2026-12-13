import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  canonicalizeSessionWorkspace,
  resolvePersistedWorkspaceAttribution,
  sessionBelongsToWorkspace,
  sharedChatWorkspaceRoot
} from "./session-workspace-scope.js";

describe("session-workspace-scope", () => {
  it("keeps sticky ownership when the process root differs", () => {
    const attr = resolvePersistedWorkspaceAttribution({
      existingWorkspaceRoot:
        "/Users/me/Library/Application Support/mokun/Chat Projects/Projects/alpha",
      candidateWorkspaceRoot: "/Users/me/Library/Application Support/mokun/Chat Workspace"
    });
    expect(attr.workspaceRoot).toBe(
      canonicalizeSessionWorkspace(
        "/Users/me/Library/Application Support/mokun/Chat Projects/Projects/alpha"
      )
    );
    expect(attr.projectName).toBe("alpha");
  });

  it("adopts the candidate only when the session has no stamp yet", () => {
    const attr = resolvePersistedWorkspaceAttribution({
      candidateWorkspaceRoot: "/tmp/project-a"
    });
    expect(attr.workspaceRoot).toBe(canonicalizeSessionWorkspace("/tmp/project-a"));
    expect(attr.projectName).toBe("project-a");
  });

  it("lands a save that names no workspace in the shared chat space", () => {
    const attr = resolvePersistedWorkspaceAttribution({});
    expect(attr.workspaceRoot).toBe(sharedChatWorkspaceRoot());
    expect(attr.projectName).toBe("Chat Workspace");
  });

  it("matches list scope across resolve-equivalent spellings", () => {
    const root = path.resolve("/tmp/mokun-scope-a");
    expect(sessionBelongsToWorkspace(root, `${root}/`)).toBe(true);
    expect(sessionBelongsToWorkspace(root, "/tmp/other-project")).toBe(false);
    expect(sessionBelongsToWorkspace(undefined, root)).toBe(false);
  });
});
