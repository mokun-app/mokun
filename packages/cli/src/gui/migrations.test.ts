import {
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getGlobalConfigDirFromEnv } from "@mokun/core";
import { makeTempDirSync } from "@mokun/core/test-support";
import { MemoryStore, defaultSettings, saveSession } from "@mokun/runtime";

import { hashWorkspace, legacyHashWorkspace } from "./lockfile.js";
import {
  MEMORY_HASH_MIGRATION_ID,
  MEMORY_HASH_V2_MIGRATION_ID,
  runSessionCredentialScrub,
  runStartupMigrations,
  sessionCredentialScrubId
} from "./migrations.js";
import { MEMORY_SCOPE_MIGRATION_ID } from "./memory-scope-migration.js";
import { migrationJournalPath, readMigrationJournal } from "./migrations-journal.js";
import { MCP_OAUTH_RENAME_MIGRATION_ID } from "./migrations-mcp-oauth.js";
import { PROVIDER_FLAT_FIELDS_MIGRATION_ID } from "./migrations-provider-fields.js";
import {
  PAGE_SIDECARS_MIGRATION_ID,
  ROOTLESS_SESSIONS_MIGRATION_ID,
  SESSIONS_JSON_IMPORT_MIGRATION_ID
} from "./migrations-session-sweeps.js";

/**
 * A config dir with one project and a memory recorded under the raw-string hash of its root.
 * The root is a symlink, so its raw hash differs from the canonical one on every platform
 * (a temp dir is only a symlinked path on macOS).
 */
function seed() {
  const configDir = makeTempDirSync("mokun-migrations-");
  const real = path.join(configDir, "Chat Projects", "Projects", "research-350910");
  mkdirSync(real, { recursive: true });
  const root = path.join(configDir, "research-link");
  symlinkSync(real, root);
  writeFileSync(
    path.join(configDir, "Chat Projects", "index.json"),
    JSON.stringify({ projects: [{ id: "p1", name: "Research", rootPath: root }] })
  );
  const dbPath = path.join(configDir, "memories.db");
  // Real schema through the memory-store owner (raw table SQL stays there).
  const store = new MemoryStore({ dbPath });
  const memoryId = store.create({
    workspaceHash: legacyHashWorkspace(root),
    sessionId: "s1",
    category: "decision",
    topic: "seed",
    content: "seeded memory"
  }).id;
  store.close();
  return { configDir, sessionsDirs: [path.join(configDir, "sessions")], dbPath, memoryId, root };
}

function memoryHash(env: { dbPath: string; memoryId: string }): string {
  const store = new MemoryStore({ dbPath: env.dbPath });
  try {
    return store.getById(env.memoryId)?.workspaceHash ?? "";
  } finally {
    store.close();
  }
}

describe("startup migrations", () => {
  it("normalizes memory hashes once and journals every migration", () => {
    const env = seed();
    runStartupMigrations(env);

    expect(memoryHash(env)).toBe(hashWorkspace(env.root));
    const journal = readMigrationJournal(env.configDir);
    expect(journal.completed).toEqual([
      SESSIONS_JSON_IMPORT_MIGRATION_ID,
      MEMORY_HASH_MIGRATION_ID,
      MEMORY_HASH_V2_MIGRATION_ID,
      MEMORY_SCOPE_MIGRATION_ID,
      ROOTLESS_SESSIONS_MIGRATION_ID,
      PAGE_SIDECARS_MIGRATION_ID,
      MCP_OAUTH_RENAME_MIGRATION_ID,
      PROVIDER_FLAT_FIELDS_MIGRATION_ID
    ]);
    expect(journal.pending).toEqual({});
  });

  it("keeps the migration out of the journal when the DB step fails, and converges next boot", () => {
    const env = seed();
    // Lock the DB for writing so the transaction fails.
    const blocker = new DatabaseSync(env.dbPath);
    blocker.exec("BEGIN EXCLUSIVE");
    runStartupMigrations(env);
    blocker.exec("ROLLBACK");
    blocker.close();
    expect(readMigrationJournal(env.configDir).completed).not.toContain(MEMORY_HASH_MIGRATION_ID);

    runStartupMigrations(env);
    expect(memoryHash(env)).toBe(hashWorkspace(env.root));
    expect(readMigrationJournal(env.configDir).completed).toContain(MEMORY_HASH_MIGRATION_ID);
  });

  it("treats an unreadable journal as nothing completed (idempotent re-run)", () => {
    const env = seed();
    runStartupMigrations(env);
    writeFileSync(migrationJournalPath(env.configDir), "{not json");
    runStartupMigrations(env);
    expect(memoryHash(env)).toBe(hashWorkspace(env.root));
    expect(readMigrationJournal(env.configDir).completed).toContain(MEMORY_HASH_MIGRATION_ID);
  });
});

describe("runSessionCredentialScrub", () => {
  function writeSessionWithSecret(dir: string, id: string, secret: string): string {
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${id}.json`);
    writeFileSync(
      file,
      JSON.stringify({
        id,
        createdAt: 1,
        updatedAt: 1,
        settings: { openRouterApiKey: secret },
        messages: [{ role: "user", text: "hi", createdAt: 1 }]
      })
    );
    return file;
  }

  it("scrubs each sessions directory once, then never scans it again", () => {
    const configDir = makeTempDirSync("mokun-scrub-");
    const sessionsDir = path.join(configDir, "sessions");
    const first = writeSessionWithSecret(sessionsDir, "s1", "old-build-secret");

    expect(runSessionCredentialScrub({ configDir, sessionsDirs: [sessionsDir] })).toBe(1);
    expect(readFileSync(first, "utf8")).not.toContain("old-build-secret");
    expect(readMigrationJournal(configDir).completed).toContain(
      sessionCredentialScrubId(sessionsDir)
    );

    // A completed directory is not read again: the per-boot scan is gone.
    const planted = writeSessionWithSecret(sessionsDir, "s2", "planted-after-scrub");
    expect(runSessionCredentialScrub({ configDir, sessionsDirs: [sessionsDir] })).toBe(0);
    expect(readFileSync(planted, "utf8")).toContain("planted-after-scrub");
  });

  it("gives a sessions path configured later its own pass", () => {
    const configDir = makeTempDirSync("mokun-scrub-");
    const defaultDir = path.join(configDir, "sessions");
    mkdirSync(defaultDir, { recursive: true });
    const customDir = path.join(configDir, "custom-sessions");

    runSessionCredentialScrub({ configDir, sessionsDirs: [defaultDir, customDir] });
    // A directory that did not exist yet stays open in the journal.
    expect(readMigrationJournal(configDir).completed).not.toContain(
      sessionCredentialScrubId(customDir)
    );

    const copiedIn = writeSessionWithSecret(customDir, "s1", "copied-in-secret");
    expect(runSessionCredentialScrub({ configDir, sessionsDirs: [defaultDir, customDir] })).toBe(1);
    expect(readFileSync(copiedIn, "utf8")).not.toContain("copied-in-secret");
    expect(readMigrationJournal(configDir).completed).toEqual([
      sessionCredentialScrubId(defaultDir),
      sessionCredentialScrubId(customDir)
    ]);
  });
});

describe("memory-hash-canonical-v2", () => {
  const previousHome = process.env.HOME;
  let configDir: string;
  let dbPath: string;
  let alias: string;
  let real: string;

  beforeEach(() => {
    const home = makeTempDirSync("mokun-memory-hash-v2-");
    process.env.HOME = home;
    configDir = getGlobalConfigDirFromEnv({ homeDir: home });
    mkdirSync(configDir, { recursive: true });
    dbPath = path.join(configDir, "memories.db");
    real = realpathSync(makeTempDirSync("mokun-workspace-"));
    alias = path.join(makeTempDirSync("mokun-alias-"), "link");
    symlinkSync(real, alias);
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  /** A session that recorded its root under the alias spelling, as older builds did. */
  function storeSessionAt(id: string, root: string): void {
    saveSession(
      id,
      { messages: [{ role: "user", text: "hi", createdAt: 1 }] },
      defaultSettings,
      real
    );
    const db = new DatabaseSync(path.join(configDir, "sessions", "sessions.db"));
    try {
      db.prepare("UPDATE sessions SET workspace_root = ? WHERE id = ?").run(root, id);
    } finally {
      db.close();
    }
  }

  function seedMemories(): { moved: string; other: string } {
    const store = new MemoryStore({ dbPath });
    const base = { sessionId: "s1", category: "decision" as const, content: "invented" };
    const moved = store.create({ ...base, workspaceHash: legacyHashWorkspace(alias), topic: "a" });
    const other = store.create({ ...base, workspaceHash: "feedfacefeedface", topic: "b" });
    store.close();
    return { moved: moved.id, other: other.id };
  }

  function rows(): Record<string, Record<string, unknown>> {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const all = db.prepare("SELECT * FROM live_memories ORDER BY id").all() as Array<
        Record<string, unknown>
      >;
      return Object.fromEntries(all.map((row) => [String(row.id), row]));
    } finally {
      db.close();
    }
  }

  const run = (extra: { beforeApply?: (id: string) => void } = {}) =>
    runStartupMigrations({ configDir, sessionsDirs: [path.join(configDir, "sessions")], ...extra });

  it("rewrites the hash of a session root, keeps a pre-image and leaves other rows alone", () => {
    storeSessionAt("s1", alias);
    const ids = seedMemories();
    const before = rows();
    run();

    const after = rows();
    expect(after[ids.moved]?.workspace_hash).toBe(hashWorkspace(alias));
    expect({ ...after[ids.moved], workspace_hash: 0 }).toEqual({
      ...before[ids.moved],
      workspace_hash: 0
    });
    expect(after[ids.other]).toEqual(before[ids.other]);
    const backupDir = path.join(configDir, "migration-backups", MEMORY_HASH_V2_MIGRATION_ID);
    const [file] = readdirSync(backupDir);
    expect(JSON.parse(readFileSync(path.join(backupDir, file!), "utf8"))).toEqual([
      { id: ids.moved, workspaceHash: legacyHashWorkspace(alias) }
    ]);
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).toContain(MEMORY_HASH_V2_MIGRATION_ID);
    expect(journal.pending).toEqual({});
  });

  it("runs twice without changing anything the second time", () => {
    storeSessionAt("s1", alias);
    seedMemories();
    run();
    const first = rows();
    run();
    expect(rows()).toEqual(first);
  });

  it("keeps the journaled plan and the old hashes when it stops after planning, then converges", () => {
    storeSessionAt("s1", alias);
    const ids = seedMemories();
    const before = rows();
    run({
      beforeApply: (id) => {
        if (id === MEMORY_HASH_V2_MIGRATION_ID) throw new Error("simulated crash");
      }
    });
    expect(rows()).toEqual(before);
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).not.toContain(MEMORY_HASH_V2_MIGRATION_ID);
    expect(journal.pending[MEMORY_HASH_V2_MIGRATION_ID]?.items).toEqual([
      `${legacyHashWorkspace(alias)} -> ${hashWorkspace(alias)}: 1`
    ]);

    run();
    expect(rows()[ids.moved]?.workspace_hash).toBe(hashWorkspace(alias));
    expect(readMigrationJournal(configDir).pending).toEqual({});
  });

  it("completes without a backup when every row already carries the canonical hash", () => {
    storeSessionAt("s1", alias);
    const store = new MemoryStore({ dbPath });
    store.create({
      workspaceHash: hashWorkspace(alias),
      sessionId: "s1",
      category: "decision",
      topic: "a",
      content: "invented"
    });
    store.close();
    const before = rows();
    run();
    expect(rows()).toEqual(before);
    expect(readMigrationJournal(configDir).completed).toContain(MEMORY_HASH_V2_MIGRATION_ID);
    expect(() =>
      readdirSync(path.join(configDir, "migration-backups", MEMORY_HASH_V2_MIGRATION_ID))
    ).toThrow();
  });

  it("changes nothing while the database is locked and converges once it is free", () => {
    storeSessionAt("s1", alias);
    const ids = seedMemories();
    const before = rows();
    const blocker = new DatabaseSync(dbPath);
    blocker.exec("BEGIN EXCLUSIVE");
    run();
    blocker.exec("ROLLBACK");
    blocker.close();
    expect(rows()).toEqual(before);
    expect(readMigrationJournal(configDir).completed).not.toContain(MEMORY_HASH_V2_MIGRATION_ID);

    run();
    expect(rows()[ids.moved]?.workspace_hash).toBe(hashWorkspace(alias));
  });
});
