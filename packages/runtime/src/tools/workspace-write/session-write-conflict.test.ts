import path from "node:path";
import { describe, expect, it, beforeEach } from "vitest";
import {
  findCrossSessionWriteConflicts,
  formatCrossSessionWriteWarning,
  listLiveSessionPeers,
  noteSessionRunEnded,
  noteSessionRunStarted,
  normalizeRepoRelativePath,
  noteSessionFileWrite,
  registerActiveSessionWriteScope,
  resetSessionWriteConflictRegistryForTests,
  unregisterActiveSessionWriteScope
} from "./session-write-conflict.js";

describe("session-write-conflict", () => {
  const repo = path.resolve("/tmp/project");
  const wtA = path.join(repo, ".mokun/worktrees/a");
  const wtB = path.join(repo, ".mokun/worktrees/b");

  beforeEach(() => {
    resetSessionWriteConflictRegistryForTests();
  });

  it("normalizes paths relative to checkout root across worktrees", () => {
    expect(normalizeRepoRelativePath(repo, wtA, "src/app.ts")).toBe("src/app.ts");
    expect(normalizeRepoRelativePath(repo, wtB, path.join(wtB, "src/app.ts"))).toBe("src/app.ts");
  });

  it("detects cross-session writes on the same repo-relative path", () => {
    registerActiveSessionWriteScope({
      sessionId: "session-a",
      repoRoot: repo,
      effectiveRoot: wtA
    });
    noteSessionFileWrite({
      sessionId: "session-a",
      repoRoot: repo,
      effectiveRoot: wtA,
      filePath: "src/shared.ts"
    });

    registerActiveSessionWriteScope({
      sessionId: "session-b",
      repoRoot: repo,
      effectiveRoot: wtB
    });

    const conflicts = findCrossSessionWriteConflicts({
      sessionId: "session-b",
      repoRoot: repo,
      effectiveRoot: wtB,
      filePath: "src/shared.ts"
    });
    expect(conflicts).toEqual([{ path: "src/shared.ts", otherSessionId: "session-a" }]);
    expect(formatCrossSessionWriteWarning(conflicts)).toContain("Cross-session file conflict");
  });

  it("lists the other live sessions of the same checkout with their writes, oldest first", () => {
    for (const sessionId of ["session-a", "session-b"]) {
      registerActiveSessionWriteScope({ sessionId, repoRoot: repo, effectiveRoot: repo });
    }
    registerActiveSessionWriteScope({ sessionId: "session-c", repoRoot: repo, effectiveRoot: wtA });
    for (const filePath of ["src/b.ts", "src/a.ts", "src/b.ts"]) {
      noteSessionFileWrite({
        sessionId: "session-b",
        repoRoot: repo,
        effectiveRoot: repo,
        filePath
      });
    }
    // An opened chat that never ran is no peer, however long it stays registered.
    expect(listLiveSessionPeers("session-a")).toEqual([]);
    for (const sessionId of ["session-b", "session-c"]) noteSessionRunStarted(sessionId);
    expect(listLiveSessionPeers("session-a")).toEqual([
      { sessionId: "session-b", paths: ["src/a.ts", "src/b.ts"] }
    ]);
    expect(listLiveSessionPeers("unregistered")).toEqual([]);
  });

  it("drops a chat whose run is over: what it changed is the project as it is", () => {
    for (const sessionId of ["session-a", "session-b"]) {
      registerActiveSessionWriteScope({ sessionId, repoRoot: repo, effectiveRoot: repo });
    }
    const write = { repoRoot: repo, effectiveRoot: repo, filePath: "src/a.ts" };
    noteSessionRunStarted("session-b");
    noteSessionFileWrite({ sessionId: "session-b", ...write });
    expect(findCrossSessionWriteConflicts({ sessionId: "session-a", ...write })).toHaveLength(1);
    noteSessionRunEnded("session-b");
    expect(listLiveSessionPeers("session-a")).toEqual([]);
    expect(findCrossSessionWriteConflicts({ sessionId: "session-a", ...write })).toEqual([]);
  });

  it("ignores conflicts across different repositories", () => {
    registerActiveSessionWriteScope({
      sessionId: "session-a",
      repoRoot: repo,
      effectiveRoot: repo
    });
    noteSessionFileWrite({
      sessionId: "session-a",
      repoRoot: repo,
      effectiveRoot: repo,
      filePath: "src/a.ts"
    });

    const otherRepo = path.resolve("/tmp/other");
    registerActiveSessionWriteScope({
      sessionId: "session-b",
      repoRoot: otherRepo,
      effectiveRoot: otherRepo
    });
    expect(
      findCrossSessionWriteConflicts({
        sessionId: "session-b",
        repoRoot: otherRepo,
        effectiveRoot: otherRepo,
        filePath: "src/a.ts"
      })
    ).toEqual([]);
  });

  it("unregister clears active session", () => {
    registerActiveSessionWriteScope({
      sessionId: "session-a",
      repoRoot: repo,
      effectiveRoot: repo
    });
    unregisterActiveSessionWriteScope("session-a");
    noteSessionFileWrite({
      sessionId: "session-a",
      repoRoot: repo,
      effectiveRoot: repo,
      filePath: "x.ts"
    });
    expect(
      findCrossSessionWriteConflicts({
        sessionId: "session-b",
        repoRoot: repo,
        effectiveRoot: repo,
        filePath: "x.ts"
      })
    ).toEqual([]);
  });
});
