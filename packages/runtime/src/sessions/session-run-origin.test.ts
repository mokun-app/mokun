import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { orderSessionList } from "./session-list-filing.js";
import {
  applySessionOpened,
  readSessionRunOrigin,
  readSessionRunOriginColumns
} from "./session-run-origin.js";
import {
  defaultSettings,
  getSessionsDir,
  listSessions,
  loadSession,
  saveSession,
  setSessionOrigin,
  markSessionOpened
} from "../agent/theme.js";
import { setSessionHeadless } from "./session-run-origin-store.js";

const ROOT = "/tmp/run-origin-project";
const hello = [{ role: "user", text: "hello", createdAt: 1 }];

describe("run origin normalization", () => {
  it("drops garbage and keeps a well-formed origin", () => {
    expect(readSessionRunOrigin({ origin: { agent: "", trigger: "mention" } })).toEqual({});
    expect(readSessionRunOrigin({ origin: { agent: "digest", trigger: "cron" } })).toEqual({});
    expect(readSessionRunOrigin({ openedAt: "not a date" })).toEqual({});
    expect(
      readSessionRunOrigin({
        origin: { agent: "digest", trigger: "schedule", scheduledFor: "2026-03-02T07:00:00.000Z" },
        openedAt: "2026-03-02T07:05:00.000Z"
      })
    ).toEqual({
      origin: { agent: "digest", trigger: "schedule", scheduledFor: "2026-03-02T07:00:00.000Z" },
      openedAt: "2026-03-02T07:05:00.000Z"
    });
  });

  it("keeps dryRun only when it is exactly true", () => {
    const base = { agent: "digest", trigger: "test" };
    expect(readSessionRunOrigin({ origin: { ...base, dryRun: true } }).origin).toEqual({
      ...base,
      dryRun: true
    });
    for (const dryRun of [false, "true", 1]) {
      expect(readSessionRunOrigin({ origin: { ...base, dryRun } }).origin).toEqual(base);
    }
  });

  it("keeps the trigger facts of a run and drops malformed ones", () => {
    const base = { agent: "digest", trigger: "folder" };
    const newFiles = ["/in/a.pdf", '/in/quote "b" <c>.pdf'];
    expect(
      readSessionRunOrigin({ origin: { ...base, newFiles, extraText: "  for Monday " } }).origin
    ).toEqual({ ...base, newFiles, extraText: "for Monday" });
    expect(
      readSessionRunOrigin({ origin: { ...base, newFiles: [1, ""], extraText: 7 } }).origin
    ).toEqual(base);
    expect(readSessionRunOrigin({ origin: { ...base, newFiles: "/in/a.pdf" } }).origin).toEqual(
      base
    );
    const many = Array.from({ length: 500 }, (_, index) => `/in/${index}.pdf`);
    expect(readSessionRunOrigin({ origin: { ...base, newFiles: many } }).origin?.newFiles).toEqual(
      many.slice(0, 200)
    );
  });

  it("reads an unparsable origin column as absent", () => {
    expect(readSessionRunOriginColumns({ originJson: "{oops", openedAt: null })).toEqual({});
  });

  it("reads headless only when it is exactly true", () => {
    expect(readSessionRunOrigin({ headless: true })).toEqual({ headless: true });
    for (const headless of [false, "true", 1]) {
      expect(readSessionRunOrigin({ headless })).toEqual({});
    }
  });

  it("stamps openedAt only for a run or headless chat, once", () => {
    expect(applySessionOpened({}, new Date(5))).toBe(false);
    expect(applySessionOpened({ headless: true }, new Date(5))).toBe(true);
    const run = { origin: { agent: "digest", trigger: "manual" as const } };
    expect(applySessionOpened(run, new Date(5))).toBe(true);
    expect(applySessionOpened(run, new Date(9))).toBe(false);
  });
});

describe("run origin persistence", () => {
  const previousHome = process.env.HOME;

  beforeEach(() => {
    process.env.HOME = makeTempDirSync("mokun-run-origin-");
    mkdirSync(getSessionsDir(), { recursive: true });
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  const save = (id: string, messages = hello) =>
    saveSession(id, { messages }, defaultSettings, ROOT);

  it("round-trips through the record and the list, and survives later saves", () => {
    save("run-a");
    expect(setSessionOrigin("run-a", { agent: "digest", trigger: "mention" })).toBe(true);
    const updatedAt = loadSession("run-a")?.updatedAt;

    save("run-a", [...hello, { role: "assistant", text: "done", createdAt: 2 }]);
    const origin = { agent: "digest", trigger: "mention" };
    expect(loadSession("run-a")?.origin).toEqual(origin);
    expect(listSessions(ROOT).find((row) => row.id === "run-a")?.origin).toEqual(origin);
    expect(loadSession("run-a")?.updatedAt).toBeGreaterThanOrEqual(updatedAt ?? 0);
  });

  it("keeps origin on the sessions the IPC list returns", () => {
    save("run-b");
    save("plain");
    setSessionOrigin("run-b", {
      agent: "digest",
      trigger: "schedule",
      scheduledFor: "2026-03-02T07:00:00.000Z"
    });
    const rows = orderSessionList(listSessions(ROOT));
    expect(rows.find((row) => row.id === "run-b")?.origin?.scheduledFor).toBe(
      "2026-03-02T07:00:00.000Z"
    );
    expect(rows.find((row) => row.id === "plain")).not.toHaveProperty("origin");
  });

  it("carries the trigger facts through apply, later saves and the list", () => {
    const origin = {
      agent: "digest",
      trigger: "folder" as const,
      newFiles: ["/in/a.pdf", "/in/b.pdf"],
      extraText: "only EU"
    };
    save("run-facts");
    expect(setSessionOrigin("run-facts", origin)).toBe(true);
    save("run-facts", [...hello, { role: "assistant", text: "done", createdAt: 2 }]);
    expect(loadSession("run-facts")?.origin).toEqual(origin);
    expect(listSessions(ROOT).find((row) => row.id === "run-facts")?.origin).toEqual(origin);
  });

  it("refuses an unknown chat and a malformed origin", () => {
    expect(setSessionOrigin("nobody", { agent: "digest", trigger: "manual" })).toBe(false);
    save("run-c");
    expect(setSessionOrigin("run-c", { agent: "", trigger: "manual" })).toBe(false);
    expect(setSessionOrigin("run-c", { agent: "digest", trigger: "manual" })).toBe(true);
    expect(setSessionOrigin("run-c", { agent: "digest", trigger: "manual" })).toBe(true);
  });

  it("stamps openedAt once, on run chats only, without moving recency", () => {
    save("run-d");
    save("plain");
    setSessionOrigin("run-d", { agent: "digest", trigger: "folder" });
    const updatedAt = loadSession("run-d")?.updatedAt;

    expect(markSessionOpened("plain")).toBe(false);
    expect(markSessionOpened("run-d", new Date("2026-03-02T08:00:00.000Z"))).toBe(true);
    expect(markSessionOpened("run-d", new Date("2026-03-03T08:00:00.000Z"))).toBe(false);
    const stored = loadSession("run-d");
    expect(stored?.openedAt).toBe("2026-03-02T08:00:00.000Z");
    expect(stored?.updatedAt).toBe(updatedAt);
    expect(listSessions(ROOT).find((row) => row.id === "run-d")?.openedAt).toBe(
      "2026-03-02T08:00:00.000Z"
    );
    expect(markSessionOpened("nobody")).toBe(false);
  });

  it("keeps headless through later saves and the list, and stamps its first opening", () => {
    expect(setSessionHeadless("nobody")).toBe(false);
    save("script");
    save("plain");
    const updatedAt = loadSession("script")?.updatedAt;
    expect(setSessionHeadless("script")).toBe(true);
    expect(setSessionHeadless("script")).toBe(true);
    expect(loadSession("script")?.updatedAt).toBe(updatedAt);
    save("script", [...hello, { role: "assistant", text: "done", createdAt: 2 }]);

    const rows = orderSessionList(listSessions(ROOT));
    expect(rows.find((row) => row.id === "script")?.headless).toBe(true);
    expect(rows.find((row) => row.id === "plain")).not.toHaveProperty("headless");
    expect(markSessionOpened("script", new Date("2026-03-02T08:00:00.000Z"))).toBe(true);
    expect(loadSession("script")).toMatchObject({
      headless: true,
      openedAt: "2026-03-02T08:00:00.000Z"
    });
  });

  it("adds the headless column to a database of the current schema version", () => {
    save("earlier");
    const db = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"));
    db.exec("ALTER TABLE sessions DROP COLUMN headless");
    db.close();
    // Another HOME and back: the shared handle is reopened on the changed file.
    const home = process.env.HOME;
    process.env.HOME = makeTempDirSync("mokun-run-origin-other-");
    listSessions();
    process.env.HOME = home;

    expect(setSessionHeadless("earlier")).toBe(true);
    expect(listSessions(ROOT).find((row) => row.id === "earlier")?.headless).toBe(true);
  });

  it("loads a version 3 database without the origin columns unchanged", () => {
    const dir = getSessionsDir();
    const db = new DatabaseSync(path.join(dir, "sessions.db"));
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY, title TEXT, workspace_root TEXT, project_name TEXT,
        repo_root TEXT, worktree_path TEXT, branch_name TEXT,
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
      INSERT INTO sessions VALUES ('old-chat', 'Old chat', NULL, NULL, NULL, NULL,
        NULL, 1000, 2000, NULL, NULL, 0, 2, 1, '[]', '{"settings":{}}');
      PRAGMA user_version = 3;
    `);
    db.close();

    const old = listSessions().find((row) => row.id === "old-chat");
    expect(old?.title).toBe("Old chat");
    expect(old).not.toHaveProperty("origin");
    expect(old).not.toHaveProperty("openedAt");
    expect(setSessionOrigin("old-chat", { agent: "digest", trigger: "test" })).toBe(true);
    expect(listSessions().find((row) => row.id === "old-chat")?.origin?.trigger).toBe("test");
  });
});
