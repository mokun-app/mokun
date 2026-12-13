import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { defaultSettings, getSessionsDir, listSessions, saveSession } from "@mokun/runtime";
import { getGlobalConfigDirFromEnv } from "@mokun/core";

import { chatWorkspaceDir } from "./chat-project-index.js";
import { migrationJournalPath, readMigrationJournal } from "./migrations-journal.js";
import {
  PAGE_SIDECARS_MIGRATION_ID,
  ROOTLESS_SESSIONS_MIGRATION_ID,
  runSessionStoreSweeps
} from "./migrations-session-sweeps.js";

const previousHome = process.env.HOME;
let configDir: string;
let sessionsDir: string;

beforeEach(() => {
  const home = makeTempDirSync("mokun-sweeps-");
  process.env.HOME = home;
  configDir = getGlobalConfigDirFromEnv({ homeDir: home });
  sessionsDir = getSessionsDir();
  mkdirSync(sessionsDir, { recursive: true });
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

const message = { role: "user" as const, text: "hello", createdAt: 1 };

/** Stores a chat under `root`, then blanks the root column the way an old build left it. */
function storeSession(id: string, root: string, options: { rootless: boolean }): void {
  saveSession(id, { messages: [message] }, defaultSettings, root);
  if (!options.rootless) return;
  const db = new DatabaseSync(path.join(sessionsDir, "sessions.db"));
  try {
    db.prepare("UPDATE sessions SET workspace_root = NULL, project_name = 'old' WHERE id = ?").run(
      id
    );
  } finally {
    db.close();
  }
}

function rootOf(id: string): string | undefined {
  return listSessions().find((session) => session.id === id)?.workspaceRoot;
}

const run = (extra: { beforeApply?: (id: string) => void } = {}) =>
  runSessionStoreSweeps({ configDir, sessionsDirs: [sessionsDir], ...extra });

describe("rootless sessions sweep", () => {
  it("gives rootless chats the shared chat space, keeps the pre-image, leaves rooted chats alone", () => {
    storeSession("lost", "/projects/a", { rootless: true });
    storeSession("kept", "/projects/b", { rootless: false });
    run();

    const shared = path.resolve(chatWorkspaceDir(configDir));
    expect(rootOf("lost")).toBe(shared);
    expect(rootOf("kept")).toBe(path.resolve("/projects/b"));
    expect(readMigrationJournal(configDir).completed).toContain(ROOTLESS_SESSIONS_MIGRATION_ID);
    const backups = path.join(configDir, "migration-backups", ROOTLESS_SESSIONS_MIGRATION_ID);
    const preImage = JSON.parse(readFileSync(path.join(backups, readdirSync(backups)[0]!), "utf8"));
    expect(preImage).toEqual([{ id: "lost", projectName: "old" }]);
  });

  it("running twice changes nothing the second time", () => {
    storeSession("lost", "/projects/a", { rootless: true });
    run();
    storeSession("later", "/projects/c", { rootless: true });
    run();
    // Completed: a chat blanked afterwards is not swept again.
    expect(rootOf("later")).toBeUndefined();
  });

  it("converges after a crash between the journaled plan and the write", () => {
    storeSession("lost", "/projects/a", { rootless: true });
    run({
      beforeApply: () => {
        throw new Error("simulated crash");
      }
    });
    expect(rootOf("lost")).toBeUndefined();
    const journal = readMigrationJournal(configDir);
    expect(journal.completed).not.toContain(ROOTLESS_SESSIONS_MIGRATION_ID);
    expect(journal.pending[ROOTLESS_SESSIONS_MIGRATION_ID]?.items).toEqual(["lost"]);

    run();
    expect(rootOf("lost")).toBe(path.resolve(chatWorkspaceDir(configDir)));
    expect(readMigrationJournal(configDir).pending).toEqual({});
  });

  it("completes without a database and when every chat already has a root", () => {
    run();
    expect(readMigrationJournal(configDir).completed).toContain(ROOTLESS_SESSIONS_MIGRATION_ID);
    expect(existsSync(path.join(sessionsDir, "sessions.db"))).toBe(false);
  });

  it("treats an unreadable journal as nothing completed and still converges", () => {
    storeSession("lost", "/projects/a", { rootless: true });
    writeFileSync(migrationJournalPath(configDir), "{not json");
    run();
    expect(rootOf("lost")).toBe(path.resolve(chatWorkspaceDir(configDir)));
  });
});

describe("page-store sidecar sweep", () => {
  const sidecars = ["a.json.pages.sqlite", "a.json.pages.sqlite-wal", "a.json.pages.sqlite-shm"];

  it("unlinks the orphaned sidecars and nothing else", () => {
    for (const name of [...sidecars, "a.json", "a.events.jsonl", "sessions.db"]) {
      writeFileSync(path.join(sessionsDir, name), "x");
    }
    run();
    expect(readdirSync(sessionsDir).sort()).toEqual(["a.events.jsonl", "a.json", "sessions.db"]);
    expect(readMigrationJournal(configDir).completed).toContain(PAGE_SIDECARS_MIGRATION_ID);
  });

  it("keeps the plan pending after a crash and finishes on the next start", () => {
    writeFileSync(path.join(sessionsDir, sidecars[0]!), "x");
    run({
      beforeApply: (id) => {
        if (id === PAGE_SIDECARS_MIGRATION_ID) throw new Error("simulated crash");
      }
    });
    expect(existsSync(path.join(sessionsDir, sidecars[0]!))).toBe(true);
    expect(readMigrationJournal(configDir).pending[PAGE_SIDECARS_MIGRATION_ID]?.items).toEqual([
      path.join(sessionsDir, sidecars[0]!)
    ]);
    run();
    expect(existsSync(path.join(sessionsDir, sidecars[0]!))).toBe(false);
  });

  it("leaves a sidecar it cannot remove in place and retries next start", () => {
    // A directory under a sidecar name cannot be unlinked as a file.
    const stubborn = path.join(sessionsDir, "b.json.pages.sqlite-journal");
    mkdirSync(stubborn);
    run();
    expect(existsSync(stubborn)).toBe(true);
    expect(readMigrationJournal(configDir).completed).not.toContain(PAGE_SIDECARS_MIGRATION_ID);
  });

  it("is a no-op for a missing sessions directory", () => {
    runSessionStoreSweeps({ configDir, sessionsDirs: [path.join(configDir, "missing")] });
    expect(readMigrationJournal(configDir).completed).toContain(PAGE_SIDECARS_MIGRATION_ID);
  });
});
