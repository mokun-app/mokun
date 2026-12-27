import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import {
  applySessionFiling,
  carrySessionFiling,
  compareSessionListOrder,
  orderSessionList,
  readSessionFiling
} from "./session-list-filing.js";
import { ensureSessionDb, sessionDbPathFor } from "./session-db.js";
import {
  defaultSettings,
  fileSession,
  getSessionsDir,
  listSessions,
  loadSession,
  saveSession
} from "../agent/theme.js";

describe("session list order", () => {
  const rows = [
    { id: "old", updatedAt: 10 },
    { id: "new", updatedAt: 30 },
    { id: "pinned-old", updatedAt: 5, pinnedAt: 100 },
    { id: "arch-early", updatedAt: 99, archivedAt: 200 },
    { id: "arch-late", updatedAt: 1, archivedAt: 300 },
    { id: "arch-tie-b", updatedAt: 1, archivedAt: 250, pinnedAt: 1 },
    { id: "arch-tie-a", updatedAt: 2, archivedAt: 250 }
  ];

  it("puts pinned first, then recency, then archived by archive time with id ties", () => {
    expect(orderSessionList(rows).map((row) => row.id)).toEqual([
      "pinned-old",
      "new",
      "old",
      "arch-late",
      "arch-tie-a",
      "arch-tie-b",
      "arch-early"
    ]);
  });

  it("does not mutate its input and is independent of input order", () => {
    const copy = rows.map((row) => ({ ...row }));
    const forward = orderSessionList(rows).map((row) => row.id);
    expect(rows).toEqual(copy);
    expect(orderSessionList([...rows].reverse()).map((row) => row.id)).toEqual(forward);
  });

  it("orders the rows of the shared client contract", () => {
    const contract = JSON.parse(
      readFileSync(
        new URL("../../../../contracts/session-list-order.json", import.meta.url),
        "utf8"
      )
    ) as { rows: Parameters<typeof compareSessionListOrder>[0][]; expected: string[] };
    expect(orderSessionList(contract.rows).map((row) => row.id)).toEqual(contract.expected);
  });

  it("breaks recency ties by id", () => {
    expect(
      compareSessionListOrder({ id: "a", updatedAt: 1 }, { id: "b", updatedAt: 1 })
    ).toBeLessThan(0);
  });
});

describe("session filing fields", () => {
  it("reads only positive finite timestamps (old files are unfiled)", () => {
    expect(readSessionFiling({})).toEqual({});
    expect(readSessionFiling({ archivedAt: "x", pinnedAt: -1 })).toEqual({});
    expect(readSessionFiling({ archivedAt: 5, pinnedAt: 7 })).toEqual({
      archivedAt: 5,
      pinnedAt: 7
    });
  });

  it("keeps the original time when the requested state already holds", () => {
    const record: { archivedAt?: number; pinnedAt?: number } = {};
    expect(applySessionFiling(record, { archived: true }, 10)).toBe(true);
    expect(applySessionFiling(record, { archived: true }, 20)).toBe(false);
    expect(record.archivedAt).toBe(10);
    expect(applySessionFiling(record, { pinned: true }, 30)).toBe(true);
    expect(applySessionFiling(record, { archived: false }, 40)).toBe(true);
    expect(record).toEqual({ pinnedAt: 30 });
  });

  it("un-archives on a new user message, not on assistant output", () => {
    const existing = { archivedAt: 9, pinnedAt: 3 };
    expect(carrySessionFiling(existing, 1, 1)).toEqual({
      archivedAt: 9,
      pinnedAt: 3
    });
    expect(carrySessionFiling(existing, 2, 1)).toEqual({
      pinnedAt: 3
    });
    expect(carrySessionFiling(null, 1, 0)).toEqual({});
  });
});

describe("session filing persistence", () => {
  const previousHome = process.env.HOME;

  beforeEach(async () => {
    process.env.HOME = await makeTempDir("mokun-session-filing-");
    await mkdir(getSessionsDir(), { recursive: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  const save = (id: string, messages: Array<{ role: string; text: string; createdAt: number }>) =>
    saveSession(id, { messages }, defaultSettings, "/tmp/filing-project");

  it("archives and pins without touching recency and survives later saves", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-01T10:00:00.000Z"));
    const first = [{ role: "user", text: "hello", createdAt: 1 }];
    save("filed", first);
    const updatedAt = loadSession("filed")?.updatedAt;

    vi.setSystemTime(new Date("2026-10-01T11:00:00.000Z"));
    expect(fileSession("filed", { archived: true })).toBe(true);
    expect(fileSession("filed", { pinned: true })).toBe(true);
    const filed = loadSession("filed");
    expect(filed?.updatedAt).toBe(updatedAt);
    expect(filed?.archivedAt).toBe(Date.parse("2026-10-01T11:00:00.000Z"));
    expect(filed?.pinnedAt).toBe(filed?.archivedAt);

    // A run that keeps going after archive: the answer lands, filing stays.
    save("filed", [...first, { role: "assistant", text: "hi", createdAt: 2 }]);
    const listed = listSessions("/tmp/filing-project").find((row) => row.id === "filed");
    expect(listed?.archivedAt).toBe(filed?.archivedAt);
    expect(listed?.pinnedAt).toBe(filed?.pinnedAt);

    // The user writes in it again: back in the list, still pinned.
    save("filed", [
      ...first,
      { role: "assistant", text: "hi", createdAt: 2 },
      { role: "user", text: "more", createdAt: 3 }
    ]);
    expect(loadSession("filed")?.archivedAt).toBeUndefined();
    expect(loadSession("filed")?.pinnedAt).toBe(filed?.pinnedAt);
  });

  it("reports false for an unknown chat and true for a no-op change", () => {
    expect(fileSession("missing-chat", { archived: true })).toBe(false);
    save("noop", [{ role: "user", text: "x", createdAt: 1 }]);
    expect(fileSession("noop", { archived: false })).toBe(true);
    expect(loadSession("noop")?.archivedAt).toBeUndefined();
  });

  it("reports false when the write could not land (a peer holds the write lock)", () => {
    save("locked", [{ role: "user", text: "x", createdAt: 1 }]);
    ensureSessionDb().exec("PRAGMA busy_timeout = 20;");
    const peer = new DatabaseSync(sessionDbPathFor(getSessionsDir()));
    try {
      peer.exec("BEGIN IMMEDIATE");
      expect(fileSession("locked", { archived: true })).toBe(false);
    } finally {
      peer.close();
    }
    expect(loadSession("locked")?.archivedAt).toBeUndefined();
    expect(fileSession("locked", { archived: true })).toBe(true);
  });

  it("reads files written before filing existed as unfiled", async () => {
    const file = path.join(getSessionsDir(), "legacy-chat.json");
    await writeFile(
      file,
      JSON.stringify({
        schemaVersion: 1,
        data: {
          id: "legacy-chat",
          workspaceRoot: "/tmp/filing-project",
          createdAt: 1,
          updatedAt: 2,
          settings: defaultSettings,
          messages: [{ role: "user", text: "old", createdAt: 1 }]
        }
      })
    );
    const row = listSessions("/tmp/filing-project").find((entry) => entry.id === "legacy-chat");
    expect(row).toBeDefined();
    expect(row?.archivedAt).toBeUndefined();
    expect(row?.pinnedAt).toBeUndefined();
    expect(fileSession("legacy-chat", { pinned: true })).toBe(true);
    expect(
      listSessions("/tmp/filing-project").find((entry) => entry.id === "legacy-chat")?.pinnedAt
    ).toEqual(expect.any(Number));
  });
});
