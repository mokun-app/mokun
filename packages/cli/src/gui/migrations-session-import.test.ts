import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { getGlobalConfigDirFromEnv } from "@mokun/core";
import { getSessionsDir } from "@mokun/runtime";

import { readMigrationJournal } from "./migrations-journal.js";
import {
  SESSIONS_JSON_IMPORT_MIGRATION_ID,
  runSessionArchiveImport
} from "./migrations-session-sweeps.js";

const previousHome = process.env.HOME;
let configDir: string;
let sessionsDir: string;
let legacyDir: string;

beforeEach(() => {
  const home = makeTempDirSync("mokun-json-import-");
  process.env.HOME = home;
  configDir = getGlobalConfigDirFromEnv({ homeDir: home });
  sessionsDir = getSessionsDir();
  legacyDir = path.join(home, ".mokun", "sessions");
  mkdirSync(sessionsDir, { recursive: true });
  mkdirSync(legacyDir, { recursive: true });
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

function writeArchive(dir: string, id: string, extra: Record<string, unknown> = {}): string {
  const data = {
    id,
    messages: [{ role: "user", text: `hello ${id}`, createdAt: 1 }],
    settings: {},
    createdAt: 1000,
    updatedAt: 2000,
    ...extra
  };
  const file = path.join(dir, `${id}.json`);
  writeFileSync(file, JSON.stringify({ schemaVersion: 1, data }));
  return file;
}

function storedIds(): string[] {
  const db = new DatabaseSync(path.join(sessionsDir, "sessions.db"), { readOnly: true });
  try {
    return (db.prepare("SELECT id FROM sessions ORDER BY id").all() as Array<{ id: string }>).map(
      (row) => row.id
    );
  } finally {
    db.close();
  }
}

const backupRoot = () =>
  path.join(configDir, "migration-backups", SESSIONS_JSON_IMPORT_MIGRATION_ID);
const backedUp = (): string[] =>
  existsSync(backupRoot())
    ? readdirSync(backupRoot(), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .sort()
    : [];
const run = (extra: { beforeApply?: (id: string) => void } = {}) =>
  runSessionArchiveImport({ configDir, sessionsDirs: [sessionsDir, legacyDir], ...extra });

describe("sessions-json-import-v1", () => {
  it("imports both directories, moves the files into the backup folder and journals completion", () => {
    const first = writeArchive(sessionsDir, "alpha");
    const second = writeArchive(legacyDir, "beta", { workspaceRoot: "/projects/invented" });
    const before = [readFileSync(first, "utf8"), readFileSync(second, "utf8")];
    run();

    expect(storedIds()).toEqual(["alpha", "beta"]);
    expect(existsSync(first) || existsSync(second)).toBe(false);
    expect(backedUp()).toEqual(["alpha.json", "beta.json"]);
    const copies = readdirSync(backupRoot(), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), "utf8"))
      .sort();
    expect(copies).toEqual([...before].sort());
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).toContain(SESSIONS_JSON_IMPORT_MIGRATION_ID);
    expect(journal.skipped).toBeUndefined();
  });

  it("is skipped once completed, and a replay over converted data changes nothing", () => {
    writeArchive(sessionsDir, "alpha");
    run();
    const planted = writeArchive(sessionsDir, "late");
    run();
    expect(existsSync(planted)).toBe(true);
    expect(storedIds()).toEqual(["alpha"]);
  });

  it("keeps the journaled plan and every file when it stops after planning, then converges", () => {
    const file = writeArchive(sessionsDir, "alpha");
    run({
      beforeApply: () => {
        throw new Error("simulated crash");
      }
    });
    expect(existsSync(file)).toBe(true);
    expect(backedUp()).toEqual([]);
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).not.toContain(SESSIONS_JSON_IMPORT_MIGRATION_ID);
    expect(journal.pending[SESSIONS_JSON_IMPORT_MIGRATION_ID]?.items).toEqual([file]);

    run();
    expect(existsSync(file)).toBe(false);
    expect(storedIds()).toEqual(["alpha"]);
    expect(readMigrationJournal(configDir).pending).toEqual({});
  });

  it("keeps a file whose chat the database already holds, and the database row wins", () => {
    writeArchive(sessionsDir, "alpha", { title: "from the file" });
    run();
    // The row now exists; a second archive of the same id is moved without replacing it.
    const journal = readMigrationJournal(configDir);
    writeFileSync(
      path.join(configDir, "startup-migrations.json"),
      JSON.stringify({ schemaVersion: 1, completed: [], pending: {}, skipped: journal.skipped })
    );
    const again = writeArchive(legacyDir, "alpha", { title: "older copy" });
    run();
    expect(existsSync(again)).toBe(false);
    const db = new DatabaseSync(path.join(sessionsDir, "sessions.db"), { readOnly: true });
    try {
      const row = db.prepare("SELECT title FROM sessions WHERE id = 'alpha'").get() as {
        title: string;
      };
      expect(row.title).toBe("from the file");
    } finally {
      db.close();
    }
  });

  it("never overwrites a pre-image: a different file under a taken name stays and is listed", () => {
    writeArchive(sessionsDir, "alpha", { title: "first" });
    run();
    writeFileSync(
      path.join(configDir, "startup-migrations.json"),
      JSON.stringify({ schemaVersion: 1, completed: [], pending: {} })
    );
    const clash = writeArchive(sessionsDir, "alpha", { title: "second, longer content" });
    run();
    expect(existsSync(clash)).toBe(true);
    expect(readMigrationJournal(configDir).skipped?.[SESSIONS_JSON_IMPORT_MIGRATION_ID]).toEqual([
      clash
    ]);
  });

  it("leaves an unreadable file where it is, lists it in the journal and moves the rest", () => {
    const good = writeArchive(sessionsDir, "alpha");
    const broken = path.join(sessionsDir, "broken.json");
    writeFileSync(broken, "{ not json");
    const note = path.join(sessionsDir, "notes.txt");
    writeFileSync(note, "keep me");
    run();

    expect(existsSync(good)).toBe(false);
    expect(readFileSync(broken, "utf8")).toBe("{ not json");
    expect(readFileSync(note, "utf8")).toBe("keep me");
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).toContain(SESSIONS_JSON_IMPORT_MIGRATION_ID);
    expect(journal.skipped?.[SESSIONS_JSON_IMPORT_MIGRATION_ID]).toEqual([broken]);
    expect(storedIds()).toEqual(["alpha"]);
  });

  it("completes without any archive", () => {
    run();
    expect(readMigrationJournal(configDir).completed).toContain(SESSIONS_JSON_IMPORT_MIGRATION_ID);
  });
});
