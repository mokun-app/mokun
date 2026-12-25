import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { readMigrationJournal, runJournaled } from "./migrations-journal.js";
import { PROVIDER_FLAT_FIELDS_MIGRATION_ID } from "./migrations-provider-fields.js";
import { runStartupMigrations } from "./migrations.js";

describe("startup migrations", () => {
  it("journals every sweep once it completed", () => {
    const configDir = makeTempDirSync("mokun-migrations-");
    runStartupMigrations({ configDir });
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).toEqual([PROVIDER_FLAT_FIELDS_MIGRATION_ID]);
    expect(journal.pending).toEqual({});
  });

  it("treats an unreadable journal as nothing completed (idempotent re-run)", () => {
    const configDir = makeTempDirSync("mokun-migrations-");
    runStartupMigrations({ configDir });
    writeFileSync(path.join(configDir, "startup-migrations.json"), "{not json");
    runStartupMigrations({ configDir });
    expect(readMigrationJournal(configDir).completed).toEqual([PROVIDER_FLAT_FIELDS_MIGRATION_ID]);
  });
});

describe("runJournaled", () => {
  it("writes the plan before applying and keeps it pending when apply throws", () => {
    const configDir = makeTempDirSync("mokun-migrations-");
    let planAtApply: string[] | undefined;
    expect(() =>
      runJournaled({ configDir }, "demo", ["a", "b"], () => {
        planAtApply = readMigrationJournal(configDir).pending.demo?.items;
        throw new Error("crash");
      })
    ).toThrow("crash");
    expect(planAtApply).toEqual(["a", "b"]);
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).toEqual([]);
    expect(journal.pending.demo?.items).toEqual(["a", "b"]);
  });

  it("records completion and the inputs it left untouched", () => {
    const configDir = makeTempDirSync("mokun-migrations-");
    runJournaled({ configDir }, "demo", ["a"], () => ["a"]);
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).toEqual(["demo"]);
    expect(journal.pending).toEqual({});
    expect(journal.skipped).toEqual({ demo: ["a"] });
  });
});
