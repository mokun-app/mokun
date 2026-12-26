/**
 * The session database is shared by the code and chat runtimes (two processes,
 * one file). These tests run real child processes against one temp HOME.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import {
  getSessionsDir,
  listSessions,
  loadSession,
  readSession,
  saveSession
} from "./session-store.js";
import { defaultSettings } from "../agent/theme.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const storeModule = pathToFileURL(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "session-store.ts")
).href;
const settingsModule = pathToFileURL(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "agent", "theme.ts")
).href;

const previousHome = process.env.HOME;
let home: string;

beforeEach(async () => {
  home = await makeTempDir("mokun-session-db-");
  process.env.HOME = home;
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

interface ChildResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Run `body` (ESM, top-level await) in a fresh process on the temp HOME. */
function runChild(body: string): Promise<ChildResult> {
  const source = `
    import { saveSession, updateSessionRecord, listSessions, loadSession } from ${JSON.stringify(storeModule)};
    import { defaultSettings } from ${JSON.stringify(settingsModule)};
    ${body}
  `;
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", source],
      { cwd: repoRoot, env: { ...process.env, HOME: home, NODE_NO_WARNINGS: "1" } }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

function writerBody(tag: string, count: number): string {
  return `
    let failed = 0;
    const errors = [];
    for (let i = 0; i < ${count}; i += 1) {
      try {
        saveSession(
          ${JSON.stringify(tag)} + "-" + i,
          { messages: [{ role: "user", text: "hello " + i, createdAt: Date.now() }] },
          defaultSettings
        );
      } catch (error) {
        failed += 1;
        errors.push(String(error && error.message));
      }
    }
    console.log(JSON.stringify({ failed, errors: errors.slice(0, 3) }));
  `;
}

describe("sessions.db with two processes on one HOME", () => {
  it("loses no save to 'database is locked' while two processes write (first run included)", async () => {
    const [a, b] = await Promise.all([
      runChild(writerBody("alpha", 80)),
      runChild(writerBody("beta", 80))
    ]);
    expect(a.stderr).toBe("");
    expect(b.stderr).toBe("");
    expect(JSON.parse(a.stdout.trim())).toEqual({ failed: 0, errors: [] });
    expect(JSON.parse(b.stdout.trim())).toEqual({ failed: 0, errors: [] });
    expect(listSessions()).toHaveLength(160);
  }, 120_000);
});

describe("read-modify-write on one chat from two processes", () => {
  const incrementBody = (count: number) => `
    let applied = 0;
    for (let i = 0; i < ${count}; i += 1) {
      if (updateSessionRecord("shared", (data) => ((data.counter = (data.counter ?? 0) + 1), true))) applied += 1;
    }
    console.log(JSON.stringify({ applied }));
  `;

  it("applies every update exactly once and counts every write in rev", async () => {
    saveSession(
      "shared",
      { messages: [{ role: "user", text: "start", createdAt: 1 }] },
      defaultSettings
    );
    const [a, b] = await Promise.all([runChild(incrementBody(60)), runChild(incrementBody(60))]);
    expect(JSON.parse(a.stdout.trim())).toEqual({ applied: 60 });
    expect(JSON.parse(b.stdout.trim())).toEqual({ applied: 60 });
    expect((readSession("shared") as unknown as { counter: number }).counter).toBe(120);
    const db = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"), { readOnly: true });
    try {
      expect(db.prepare("SELECT rev FROM sessions WHERE id = 'shared'").get()).toEqual({
        rev: 121
      });
    } finally {
      db.close();
    }
  }, 120_000);

  it("leaves one whole, gap-free transcript when two processes save the same chat", async () => {
    const appendBody = (tag: string) => `
      const base = Date.now();
      for (let i = 0; i < 25; i += 1) {
        const current = loadSession("shared-chat");
        const messages = current ? current.messages : [];
        saveSession(
          "shared-chat",
          { messages: [...messages, { role: "user", text: ${JSON.stringify(tag)} + i, createdAt: base + i }] },
          defaultSettings
        );
      }
    `;
    await Promise.all([runChild(appendBody("a")), runChild(appendBody("b"))]);
    const messages = loadSession("shared-chat")?.messages ?? [];
    // Each save replaces the transcript with what that process read; the
    // store only guarantees a consistent, gap-free row set — never a torn one.
    expect(messages.length).toBeGreaterThanOrEqual(25);
    expect(messages.every((message) => typeof message.text === "string")).toBe(true);
    const db = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"), { readOnly: true });
    try {
      const seqs = db
        .prepare("SELECT seq FROM messages WHERE session_id = 'shared-chat' ORDER BY seq")
        .all() as Array<{ seq: number }>;
      expect(seqs.map((row) => row.seq)).toEqual(seqs.map((_, index) => index));
    } finally {
      db.close();
    }
  }, 120_000);
});

describe("JSON import racing a save in a peer process", () => {
  it("never lets a late import overwrite a row the peer already saved", async () => {
    const dir = getSessionsDir();
    mkdirSync(dir, { recursive: true });
    const total = 150;
    for (let i = 0; i < total; i += 1) {
      const data = {
        id: `legacy-${i}`,
        messages: [{ role: "user", text: `message ${i}`, createdAt: 1 }],
        settings: {},
        createdAt: 1,
        updatedAt: 2
      };
      writeFileSync(path.join(dir, `legacy-${i}.json`), JSON.stringify({ schemaVersion: 1, data }));
    }
    const lister = `console.log(JSON.stringify({ listed: listSessions().length }));`;
    const editor = `
      let marked = 0;
      for (let i = 0; i < ${total}; i += 1) {
        if (updateSessionRecord("legacy-" + i, (data) => ((data.marked = true), true))) marked += 1;
      }
      console.log(JSON.stringify({ marked }));
    `;
    const [a, b] = await Promise.all([runChild(lister), runChild(editor)]);
    expect(JSON.parse(a.stdout.trim())).toEqual({ listed: total });
    expect(JSON.parse(b.stdout.trim())).toEqual({ marked: total });
    const db = new DatabaseSync(path.join(dir, "sessions.db"), { readOnly: true });
    try {
      const unmarked = db
        .prepare("SELECT id FROM sessions WHERE record_json NOT LIKE '%\"marked\":true%'")
        .all();
      expect(unmarked).toEqual([]);
    } finally {
      db.close();
    }
  }, 120_000);
});

describe("sessions.db written by an earlier build", () => {
  /** A database with `git_branch` where the current schema has `branch_name`. */
  function writeLegacyDb(userVersion: number): void {
    const dir = getSessionsDir();
    mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(path.join(dir, "sessions.db"));
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY, title TEXT, workspace_root TEXT, project_name TEXT,
        repo_root TEXT, worktree_path TEXT, git_branch TEXT,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, archived_at INTEGER,
        pinned_at INTEGER, message_count INTEGER NOT NULL, byte_size INTEGER NOT NULL,
        rev INTEGER NOT NULL, activity_hashes TEXT NOT NULL, record_json TEXT NOT NULL
      );
      CREATE TABLE messages (
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL, restore_index INTEGER, order_value REAL NOT NULL,
        role TEXT NOT NULL, created_at INTEGER NOT NULL, message_json TEXT NOT NULL,
        PRIMARY KEY (session_id, seq)
      ) WITHOUT ROWID;
      CREATE TABLE session_imports (
        path TEXT PRIMARY KEY, mtime_ms REAL NOT NULL, size INTEGER NOT NULL,
        needs_sanitize INTEGER NOT NULL DEFAULT 0
      );
    `);
    db.prepare(
      `INSERT INTO sessions VALUES ('legacy-chat', 'Old chat', NULL, NULL, NULL, NULL,
        'feature/x', 1000, 2000, NULL, NULL, 0, 2, 1, '[]', '{"settings":{}}')`
    ).run();
    db.exec(`PRAGMA user_version = ${userVersion};`);
    db.close();
  }

  it.each([1, 2])("renames git_branch to branch_name from user_version %i", (version) => {
    writeLegacyDb(version);
    expect(listSessions().find((s) => s.id === "legacy-chat")?.gitBranch).toBe("feature/x");
    saveSession(
      "legacy-chat",
      { messages: [{ role: "user", text: "hi", createdAt: 3000 }], gitBranch: "feature/y" },
      defaultSettings
    );
    expect(loadSession("legacy-chat")?.gitBranch).toBe("feature/y");
  });

  it("migrates once when two processes open the old file together", async () => {
    writeLegacyDb(1);
    const probe = `
      const sessions = listSessions();
      console.log(JSON.stringify(sessions.map((s) => s.gitBranch)));
    `;
    const results = await Promise.all([runChild(probe), runChild(probe), runChild(probe)]);
    for (const result of results) {
      expect(result.stderr).toBe("");
      expect(JSON.parse(result.stdout.trim())).toEqual(["feature/x"]);
    }
  }, 60_000);
});
