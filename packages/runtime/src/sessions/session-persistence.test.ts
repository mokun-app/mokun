import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION } from "../agent/context-epoch/index.js";
import { DatabaseSync } from "node:sqlite";

import {
  defaultSettings,
  deleteSession,
  deleteSessionsForWorkspace,
  getSessionsDir,
  listSessions,
  loadSession,
  loadRestoredSessionMessagePage,
  loadRestoredSessionMessages,
  readSession,
  renameSession,
  saveSession
} from "../agent/theme.js";
import { makeTempDir } from "@mokun/core/test-support";
import { ensureSessionDb } from "./session-db.js";
import { restoreTodosFromSession } from "./session-restore.js";
import { buildPersistedSession } from "./session-store-persisted.js";

const previousHome = process.env.HOME;

/** Persisted facts of one row — what the store actually wrote. */
function sessionRowFacts(id: string): { rev: number; updatedAt: number } | null {
  const db = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"), { readOnly: true });
  try {
    const row = db.prepare("SELECT rev, updated_at FROM sessions WHERE id = ?").get(id) as
      { rev: number; updated_at: number } | undefined;
    return row ? { rev: row.rev, updatedAt: row.updated_at } : null;
  } finally {
    db.close();
  }
}

/** Every persisted byte of a session (record JSON + transcript rows). */
function persistedSessionBytes(id: string): string {
  const db = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"), { readOnly: true });
  try {
    const record = db.prepare("SELECT record_json FROM sessions WHERE id = ?").get(id) as
      { record_json: string } | undefined;
    const messages = db
      .prepare("SELECT message_json FROM messages WHERE session_id = ?")
      .all(id) as Array<{ message_json: string }>;
    return JSON.stringify(record) + messages.map((row) => row.message_json).join("");
  } finally {
    db.close();
  }
}

/**
 * Materialize the JSON archive copy of a saved session — what an export or a
 * legacy peer would leave beside the database — so the multi-copy delete
 * protocol has files to work on.
 */
async function writeArchiveCopy(id: string, raw?: string): Promise<string> {
  const filePath = path.join(getSessionsDir(), `${id}.json`);
  const body = raw ?? JSON.stringify({ schemaVersion: 1, data: loadSession(id) }, null, 2);
  await writeFile(filePath, body, "utf8");
  return filePath;
}

describe("session persistence", () => {
  beforeEach(async () => {
    const home = await makeTempDir("mokun-session-home-");
    process.env.HOME = home;
    await mkdir(getSessionsDir(), { recursive: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  it("does not rewrite the store when a flush changes nothing", () => {
    // A no-op save must be silent: a store write re-triggers the dir watcher,
    // whose broadcast makes the client refresh — which flushes again. The
    // save has to stay a no-op so that loop cannot start.
    const state = { messages: [{ role: "user", text: "hello", createdAt: 1 }] };
    saveSession("quiet-session", state, defaultSettings, "/tmp/project");
    const first = sessionRowFacts("quiet-session");
    expect(first).not.toBeNull();

    saveSession("quiet-session", state, defaultSettings, "/tmp/project");
    expect(sessionRowFacts("quiet-session")).toEqual(first);

    saveSession(
      "quiet-session",
      { messages: [...state.messages, { role: "assistant", text: "hi", createdAt: 2 }] },
      defaultSettings,
      "/tmp/project"
    );
    expect(sessionRowFacts("quiet-session")?.rev).toBe((first?.rev ?? 0) + 1);
  });

  it("persists active todos with the restored session", () => {
    saveSession(
      "todo-session",
      {
        messages: [{ role: "user", text: "please continue", createdAt: 1 }],
        todos: [
          { id: "todo-1", content: "Build frontend", status: "completed" },
          { id: "todo-2", content: "Run browser QA", status: "in_progress" }
        ]
      },
      defaultSettings,
      "/tmp/project"
    );

    expect(loadSession("todo-session")?.todos).toEqual([
      { id: "todo-1", content: "Build frontend", status: "completed" },
      { id: "todo-2", content: "Run browser QA", status: "in_progress" }
    ]);
  });

  it("reuses a safe restored transcript for pages until the session file changes", () => {
    saveSession(
      "paged-session",
      { messages: [{ role: "user", text: "first", createdAt: 1 }] },
      defaultSettings,
      "/tmp/project"
    );
    const loader = vi.fn(loadSession);

    const first = loadRestoredSessionMessages("paged-session", "older-paged-session", loader);
    const second = loadRestoredSessionMessages("paged-session", "older-paged-session", loader);
    expect(first).toEqual(second);
    expect(loader).toHaveBeenCalledOnce();

    saveSession(
      "paged-session",
      {
        messages: [
          { role: "user", text: "first", createdAt: 1 },
          { role: "assistant", text: "second", createdAt: 2 }
        ]
      },
      defaultSettings,
      "/tmp/project"
    );
    const updated = loadRestoredSessionMessages("paged-session", "older-paged-session", loader);
    expect(updated).toHaveLength(2);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("keeps a long restored transcript warm beyond the parsed cache limit", () => {
    saveSession(
      "long-paged-session",
      { messages: [{ role: "user", text: "x".repeat(5 * 1024 * 1024), createdAt: 1 }] },
      defaultSettings,
      "/tmp/project"
    );
    const loader = vi.fn(loadSession);

    const first = loadRestoredSessionMessages(
      "long-paged-session",
      "older-long-paged-session",
      loader
    );
    const second = loadRestoredSessionMessages(
      "long-paged-session",
      "older-long-paged-session",
      loader
    );

    expect(second).toBe(first);
    expect(loader).toHaveBeenCalledOnce();
  });

  it("pages a transcript larger than 32 MiB straight from the rows", async () => {
    const id = "oversized-paged-session";
    saveSession(
      id,
      {
        messages: [
          { role: "user", text: "older", createdAt: 1, order: 1 },
          { role: "assistant", text: "middle", createdAt: 2, order: 2 },
          { role: "user", text: "x".repeat(32 * 1024 * 1024 + 1024), createdAt: 3, order: 3 }
        ]
      },
      defaultSettings,
      "/tmp/project"
    );

    const tail = loadRestoredSessionMessagePage(id, Number.POSITIVE_INFINITY, 1, `older-${id}`);
    const previous = loadRestoredSessionMessagePage(id, 3, 1, `older-${id}`);

    expect(tail?.messages[0]?.text.length).toBe(32 * 1024 * 1024 + 1024);
    expect(previous?.messages[0]?.id).toBe(`older-${id}-2`);
    expect(previous?.olderAvailable).toBe(true);
  });

  it("readSession returns redacted data without rewriting legacy secrets on disk", async () => {
    const filePath = path.join(getSessionsDir(), "peek-only.json");
    await writeFile(
      filePath,
      JSON.stringify({
        schemaVersion: 1,
        data: {
          id: "peek-only",
          messages: [{ role: "user", text: "hello", createdAt: 1 }],
          settings: { ...defaultSettings, openRouterApiKey: "peek-secret" },
          createdAt: 1,
          updatedAt: 1
        }
      }),
      "utf8"
    );
    const before = await stat(filePath);

    expect(readSession("peek-only")?.settings.openRouterApiKey).toBe("");
    expect((await stat(filePath)).mtimeMs).toBe(before.mtimeMs);
    expect(await readFile(filePath, "utf8")).toContain("peek-secret");

    expect(loadSession("peek-only")?.settings.openRouterApiKey).toBe("");
    expect(await readFile(filePath, "utf8")).not.toContain("peek-secret");
  });

  it("redacts provider credentials from saved sessions", () => {
    saveSession(
      "redacted-session",
      { messages: [{ role: "user", text: "hello", createdAt: 1 }] },
      {
        ...defaultSettings,
        providerApiKey: "provider-secret",
        openRouterApiKey: "router-secret",
        deepSeekApiKey: "deepseek-secret"
      },
      "/tmp/project"
    );

    const persisted = persistedSessionBytes("redacted-session");
    expect(persisted).not.toContain("provider-secret");
    expect(persisted).not.toContain("router-secret");
    expect(persisted).not.toContain("deepseek-secret");
    expect(loadSession("redacted-session")?.settings.openRouterApiKey).toBe("");
  });

  it("migrates plaintext credentials out of legacy session files on load", async () => {
    const filePath = path.join(getSessionsDir(), "legacy-secret.json");
    await writeFile(
      filePath,
      JSON.stringify({
        schemaVersion: 1,
        data: {
          id: "legacy-secret",
          messages: [{ role: "user", text: "hello", createdAt: 1 }],
          settings: { ...defaultSettings, openRouterApiKey: "legacy-secret-value" },
          createdAt: 1,
          updatedAt: 1
        }
      }),
      "utf8"
    );

    expect(loadSession("legacy-secret")?.settings.openRouterApiKey).toBe("");
    expect(await readFile(filePath, "utf8")).not.toContain("legacy-secret-value");
  });

  it("rejects traversal and separator characters in session IDs", () => {
    expect(loadSession("../outside")).toBeNull();
    expect(() =>
      saveSession(
        "../outside",
        { messages: [{ role: "user", text: "escape", createdAt: 1 }] },
        defaultSettings,
        "/tmp/project"
      )
    ).toThrow("Invalid session ID");
    expect(() =>
      saveSession(
        "nested/session",
        { messages: [{ role: "user", text: "escape", createdAt: 1 }] },
        defaultSettings,
        "/tmp/project"
      )
    ).toThrow("Invalid session ID");
  });

  it("preserves assistant tool-call metadata needed to reconstruct historical todos", () => {
    saveSession(
      "tool-call-session",
      {
        messages: [
          { role: "user", text: "build this", createdAt: 1 },
          {
            role: "assistant",
            text: "",
            createdAt: 2,
            toolCalls: [
              {
                id: "call_1",
                type: "function",
                function: {
                  name: "update_todo_list",
                  arguments: JSON.stringify({
                    todos: "- [x] Read design doc\n- [-] Continue existing build"
                  })
                }
              }
            ]
          }
        ]
      },
      defaultSettings,
      "/tmp/project"
    );

    expect(loadSession("tool-call-session")?.messages[1]?.toolCalls).toEqual([
      {
        id: "call_1",
        type: "function",
        function: {
          name: "update_todo_list",
          arguments: JSON.stringify({
            todos: "- [x] Read design doc\n- [-] Continue existing build"
          })
        }
      }
    ]);
  });

  it("moves session recency on a user turn, never on the run's own output", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-30T10:00:00.000Z"));
    const ask = { role: "user", text: "build this", createdAt: 1 };
    const reply = { role: "assistant", text: "", createdAt: 2 };
    saveSession("metadata-session", { messages: [ask, reply] }, defaultSettings, "/tmp/project");
    const firstUpdatedAt = loadSession("metadata-session")?.updatedAt ?? 0;

    vi.setSystemTime(new Date("2026-06-30T10:00:01.000Z"));
    const working = [
      ask,
      {
        ...reply,
        toolCalls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "workspace_read", arguments: "{}" }
          }
        ]
      },
      { role: "tool", text: "file body", toolCallId: "call_1", createdAt: 3 },
      { role: "assistant", text: "done", createdAt: 4 }
    ];
    saveSession("metadata-session", { messages: working }, defaultSettings, "/tmp/project");
    expect(loadSession("metadata-session")?.updatedAt).toBe(firstUpdatedAt);

    vi.setSystemTime(new Date("2026-06-30T10:00:02.000Z"));
    saveSession(
      "metadata-session",
      { messages: [...working, { role: "user", text: "now polish it", createdAt: 5 }] },
      defaultSettings,
      "/tmp/project"
    );
    expect(loadSession("metadata-session")?.updatedAt).toBeGreaterThan(firstUpdatedAt);
  });

  it("preserves sticky workspace ownership across flushes into another root", () => {
    saveSession(
      "owned-session",
      { messages: [{ role: "user", text: "in project a", createdAt: 1 }] },
      defaultSettings,
      "/tmp/project-a"
    );
    saveSession(
      "owned-session",
      {
        messages: [
          { role: "user", text: "in project a", createdAt: 1 },
          { role: "assistant", text: "ok", createdAt: 2 }
        ]
      },
      defaultSettings,
      "/tmp/project-b"
    );

    const loaded = loadSession("owned-session");
    expect(loaded?.workspaceRoot).toContain("project-a");
    expect(listSessions("/tmp/project-a").map((s) => s.id)).toContain("owned-session");
    expect(listSessions("/tmp/project-b").map((s) => s.id)).not.toContain("owned-session");
  });

  it("bumps updatedAt on rename so the chat rises in the sidebar", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-30T10:00:00.000Z"));
    saveSession(
      "rename-recency",
      { messages: [{ role: "user", text: "hello", createdAt: 1 }] },
      defaultSettings,
      "/tmp/project"
    );
    const before = loadSession("rename-recency")?.updatedAt ?? 0;

    vi.setSystemTime(new Date("2026-06-30T10:00:05.000Z"));
    expect(renameSession("rename-recency", "Renamed chat")).toBe(true);
    expect(loadSession("rename-recency")?.updatedAt).toBeGreaterThan(before);
    expect(listSessions("/tmp/project")[0]?.id).toBe("rename-recency");
  });

  it("says so when a rename loses to a peer's write lock", () => {
    saveSession(
      "rename-busy",
      { messages: [{ role: "user", text: "hello", createdAt: 1 }] },
      defaultSettings
    );
    const db = ensureSessionDb();
    db.exec("PRAGMA busy_timeout = 20;");
    const peer = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      peer.exec("BEGIN IMMEDIATE");
      expect(renameSession("rename-busy", "Blocked")).toBe(false);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("session-store.updateSessionRecord")
      );
      peer.exec("COMMIT");
      expect(renameSession("rename-busy", "Free")).toBe(true);
    } finally {
      warn.mockRestore();
      peer.close();
    }
  });

  it("deletes every session for a workspace and reports their IDs, leaving others intact", async () => {
    const projectRoot = "/tmp/project-to-delete";
    const otherRoot = "/tmp/keep-me";
    saveSession(
      "doomed-a",
      { messages: [{ role: "user", text: "a", createdAt: 1 }] },
      defaultSettings,
      projectRoot
    );
    saveSession(
      "doomed-b",
      { messages: [{ role: "user", text: "b", createdAt: 2 }] },
      defaultSettings,
      projectRoot
    );
    saveSession(
      "survivor",
      { messages: [{ role: "user", text: "c", createdAt: 3 }] },
      defaultSettings,
      otherRoot
    );

    const deleted = (await deleteSessionsForWorkspace(projectRoot)).sort();

    expect(deleted).toEqual(["doomed-a", "doomed-b"]);
    expect(loadSession("doomed-a")).toBeNull();
    expect(loadSession("doomed-b")).toBeNull();
    expect(loadSession("survivor")).not.toBeNull();
    expect(listSessions(otherRoot).map((s) => s.id)).toEqual(["survivor"]);
  });

  it("deletes the conversation's task state in its workspace (not another chat's)", async () => {
    const projectRoot = await makeTempDir("mokun-session-task-state-");
    const own = path.join(projectRoot, ".mokun", "sessions", "doomed-plan");
    const other = path.join(projectRoot, ".mokun", "sessions", "kept-plan");
    await mkdir(own, { recursive: true });
    await mkdir(other, { recursive: true });
    saveSession(
      "doomed-plan",
      { messages: [{ role: "user", text: "a", createdAt: 1 }] },
      defaultSettings,
      projectRoot
    );

    expect((await deleteSession("doomed-plan")).ok).toBe(true);
    await expect(stat(own)).rejects.toThrow();
    expect((await stat(other)).isDirectory()).toBe(true);
  });

  it("deletes the events sidecar together with the session (single + per-workspace)", async () => {
    const { writeFile } = await import("node:fs/promises");
    const eventsA = path.join(getSessionsDir(), "doomed-events.events.jsonl");
    const eventsB = path.join(getSessionsDir(), "doomed-ws.events.jsonl");
    await writeFile(eventsA, '{"kind":"usage"}\n');
    await writeFile(eventsB, '{"kind":"usage"}\n');
    saveSession(
      "doomed-events",
      { messages: [{ role: "user", text: "a", createdAt: 1 }] },
      defaultSettings,
      "/tmp/ws-events"
    );
    saveSession(
      "doomed-ws",
      { messages: [{ role: "user", text: "b", createdAt: 2 }] },
      defaultSettings,
      "/tmp/ws-events"
    );

    await deleteSession("doomed-events");
    expect(loadSession("doomed-events")).toBeNull();
    await expect(stat(eventsA)).rejects.toThrow();

    await deleteSessionsForWorkspace("/tmp/ws-events");
    await expect(stat(eventsB)).rejects.toThrow();
  });

  // --- CQR-04: single-session deletion fails honestly ----------------------

  it("reports a failed primary unlink instead of pretending success (CQR-04)", async () => {
    saveSession(
      "locked-session",
      { messages: [{ role: "user", text: "locked", createdAt: 1 }] },
      defaultSettings,
      "/tmp/project"
    );
    const sessionPath = path.join(getSessionsDir(), "locked-session.json");
    // Deterministic failure without ESM spies: a directory in place of the
    // session file makes unlinkSync fail with EPERM/ERR_FS_EISDIR on every
    // platform — the honest-failure contract must hold for that class.
    const { writeFile: w } = await import("node:fs/promises");
    await rm(sessionPath, { force: true });
    await mkdir(sessionPath);
    await w(path.join(sessionPath, "x"), "block", "utf8").catch(() => undefined);
    try {
      const outcome = await deleteSession("locked-session");
      expect(outcome.ok).toBe(false);
      expect(outcome.error?.message).toBeTruthy();
    } finally {
      await rm(sessionPath, { recursive: true, force: true });
    }
  });

  it("retains the retry identity when the sidecar unlink fails (CQR-04)", async () => {
    saveSession(
      "sidecar-session",
      { messages: [{ role: "user", text: "sidecar", createdAt: 1 }] },
      defaultSettings,
      "/tmp/project"
    );
    // Create a sidecar that cannot be removed: replace it with a directory.
    const sidecar = path.join(getSessionsDir(), "sidecar-session.events.jsonl");
    await mkdir(sidecar, { recursive: true });
    const outcome = await deleteSession("sidecar-session");
    expect(outcome.ok).toBe(false);
    expect(outcome.error?.message).toBeTruthy();
    expect(loadSession("sidecar-session")).not.toBeNull();
    await rm(sidecar, { recursive: true, force: true });
    expect((await deleteSession("sidecar-session")).ok).toBe(true);
    expect(loadSession("sidecar-session")).toBeNull();
  });

  it("treats an already-absent session as idempotent success (CQR-04)", async () => {
    const outcome = await deleteSession("never-existed-session");
    expect(outcome.ok).toBe(true);
    expect(outcome.error).toBeUndefined();
  });

  it("cleans current and configured copies only after every sidecar succeeds", async () => {
    saveSession(
      "copies",
      { messages: [{ role: "user", text: "copies", createdAt: 1 }] },
      defaultSettings,
      "/tmp/project"
    );
    const current = await writeArchiveCopy("copies");
    const configuredDir = path.join(process.env.HOME!, "configured");
    const raw = await readFile(current, "utf8");
    await mkdir(configuredDir, { recursive: true });
    await writeFile(path.join(configuredDir, "copies.json"), raw);
    await writeFile(path.join(configuredDir, "copies.events.jsonl"), "event");
    const blocked = path.join(configuredDir, "copies.events.jsonl");
    await rm(blocked);
    await mkdir(blocked);
    expect((await deleteSession("copies", { extraDirs: [configuredDir] })).ok).toBe(false);
    for (const dir of [getSessionsDir(), configuredDir])
      expect(await readFile(path.join(dir, "copies.json"), "utf8")).toBe(raw);
    await rm(blocked, { recursive: true });
    expect((await deleteSession("copies", { extraDirs: [configuredDir] })).ok).toBe(true);
    for (const dir of [getSessionsDir(), configuredDir])
      await expect(stat(path.join(dir, "copies.json"))).rejects.toThrow();
  });

  it("does not delete conflicting same-id copies or new copies appearing during confirmation", async () => {
    saveSession(
      "conflict",
      { messages: [{ role: "user", text: "keep", createdAt: 1 }] },
      defaultSettings,
      "/tmp/one"
    );
    const file = await writeArchiveCopy("conflict");
    const extraDir = path.join(process.env.HOME!, "extra");
    await mkdir(extraDir);
    const raw = await readFile(file, "utf8");
    await writeFile(path.join(extraDir, "conflict.json"), raw.replace("/tmp/one", "/tmp/two"));
    expect((await deleteSession("conflict", { extraDirs: [extraDir] })).ok).toBe(false);
    expect(await readFile(file, "utf8")).toBe(raw);
    await rm(path.join(extraDir, "conflict.json"));
    const result = await deleteSession("conflict", {
      extraDirs: [extraDir],
      beforeDelete: async () => {
        await writeFile(path.join(extraDir, "conflict.json"), raw);
      }
    });
    expect(result.ok).toBe(false);
    expect(result.error?.message).toContain("appeared during deletion");
    expect(await readFile(file, "utf8")).toBe(raw);
  });

  it("refuses a transcript that changed before its copies are removed", async () => {
    saveSession(
      "edited",
      { messages: [{ role: "user", text: "keep", createdAt: 1 }] },
      defaultSettings,
      "/tmp/one"
    );
    const file = await writeArchiveCopy("edited");
    const result = await deleteSession("edited", {
      beforeDelete: async () => {
        await writeFile(file, "changed");
      }
    });
    expect(result.ok).toBe(false);
    expect(result.error?.message).toContain("changed during deletion");
    expect(await readFile(file, "utf8")).toBe("changed");
  });

  it("lists the session-root title rather than nested Thinking presentation titles", () => {
    saveSession(
      "thinking-title",
      {
        messages: [
          { role: "user", text: "Explain how prefix cache reuse works", createdAt: 1 },
          {
            role: "assistant",
            text: "",
            createdAt: 2,
            presentation: { kind: "thinking", title: "Thinking", phase: "running" }
          },
          {
            role: "assistant",
            text: "It reuses an unchanged prompt prefix.",
            createdAt: 3,
            presentation: { kind: "answer", title: "Answer", phase: "completed" }
          }
        ]
      },
      defaultSettings,
      "/tmp/project"
    );

    const listed = listSessions("/tmp/project");
    expect(listed[0]?.id).toBe("thinking-title");
    expect(listed[0]?.title).toBe("Explain how prefix cache reuse works");
    expect(listed[0]?.title).not.toBe("Thinking");
  });

  it("returns an empty list when no session matches the workspace", async () => {
    saveSession(
      "unrelated",
      { messages: [{ role: "user", text: "x", createdAt: 1 }] },
      defaultSettings,
      "/tmp/other"
    );
    await expect(deleteSessionsForWorkspace("/tmp/nothing-here")).resolves.toEqual([]);
    await expect(deleteSessionsForWorkspace("")).resolves.toEqual([]);
    expect(loadSession("unrelated")).not.toBeNull();
  });

  it("persists and reloads contextEpoch; omit keeps prior; null clears", () => {
    const epoch = {
      schemaVersion: CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION,
      epochId: "ctx-epoch-test",
      baseline: "ENV:test",
      snapshot: { values: { "mokun/env": { workspace: "/tmp/project" } } }
    };
    saveSession(
      "epoch-session",
      {
        messages: [{ role: "user", text: "hi", createdAt: 1 }],
        contextEpoch: epoch
      },
      defaultSettings,
      "/tmp/project"
    );
    expect(loadSession("epoch-session")?.contextEpoch).toEqual(epoch);

    saveSession(
      "epoch-session",
      { messages: [{ role: "user", text: "hi", createdAt: 1 }] },
      defaultSettings,
      "/tmp/project"
    );
    expect(loadSession("epoch-session")?.contextEpoch).toEqual(epoch);

    saveSession(
      "epoch-session",
      {
        messages: [{ role: "user", text: "hi", createdAt: 1 }],
        contextEpoch: null
      },
      defaultSettings,
      "/tmp/project"
    );
    expect(loadSession("epoch-session")?.contextEpoch).toBeUndefined();
  });

  it("persists session MCP pins and never writes legacy tool-group pins", () => {
    const settingsWithGlobalPins = {
      ...defaultSettings,
      chatMcpServers: ["github"]
    };
    saveSession(
      "pin-session-a",
      {
        messages: [{ role: "user", text: "hello", createdAt: 1 }],
        chatMcpServers: ["notion"]
      },
      settingsWithGlobalPins,
      "/tmp/project"
    );
    const saved = loadSession("pin-session-a") as Record<string, unknown> | null;
    expect(saved?.chatMcpServers).toEqual(["notion"]);
    expect(saved?.chatToolGroups).toBeUndefined();

    saveSession(
      "pin-session-b",
      {
        messages: [{ role: "user", text: "new chat", createdAt: 1 }]
      },
      settingsWithGlobalPins,
      "/tmp/project"
    );
    expect(loadSession("pin-session-b")?.chatMcpServers).toBeUndefined();
  });

  it("clears session pins when save passes null", () => {
    saveSession(
      "pin-clear",
      {
        messages: [{ role: "user", text: "hello", createdAt: 1 }],
        chatMcpServers: ["github"]
      },
      defaultSettings,
      "/tmp/project"
    );
    expect(loadSession("pin-clear")?.chatMcpServers).toEqual(["github"]);

    saveSession(
      "pin-clear",
      {
        messages: [{ role: "user", text: "hello", createdAt: 1 }],
        chatMcpServers: null
      },
      defaultSettings,
      "/tmp/project"
    );
    expect(loadSession("pin-clear")?.chatMcpServers).toBeUndefined();
  });

  it("persists the composer pick (model + provider); omit keeps it, null clears", () => {
    const messages = [{ role: "user", text: "hi", createdAt: 1 }];
    saveSession(
      "pick-session",
      { messages, activeModel: "claude", activeProvider: "anthropic" },
      defaultSettings,
      "/tmp/project"
    );
    expect(loadSession("pick-session")).toMatchObject({
      activeModel: "claude",
      activeProvider: "anthropic"
    });

    saveSession("pick-session", { messages }, defaultSettings, "/tmp/project");
    expect(loadSession("pick-session")?.activeProvider).toBe("anthropic");

    saveSession(
      "pick-session",
      { messages, activeModel: null, activeProvider: null },
      defaultSettings,
      "/tmp/project"
    );
    const cleared = loadSession("pick-session");
    expect(cleared?.activeModel).toBeUndefined();
    expect(cleared?.activeProvider).toBeUndefined();
  });

  it("backfilling a legacy file's provider persists it without bumping recency", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const messages = [{ role: "user", text: "hi", createdAt: 1 }];
    saveSession("legacy-pick", { messages, activeModel: "qwen" }, defaultSettings, "/tmp/project");
    const before = loadSession("legacy-pick")?.updatedAt;

    vi.setSystemTime(9_000);
    saveSession(
      "legacy-pick",
      { messages, activeModel: "qwen", activeProvider: "lmstudio" },
      defaultSettings,
      "/tmp/project"
    );
    const after = loadSession("legacy-pick");
    expect(after?.activeProvider).toBe("lmstudio");
    expect(after?.updatedAt).toBe(before);

    // A pick change persists, but is not conversation activity either.
    vi.setSystemTime(20_000);
    saveSession(
      "legacy-pick",
      { messages, activeModel: "qwen", activeProvider: "ollama" },
      defaultSettings,
      "/tmp/project"
    );
    expect(loadSession("legacy-pick")).toMatchObject({
      activeProvider: "ollama",
      updatedAt: before
    });
  });

  it("opening an old chat keeps its sidebar position: only new transcript activity is recency", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const messages = [
      { role: "user", text: "old question", createdAt: 1 },
      { role: "assistant", text: "old answer", createdAt: 2 },
      {
        role: "system",
        text: "The model returned an empty response. Mokun is retrying.",
        createdAt: 3
      }
    ];
    saveSession(
      "old-chat",
      { messages, activeModel: "gone-model", activeProvider: "lmstudio" },
      defaultSettings,
      "/tmp/project"
    );
    const before = loadSession("old-chat")?.updatedAt;
    expect(before).toBe(1_000);

    // The open/restore flush: transient row dropped, todos re-derived, the pick
    // fell back to an available model, epoch / folder / pins rehydrated.
    vi.setSystemTime(9_000);
    saveSession(
      "old-chat",
      {
        messages: messages.slice(0, 2),
        todos: [{ id: "t1", content: "derived", status: "pending" as const }],
        activeTodoObligationEpochId: "epoch-1",
        workingFolder: "/tmp/project/docs",
        chatMcpServers: ["github"],
        activeModel: "default-model",
        activeProvider: "splash"
      },
      defaultSettings,
      "/tmp/project"
    );
    expect(loadSession("old-chat")).toMatchObject({
      activeModel: "default-model",
      updatedAt: before
    });

    // A new message is activity.
    vi.setSystemTime(20_000);
    saveSession(
      "old-chat",
      { messages: [...messages.slice(0, 2), { role: "user", text: "follow-up", createdAt: 20 }] },
      defaultSettings,
      "/tmp/project"
    );
    expect(loadSession("old-chat")?.updatedAt).toBe(20_000);
  });
});

describe("saved todo list", () => {
  it("stays empty when the session was saved with an empty list", () => {
    const writeTodos = {
      id: "todo-1",
      type: "function" as const,
      function: {
        name: "update_todo_list",
        arguments: JSON.stringify({ todos: [{ content: "Water the plants", status: "pending" }] })
      }
    };
    const data = buildPersistedSession({
      id: "forked-chat",
      state: { messages: [], todos: [] },
      settings: defaultSettings,
      workspaceRoot: undefined,
      existing: null,
      storedUserCount: 0,
      messages: [],
      existingUpdatedAt: undefined,
      activity: false
    });

    const restored = restoreTodosFromSession(data, [
      { id: "m1", order: 0, role: "assistant", text: "", createdAt: 1, toolCalls: [writeTodos] }
    ]);

    expect(restored).toEqual([]);
  });
});
