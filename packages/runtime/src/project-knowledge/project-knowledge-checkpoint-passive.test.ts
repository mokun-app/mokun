import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { checkpointPassive } from "./project-knowledge-checkpoint-worker.js";

describe("checkpointPassive", () => {
  it("reports the log and checkpointed frames of a WAL database", () => {
    const db = new DatabaseSync(path.join(makeTempDirSync("knowledge-passive-"), "index.db"));
    try {
      db.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('x');");
      const progress = checkpointPassive(db);
      expect(progress).not.toBeNull();
      expect(progress?.log).toBeGreaterThanOrEqual(0);
      expect(progress?.checkpointed).toBeGreaterThanOrEqual(0);
    } finally {
      db.close();
    }
  });

  it("answers null once the database is closed", () => {
    const db = new DatabaseSync(path.join(makeTempDirSync("knowledge-passive-"), "index.db"));
    db.close();
    expect(checkpointPassive(db)).toBeNull();
  });
});
