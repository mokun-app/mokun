import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { runStartupMigrations } from "./migrations.js";
import { readMigrationJournal } from "./migrations-journal.js";
import { LEGACY_FORMATS_MIGRATION_ID, runLegacyFormatsSweep } from "./migrations-legacy-formats.js";

const EMPTY_PLAN = { activeEpochId: null, epochs: [] };

function setup() {
  const configDir = makeTempDirSync("mokun-legacy-formats-config-");
  const root = makeTempDirSync("mokun-legacy-formats-root-");
  return { configDir, root, opts: { configDir, sessionRoots: [root] } };
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2));
}

const readJson = (file: string): Record<string, unknown> =>
  JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;

const backupFiles = (configDir: string): string[] => {
  const dir = path.join(configDir, "migration-backups", LEGACY_FORMATS_MIGRATION_ID);
  return existsSync(dir) ? readdirSync(dir) : [];
};

describe("legacy-formats-v1", () => {
  it("lifts old plan envelopes, keeps a pre-image and lists a plan it cannot read", async () => {
    const { configDir, root, opts } = setup();
    const inline = path.join(root, ".mokun", "workplan.json");
    const wrapped = path.join(root, ".mokun", "sessions", "chat-a", "workplan.json");
    const broken = path.join(root, ".mokun", "sessions", "chat-b", "workplan.json");
    const newer = path.join(root, ".mokun", "sessions", "chat-c", "workplan.json");
    writeJson(inline, { schemaVersion: 1, ...EMPTY_PLAN });
    writeJson(wrapped, { schemaVersion: 2, data: { schemaVersion: 2, ...EMPTY_PLAN } });
    writeJson(broken, { schemaVersion: 1, epochs: "not a list" });
    writeJson(newer, { schemaVersion: 9, data: {} });
    const before = readFileSync(inline, "utf8");

    await runLegacyFormatsSweep(opts);

    expect(readJson(inline)).toEqual({
      schemaVersion: 3,
      data: { schemaVersion: 2, ...EMPTY_PLAN }
    });
    expect(readJson(wrapped).schemaVersion).toBe(3);
    expect(readJson(broken)).toEqual({ schemaVersion: 1, epochs: "not a list" });
    expect(readJson(newer).schemaVersion).toBe(9);
    expect(backupFiles(configDir)).toHaveLength(3);
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).toEqual([LEGACY_FORMATS_MIGRATION_ID]);
    expect(journal.skipped?.[LEGACY_FORMATS_MIGRATION_ID]).toEqual([broken]);
    const backupOfInline = backupFiles(configDir).find((name) => name.endsWith("-workplan.json"));
    expect(backupOfInline).toBeDefined();
    expect(
      backupFiles(configDir).some(
        (name) =>
          readFileSync(
            path.join(configDir, "migration-backups", LEGACY_FORMATS_MIGRATION_ID, name),
            "utf8"
          ) === before
      )
    ).toBe(true);
  });

  it("moves the visible office spec beside a file into .mokun/specs and leaves the rest", async () => {
    const { configDir, root, opts } = setup();
    writeFileSync(path.join(root, "report.docx"), "docx bytes");
    writeJson(path.join(root, "report.docx.spec.json"), {
      kind: "docx",
      spec: { title: "Invented" },
      updatedAt: "2026-01-01T00:00:00.000Z"
    });
    writeFileSync(path.join(root, "broken.pptx"), "pptx bytes");
    writeFileSync(path.join(root, "broken.pptx.spec.json"), "{not json");
    writeJson(path.join(root, "notes.spec.json"), { unrelated: true });

    await runLegacyFormatsSweep(opts);

    const moved = path.join(root, ".mokun", "specs", "report.docx.office.json");
    expect(readJson(moved).spec).toEqual({ title: "Invented" });
    expect(existsSync(path.join(root, "report.docx.spec.json"))).toBe(false);
    expect(readJson(moved).kind).toBe("docx");
    expect(existsSync(path.join(root, "broken.pptx.spec.json"))).toBe(true);
    expect(existsSync(path.join(root, "notes.spec.json"))).toBe(true);
    expect(readMigrationJournal(configDir).skipped?.[LEGACY_FORMATS_MIGRATION_ID]).toEqual([
      path.join(root, "broken.pptx.spec.json")
    ]);
  });

  it("changes nothing when it stops after planning, then converges and never runs again", async () => {
    const { configDir, root, opts } = setup();
    const plan = path.join(root, ".mokun", "workplan.json");
    writeJson(plan, { schemaVersion: 1, ...EMPTY_PLAN });
    const before = readFileSync(plan, "utf8");

    await runLegacyFormatsSweep({
      ...opts,
      beforeApply: () => {
        throw new Error("simulated crash");
      }
    });
    expect(readFileSync(plan, "utf8")).toBe(before);
    const stopped = readMigrationJournal(configDir);
    expect(stopped.completed).toEqual([]);
    expect(stopped.pending[LEGACY_FORMATS_MIGRATION_ID]?.items).toEqual([plan]);

    await runLegacyFormatsSweep(opts);
    expect(readJson(plan).schemaVersion).toBe(3);
    expect(readMigrationJournal(configDir).pending).toEqual({});

    writeJson(plan, { schemaVersion: 1, ...EMPTY_PLAN });
    await runLegacyFormatsSweep(opts);
    expect(readJson(plan).schemaVersion).toBe(1);
  });

  it("leaves the folders to the process that passes the session roots", async () => {
    const { configDir, root } = setup();
    const plan = path.join(root, ".mokun", "workplan.json");
    writeJson(plan, { schemaVersion: 1, ...EMPTY_PLAN });
    await runStartupMigrations({ configDir });
    expect(readJson(plan).schemaVersion).toBe(1);
    expect(readMigrationJournal(configDir).completed).not.toContain(LEGACY_FORMATS_MIGRATION_ID);
    await runStartupMigrations({ configDir, sessionRoots: [root] });
    expect(readMigrationJournal(configDir).completed).toContain(LEGACY_FORMATS_MIGRATION_ID);
  });
});
