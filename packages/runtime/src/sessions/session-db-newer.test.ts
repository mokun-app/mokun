import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { drainStorageEvents } from "../utils/sqlite-storage-events.js";
import { ensureSessionDb, sessionDbPathFor } from "./session-db.js";
import { listStoredSessions } from "./session-list-store.js";
import { getSessionsDir } from "./session-file-io.js";
import { loadSession, saveSession } from "./session-store.js";
import { defaultSettings } from "../agent/theme.js";

const previousHome = process.env.HOME;

beforeEach(() => {
  process.env.HOME = makeTempDirSync("mokun-session-newer-a-");
  drainStorageEvents();
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
  drainStorageEvents();
});

describe("a chat store written by a newer Mokun", () => {
  it("still lists and loads its chats, takes no import and refuses a save", () => {
    const message = [{ role: "user", text: "hello", createdAt: 1 }];
    saveSession("chat-a", { messages: message }, defaultSettings);
    ensureSessionDb().exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const source = sessionDbPathFor(getSessionsDir());

    process.env.HOME = makeTempDirSync("mokun-session-newer-b-");
    mkdirSync(getSessionsDir(), { recursive: true });
    const target = sessionDbPathFor(getSessionsDir());
    copyFileSync(source, target);
    const raw = new DatabaseSync(target);
    raw.exec("PRAGMA user_version = 99");
    raw.close();

    expect(listStoredSessions().map((meta) => meta.id)).toEqual(["chat-a"]);
    expect(loadSession("chat-a")?.messages).toHaveLength(1);
    expect(() => saveSession("chat-b", { messages: message }, defaultSettings)).toThrow(
      /readonly/i
    );
    expect(drainStorageEvents()).toEqual([
      {
        kind: "database_newer",
        database: path.basename(target),
        found: 99,
        supported: 5
      }
    ]);
  });
});
