import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { ensureSessionDb } from "./session-db.js";
import { feedJsonSessions, type FeedClock } from "./session-db-import.js";
import { getSessionsDir, listSessions, loadSession } from "./session-store.js";
import { sharedChatWorkspaceRoot } from "../tools/workspace-write/session-workspace-scope.js";

const previousHome = process.env.HOME;

beforeEach(async () => {
  process.env.HOME = await makeTempDir("mokun-session-import-");
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

function writeArchive(id: string, messages: unknown[], extra: Record<string, unknown> = {}): void {
  const dir = getSessionsDir();
  mkdirSync(dir, { recursive: true });
  const data = { id, messages, settings: {}, createdAt: 1000, updatedAt: 2000, ...extra };
  writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ schemaVersion: 1, data }));
}

describe("JSON import of legacy archives", () => {
  it("keeps listing when one legacy message lacks role and createdAt", () => {
    writeArchive("good", [{ role: "user", text: "hello", createdAt: 1 }]);
    writeArchive("legacy", [
      { role: "user", text: "first", createdAt: 1 },
      { role: "assistant", text: "second", createdAt: 2 },
      { role: "user", text: "third", createdAt: 3 },
      { text: "no role, no timestamp" },
      null
    ]);
    const ids = listSessions()
      .map((session) => session.id)
      .sort();
    expect(ids).toEqual(["good", "legacy"]);
    expect(loadSession("legacy")?.messages).toHaveLength(4);
  });

  it("skips a file that cannot be imported and still lists the rest", () => {
    writeArchive("good", [{ role: "user", text: "hello", createdAt: 1 }]);
    // A tool-call entry the importer cannot interpret.
    writeArchive("broken", [{ role: "assistant", text: "x", createdAt: 1, toolCalls: [null] }]);
    expect(listSessions().map((session) => session.id)).toEqual(["good"]);
    expect(loadSession("broken")).toBeNull();
    // Consumed once: the (mtime, size) of the unreadable file is on record.
    const db = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"), { readOnly: true });
    try {
      const rows = db.prepare("SELECT path FROM session_imports ORDER BY path").all();
      expect(rows).toHaveLength(2);
    } finally {
      db.close();
    }
  });
});

describe("directory mtime skip of the import feed", () => {
  const message = [{ role: "user", text: "hello", createdAt: 1 }];

  /** A directory that always stats at `mtimeMs`, read at time `nowMs`. */
  const clockAt = (nowMs: number, mtimeMs: number): FeedClock => ({
    now: () => nowMs,
    statDir: () => ({ mtimeMs })
  });

  it.each([
    ["a whole-second stamp (HFS+, ext3)", 9_500, 9_000],
    ["an even-second stamp (FAT)", 9_500, 8_000]
  ])("looks again at a directory scanned within a tick of %s", (_label, nowMs, mtimeMs) => {
    writeArchive("first", message);
    const db = ensureSessionDb();
    const fresh = clockAt(nowMs, mtimeMs);
    expect(feedJsonSessions(db, fresh)).toBe(1);
    // Added within the same coarse tick: the directory stat did not move.
    writeArchive("second", message);
    expect(feedJsonSessions(db, fresh)).toBe(1);
  });

  it("trusts a sub-second stamp as soon as the clock moved past it", () => {
    writeArchive("first", message);
    const db = ensureSessionDb();
    const exact = clockAt(9_600, 9_500.25);
    expect(feedJsonSessions(db, exact)).toBe(1);
    writeArchive("second", message);
    expect(feedJsonSessions(db, exact)).toBe(0);
  });

  it("skips a quiet directory until its mtime moves", () => {
    writeArchive("first", message);
    const db = ensureSessionDb();
    const quiet = clockAt(100_000, 1_000);
    expect(feedJsonSessions(db, quiet)).toBe(1);
    writeArchive("second", message);
    expect(feedJsonSessions(db, quiet)).toBe(0);
    expect(feedJsonSessions(db, clockAt(100_000, 2_000))).toBe(1);
  });
});

describe("JSON import of a file without a workspace root", () => {
  it("gives it the shared chat space and leaves a recorded root alone", () => {
    writeArchive("rootless", [{ role: "user", text: "hello", createdAt: 1 }]);
    writeArchive("rooted", [{ role: "user", text: "hello", createdAt: 1 }], {
      workspaceRoot: "/projects/alpha"
    });
    const byId = new Map(listSessions().map((session) => [session.id, session]));
    expect(byId.get("rootless")?.workspaceRoot).toBe(sharedChatWorkspaceRoot());
    expect(byId.get("rootless")?.projectName).toBe("Chat Workspace");
    expect(byId.get("rooted")?.workspaceRoot).toBe("/projects/alpha");
  });
});

describe("presentation of imported legacy turns", () => {
  it("stores a legacy turn with its steps and step groups", () => {
    const read = (id: string) => ({
      id,
      type: "function",
      function: { name: "read_file", arguments: '{"path":"reeds.txt"}' }
    });
    const result = (id: string) => ({
      role: "tool",
      text: "reed count",
      toolName: "read_file",
      toolCallId: id,
      createdAt: 3
    });
    writeArchive("legacy-turn", [
      { role: "user", text: "count the reeds", createdAt: 1 },
      { role: "assistant", text: "", createdAt: 2, toolCalls: [read("c1"), read("c2")] },
      result("c1"),
      result("c2"),
      { role: "assistant", text: "Twelve.", createdAt: 4 }
    ]);
    listSessions();

    const answer = loadSession("legacy-turn")?.messages[4] as
      { turnPresentation?: { steps: unknown[]; groups?: unknown[] } } | undefined;

    expect(answer?.turnPresentation?.steps).toHaveLength(2);
    expect(answer?.turnPresentation?.groups).toBeDefined();
  });
});
