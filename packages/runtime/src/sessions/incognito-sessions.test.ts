import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { openSessionDbFile, upsertSessionRow } from "./session-db.js";
import { upsertMessages } from "./session-db-messages.js";
import {
  INCOGNITO_REGISTRY_DIR,
  purgeIncognitoSession,
  registerIncognitoSession,
  sweepOrphanedIncognitoSessions
} from "./incognito-sessions.js";

const ID = "incognito-1";
let configDir: string;
let projectRoot: string;
let sessionsDir: string;

function writeFile(file: string, content = "x"): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

/** What a live incognito chat writes: deliverables, uploads, checkpoints, traces, sidecar. */
function seedChatData(id = ID) {
  return [
    writeFile(path.join(projectRoot, "chats", id, "artifacts", "report.html")),
    writeFile(path.join(projectRoot, "chats", id, "uploads", "photo.png")),
    writeFile(path.join(projectRoot, "chats", id, ".mokun", "checkpoints", "run.json")),
    writeFile(path.join(configDir, "traces", id, "1-a.jsonl")),
    writeFile(path.join(configDir, "generated-images", id, "image-ab12.png")),
    writeFile(path.join(sessionsDir, `${id}.events.jsonl`))
  ];
}

const marker = (id = ID) => path.join(configDir, INCOGNITO_REGISTRY_DIR, `${id}.json`);

beforeEach(() => {
  configDir = makeTempDirSync("mokun-incognito-");
  projectRoot = path.join(configDir, "Chat Workspace");
  sessionsDir = path.join(configDir, "sessions");
  mkdirSync(projectRoot, { recursive: true });
});

describe("incognito sessions", () => {
  it("purges every file the chat wrote, then its marker", () => {
    registerIncognitoSession(configDir, { sessionId: ID, projectRoot });
    const files = seedChatData();
    const crashMarker = writeFile(path.join(sessionsDir, `.crash-marker-${ID}`));
    const otherChat = writeFile(path.join(projectRoot, "chats", "other", "artifacts", "keep.md"));

    purgeIncognitoSession({
      configDir,
      sessionId: ID,
      projectRoot,
      sessionsDirs: [sessionsDir],
      extraFiles: [crashMarker]
    });

    for (const file of [...files, crashMarker]) expect(existsSync(file)).toBe(false);
    expect(existsSync(path.join(projectRoot, "chats", ID))).toBe(false);
    expect(existsSync(marker())).toBe(false);
    expect(existsSync(otherChat)).toBe(true);
  });

  it("drops a session row (and its messages) the chat should never have had", () => {
    const dbFile = path.join(sessionsDir, "sessions.db");
    const db = openSessionDbFile(dbFile);
    for (const id of [ID, "other"]) {
      upsertSessionRow(db, {
        id,
        title: null,
        workspaceRoot: null,
        projectName: null,
        repoRoot: null,
        worktreePath: null,
        gitBranch: null,
        createdAt: 1,
        updatedAt: 2,
        archivedAt: null,
        pinnedAt: null,
        originJson: null,
        headless: null,
        openedAt: null,
        importedFromJson: null,
        messageCount: 1,
        byteSize: 1,
        rev: 1,
        activityHashes: "[]",
        recordJson: "{}"
      });
      upsertMessages(db, id, [
        { seq: 0, restoreIndex: 0, orderValue: 1, role: "user", createdAt: 1, json: "{}" }
      ]);
    }
    db.close();

    purgeIncognitoSession({ configDir, sessionId: ID, projectRoot, sessionsDirs: [sessionsDir] });

    const check = new DatabaseSync(dbFile, { readOnly: true });
    try {
      expect(check.prepare("SELECT id FROM sessions").all()).toEqual([{ id: "other" }]);
      expect(check.prepare("SELECT DISTINCT session_id FROM messages").all()).toEqual([
        { session_id: "other" }
      ]);
    } finally {
      check.close();
    }
  });

  it("keeps the marker for a second pass while a cancelled run settles", () => {
    registerIncognitoSession(configDir, { sessionId: ID, projectRoot });
    seedChatData();
    const target = { configDir, sessionId: ID, projectRoot, sessionsDirs: [sessionsDir] };
    purgeIncognitoSession(target, { keepMarker: true });
    expect(existsSync(marker())).toBe(true);
    // The run's last trace flush lands after the first pass.
    const late = writeFile(path.join(configDir, "traces", ID, "2-b.jsonl"));
    purgeIncognitoSession(target);
    expect(existsSync(late)).toBe(false);
    expect(existsSync(marker())).toBe(false);
  });

  it("boot sweep purges chats of a dead process and leaves a live owner's alone", () => {
    registerIncognitoSession(configDir, { sessionId: ID, projectRoot });
    registerIncognitoSession(configDir, { sessionId: "peer-chat", projectRoot });
    const orphaned = seedChatData(ID);
    const live = seedChatData("peer-chat");
    // Both markers name this process; rewrite them as a dead and a live peer.
    writeFileSync(marker(), JSON.stringify({ sessionId: ID, projectRoot, pid: 111, createdAt: 1 }));
    writeFileSync(
      marker("peer-chat"),
      JSON.stringify({ sessionId: "peer-chat", projectRoot, pid: 222, createdAt: 1 })
    );

    const purged = sweepOrphanedIncognitoSessions({
      configDir,
      sessionsDirs: [sessionsDir],
      isProcessAlive: (pid) => pid === 222
    });

    expect(purged).toEqual([ID]);
    for (const file of orphaned) expect(existsSync(file)).toBe(false);
    for (const file of live) expect(existsSync(file)).toBe(true);
    expect(existsSync(marker("peer-chat"))).toBe(true);
  });

  it("purges a chat whose pid is alive again after the machine booted anew", () => {
    const hourMs = 60 * 60 * 1000;
    registerIncognitoSession(configDir, { sessionId: ID, projectRoot });
    registerIncognitoSession(configDir, { sessionId: "same-boot", projectRoot });
    const reused = seedChatData(ID);
    const alive = seedChatData("same-boot");
    // A peer's pid, in a marker written during an earlier boot and one written during this boot.
    for (const [id, shift] of [
      [ID, hourMs],
      ["same-boot", 0]
    ] as const) {
      const written = JSON.parse(readFileSync(marker(id), "utf8")) as { bootTimeMs: number };
      writeFileSync(
        marker(id),
        JSON.stringify({ ...written, pid: 4242, bootTimeMs: written.bootTimeMs - shift })
      );
    }

    const purged = sweepOrphanedIncognitoSessions({
      configDir,
      sessionsDirs: [sessionsDir],
      isProcessAlive: () => true
    });

    expect(purged).toEqual([ID]);
    for (const file of reused) expect(existsSync(file)).toBe(false);
    for (const file of alive) expect(existsSync(file)).toBe(true);
  });

  it("an unreadable marker still loses its traces and sidecar", () => {
    const files = seedChatData();
    writeFile(marker(), "{ not json");
    expect(
      sweepOrphanedIncognitoSessions({
        configDir,
        sessionsDirs: [sessionsDir],
        isProcessAlive: () => true
      })
    ).toEqual([ID]);
    expect(existsSync(path.join(configDir, "traces", ID))).toBe(false);
    expect(existsSync(path.join(sessionsDir, `${ID}.events.jsonl`))).toBe(false);
    // Its project is unknown: the session folder is left for nobody to guess at.
    expect(existsSync(files[0]!)).toBe(true);
    expect(existsSync(marker())).toBe(false);
  });

  it("refuses a session folder that resolves outside the managed chat roots", () => {
    const outside = makeTempDirSync("mokun-incognito-outside-");
    const keep = writeFile(path.join(outside, "keep.txt"));
    mkdirSync(path.join(projectRoot, "chats"), { recursive: true });
    symlinkSync(outside, path.join(projectRoot, "chats", ID));
    registerIncognitoSession(configDir, { sessionId: ID, projectRoot });
    expect(() =>
      purgeIncognitoSession({ configDir, sessionId: ID, projectRoot, sessionsDirs: [sessionsDir] })
    ).toThrow(/outside their managed scope/);
    expect(existsSync(keep)).toBe(true);
    // The marker stays so the next boot can retry.
    expect(existsSync(marker())).toBe(true);
  });
});
