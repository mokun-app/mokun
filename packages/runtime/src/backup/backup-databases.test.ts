import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { foldStagedSidecars } from "./backup-databases.js";

describe("loose database files in an archive", () => {
  it("folds the journal into the staged database and restores no sidecar", async () => {
    const source = await makeTempDir("mokun-loose-src-");
    const live = new DatabaseSync(path.join(source, "runs.db"));
    live.exec("PRAGMA journal_mode = WAL; CREATE TABLE runs (name TEXT);");
    live.exec("PRAGMA wal_checkpoint(TRUNCATE); INSERT INTO runs VALUES ('in-the-wal');");
    const stage = await makeTempDir("mokun-loose-stage-");
    for (const name of ["runs.db", "runs.db-wal", "runs.db-shm"]) {
      copyFileSync(path.join(source, name), path.join(stage, name));
    }
    live.close();

    const names = await foldStagedSidecars(stage, await makeTempDir("mokun-loose-dst-"), [
      "runs.db",
      "runs.db-wal",
      "runs.db-shm",
      "notes-journal"
    ]);

    expect(names).toEqual(["runs.db", "notes-journal"]);
    expect(existsSync(path.join(stage, "runs.db-wal"))).toBe(false);
    const folded = new DatabaseSync(path.join(stage, "runs.db"));
    expect(folded.prepare("SELECT name FROM runs").all()).toEqual([{ name: "in-the-wal" }]);
    folded.close();
  });
});
