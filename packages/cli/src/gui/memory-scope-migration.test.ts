import path from "node:path";
import { LEGACY_UNSCOPED_WORKSPACE_HASH, MemoryService } from "@mokun/runtime";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { runMemoryScopeMigration } from "./memory-scope-migration.js";

/** A config dir whose memory database holds one legacy-bucket preference per session id. */
function legacyBucket(sessionIds: string[]) {
  const configDir = makeTempDirSync("mokun-memory-scope-migration-");
  const dbPath = path.join(configDir, "memories.db");
  const service = new MemoryService({ dbPath });
  const ids = sessionIds.map(
    (sessionId) =>
      service.create({
        workspaceHash: LEGACY_UNSCOPED_WORKSPACE_HASH,
        sessionId,
        category: "preference",
        topic: `habit of ${sessionId}`,
        content: `${sessionId} keeps boards offline-first`,
        source: "user",
        confidence: 0.9
      }).record.id
  );
  service.close();
  /** Read the database the way the app opens it afterwards. */
  const hashOf = (id: string): string | undefined => {
    const reader = new MemoryService({ dbPath });
    try {
      return reader.getById(id)?.workspaceHash;
    } finally {
      reader.close();
    }
  };
  return { configDir, ids, hashOf };
}

const originOf = (sessionId: string): string | undefined =>
  sessionId === "session-a" ? "hash-of-workspace-a" : undefined;

describe("runMemoryScopeMigration", () => {
  it("returns each legacy record to the workspace of its session and leaves the unresolvable ones", () => {
    const { configDir, ids, hashOf } = legacyBucket(["session-a", "session-gone"]);

    const result = runMemoryScopeMigration({ configDir, workspaceOfSession: originOf });

    expect(result).toEqual({ moved: 1, remaining: 1 });
    expect(hashOf(ids[0]!)).toBe("hash-of-workspace-a");
    expect(hashOf(ids[1]!)).toBe(LEGACY_UNSCOPED_WORKSPACE_HASH);
  });

  it("runs once: a second boot changes nothing", () => {
    const { configDir, ids, hashOf } = legacyBucket(["session-a"]);
    runMemoryScopeMigration({ configDir, workspaceOfSession: originOf });

    expect(runMemoryScopeMigration({ configDir, workspaceOfSession: originOf })).toBeNull();
    expect(hashOf(ids[0]!)).toBe("hash-of-workspace-a");
  });

  it("has nothing to do without a memory database", () => {
    const configDir = makeTempDirSync("mokun-memory-scope-migration-");
    expect(runMemoryScopeMigration({ configDir, workspaceOfSession: originOf })).toBeNull();
  });
});
