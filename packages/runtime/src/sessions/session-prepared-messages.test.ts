import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

const work = vi.hoisted(() => ({ redacted: 0, hashed: 0, storedReads: 0 }));

vi.mock("../utils/redaction.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../utils/redaction.js")>();
  return {
    ...real,
    redactSessionTranscript: <T>(value: T): T => {
      work.redacted += 1;
      return real.redactSessionTranscript(value);
    }
  };
});

vi.mock("./session-data-shape.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./session-data-shape.js")>();
  return {
    ...real,
    activityKeys: (messages: Parameters<typeof real.activityKeys>[0]) => {
      work.hashed += messages.length;
      return real.activityKeys(messages);
    }
  };
});

vi.mock("./session-db-messages.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./session-db-messages.js")>();
  return {
    ...real,
    selectSessionMessageJsons: (...args: Parameters<typeof real.selectSessionMessageJsons>) => {
      work.storedReads += 1;
      return real.selectSessionMessageJsons(...args);
    },
    selectSessionMessageJsonAt: (...args: Parameters<typeof real.selectSessionMessageJsonAt>) => {
      work.storedReads += 1;
      return real.selectSessionMessageJsonAt(...args);
    }
  };
});

const { ensureSessionDb, isBusyError } = await import("./session-db.js");
const { restoreSessionMessages } = await import("./session-restore.js");
const { planPersist, writePlanned } = await import("./session-store-write.js");
const { prepareTranscript } = await import("./session-prepared-messages.js");
const { getSessionsDir, loadSession, saveSession } = await import("./session-store.js");
const { defaultSettings } = await import("../agent/theme.js");

type SaveMessages = Parameters<typeof saveSession>[1]["messages"];

const previousHome = process.env.HOME;
const CHAT = "6d1f0a52-3b7c-4c1e-9a55-0c2f7e8d1a01";
const FRESH = "6d1f0a52-3b7c-4c1e-9a55-0c2f7e8d1a02";
let peers: DatabaseSync[] = [];

beforeEach(async () => {
  process.env.HOME = await makeTempDir("mokun-session-prepared-");
  work.redacted = 0;
  work.hashed = 0;
  work.storedReads = 0;
});

afterEach(() => {
  for (const peer of peers) peer.close();
  peers = [];
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

function openPeer(): DatabaseSync {
  const peer = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"));
  peer.exec("PRAGMA busy_timeout = 0;");
  peers.push(peer);
  return peer;
}

function writeLockIsFree(peer: DatabaseSync): boolean {
  try {
    peer.exec("BEGIN IMMEDIATE");
    peer.exec("ROLLBACK");
    return true;
  } catch (error) {
    if (isBusyError(error)) return false;
    throw error;
  }
}

/** A transcript shaped like one a chat store holds: ids `<prefix>-<n>`, a tool row per question. */
function transcript(prefix: string, turns: number, bodyChars = 160): SaveMessages {
  const messages: SaveMessages = [];
  for (let turn = 0; turn < turns; turn += 1) {
    const base = turn * 3;
    messages.push(
      {
        id: `${prefix}-${base + 1}`,
        order: base + 1,
        role: "user",
        text: `Question ${turn}: how is the ${turn}th module wired?`,
        createdAt: 1_000 + base
      },
      {
        id: `${prefix}-${base + 2}`,
        order: base + 2,
        role: "assistant",
        text: `Reading module ${turn}.`,
        createdAt: 1_000 + base + 1
      },
      {
        id: `${prefix}-${base + 3}`,
        order: base + 3,
        role: "tool",
        toolName: "workspace_read",
        toolCallId: `call-${turn}`,
        text: `contents of module ${turn}: ` + "lorem ipsum ".repeat(bodyChars / 12),
        createdAt: 1_000 + base + 2
      }
    );
  }
  return messages;
}

function save(id: string, messages: SaveMessages): void {
  saveSession(id, { messages }, defaultSettings);
}

/** What the chat store holds after opening `id`: the loaded record, restored. */
function openChat(id: string) {
  const record = loadSession(id)!;
  return restoreSessionMessages(record.messages, `restored-${id}`) as unknown as SaveMessages;
}

function messageRows(id: string) {
  return ensureSessionDb()
    .prepare(
      `SELECT seq, restore_index, order_value, role, created_at, message_json
       FROM messages WHERE session_id = ? ORDER BY seq`
    )
    .all(id);
}

function sessionRow(id: string) {
  return ensureSessionDb()
    .prepare(
      `SELECT rev, updated_at, message_count, byte_size, activity_hashes, record_json
       FROM sessions WHERE id = ?`
    )
    .get(id) as Record<string, unknown>;
}

describe("the first save after opening a chat", () => {
  it("writes nothing and redacts nothing when no message changed", () => {
    save(CHAT, transcript(`restored-${CHAT}`, 40));
    const before = { rows: messageRows(CHAT), row: sessionRow(CHAT) };
    const live = openChat(CHAT);
    work.redacted = 0;
    work.hashed = 0;
    work.storedReads = 0;

    save(CHAT, live);

    expect(work).toEqual({ redacted: 0, hashed: 0, storedReads: 0 });
    expect(messageRows(CHAT)).toEqual(before.rows);
    expect(sessionRow(CHAT)).toEqual(before.row);
  });

  it("stores what a fresh save of the same transcript stores, after an append", () => {
    save(CHAT, transcript(`restored-${CHAT}`, 25));
    const live = openChat(CHAT);
    const next = [
      ...live,
      { id: "msg_9_1", order: 76, role: "user", text: "And the 26th module?", createdAt: 9_000 }
    ] as SaveMessages;
    work.redacted = 0;
    work.hashed = 0;

    save(CHAT, next);
    expect(work.redacted).toBe(1);
    expect(work.hashed).toBe(1);

    save(FRESH, next.map((message) => ({ ...message })) as SaveMessages);
    expect(messageRows(CHAT)).toEqual(messageRows(FRESH));
    const stored = sessionRow(CHAT);
    const fresh = sessionRow(FRESH);
    for (const column of ["message_count", "byte_size", "activity_hashes"]) {
      expect(stored[column]).toEqual(fresh[column]);
    }
  });

  it("rewrites a restored message that was changed, and only from there", () => {
    save(CHAT, transcript(`restored-${CHAT}`, 20));
    const live = openChat(CHAT);
    const edited = live.map((message, index) =>
      index === 31 ? { ...message, text: "an answer rewritten after the restore" } : message
    ) as SaveMessages;
    work.redacted = 0;

    save(CHAT, edited);

    expect(work.redacted).toBe(1);
    expect(loadSession(CHAT)?.messages.map((message) => message.text)).toEqual(
      edited.map((message) => message.text)
    );
    save(FRESH, edited.map((message) => ({ ...message })) as SaveMessages);
    expect(messageRows(CHAT)).toEqual(messageRows(FRESH));
  });

  it("re-serializes a message whose id the restore renamed, without redacting or reviving it", () => {
    save(CHAT, transcript("msg_1700000000000", 12));
    const stored = sessionRow(CHAT);
    const live = openChat(CHAT);
    work.redacted = 0;
    work.hashed = 0;

    save(CHAT, live);

    expect(work.redacted).toBe(0);
    expect(work.hashed).toBe(0);
    expect(loadSession(CHAT)?.messages.map((message) => message.id)).toEqual(
      live.map((message) => message.id)
    );
    // Renaming is no conversation activity: the chat keeps its place in the list.
    expect(sessionRow(CHAT).updated_at).toBe(stored.updated_at);
    expect(sessionRow(CHAT).activity_hashes).toBe(stored.activity_hashes);
  });

  it("still redacts a restored message that gained a secret", () => {
    save(CHAT, transcript(`restored-${CHAT}`, 4));
    const live = openChat(CHAT);
    const leaked = live.map((message, index) =>
      index === 2
        ? { ...message, text: "deploy with token=sk-abcdefghijklmnopqrstuvwxyz" }
        : message
    ) as SaveMessages;

    save(CHAT, leaked);

    const text = loadSession(CHAT)?.messages[2]?.text ?? "";
    expect(text).toContain("deploy with");
    expect(text).not.toContain("sk-abcdefghijklmnopqrstuvwxyz");
  });

  it("does not trust the stored rows once a peer rewrote the chat", () => {
    save(CHAT, transcript(`restored-${CHAT}`, 6));
    const live = openChat(CHAT);
    openPeer().exec(
      `UPDATE messages SET message_json = '{"id":"x","order":5,"role":"user","text":"zzz","createdAt":5}'
       WHERE session_id = '${CHAT}' AND seq = 4;
       UPDATE sessions SET rev = rev + 1 WHERE id = '${CHAT}';`
    );

    save(CHAT, live);

    expect(loadSession(CHAT)?.messages.map((message) => message.text)).toEqual(
      live.map((message) => message.text)
    );
  });
});

describe("autosaving a large chat", () => {
  /** One 1.5 MB tool result per turn: past 8 MB the chat was too big for the old in-memory caches. */
  function bulky(turns: number): SaveMessages {
    return transcript("restored-bulk", turns, 1_500_000);
  }

  it("does work for the new message only, however long the chat is", () => {
    const perAutosave: number[] = [];
    for (const turns of [3, 12]) {
      const id = turns === 3 ? CHAT : FRESH;
      const messages = bulky(turns);
      save(id, messages);
      work.redacted = 0;
      work.hashed = 0;
      work.storedReads = 0;

      save(id, [
        ...messages,
        { id: "msg_5_1", order: 99, role: "user", text: "next question", createdAt: 5_000 }
      ] as SaveMessages);

      expect(work.storedReads).toBe(0);
      expect(work.hashed).toBe(1);
      perAutosave.push(work.redacted);
    }
    expect(perAutosave).toEqual([1, 1]);
  });
});

describe("writePlanned lock hold", () => {
  const planOver = (id: string, texts: string[]) => (stored: Parameters<typeof planPersist>[2]) => {
    const messages = texts.map((text, i) => ({ role: "user", text, createdAt: i + 1 }));
    const data = {
      id,
      messages,
      settings: defaultSettings,
      createdAt: stored?.row.createdAt ?? 1,
      updatedAt: 1
    };
    return planPersist(data, prepareTranscript(messages), stored);
  };

  it("plans again outside the lock when a peer wrote in between", () => {
    save(CHAT, [{ role: "user", text: "a", createdAt: 1 }]);
    const peer = openPeer();
    const lockFree: boolean[] = [];
    let plans = 0;

    const written = writePlanned(ensureSessionDb(), CHAT, (stored) => {
      plans += 1;
      lockFree.push(writeLockIsFree(peer));
      if (plans === 1)
        save(CHAT, [
          { role: "user", text: "a", createdAt: 1 },
          { role: "user", text: "peer", createdAt: 2 }
        ]);
      return planOver(CHAT, ["a", "mine"])(stored);
    });

    expect(written).toBe(true);
    expect(plans).toBe(2);
    expect(lockFree).toEqual([true, true]);
  });

  it("settles a chat that keeps changing by planning under the lock", () => {
    save(CHAT, [{ role: "user", text: "a", createdAt: 1 }]);
    const lockFree: boolean[] = [];
    const peer = openPeer();
    let plans = 0;

    const written = writePlanned(ensureSessionDb(), CHAT, (stored) => {
      plans += 1;
      lockFree.push(writeLockIsFree(peer));
      // A peer wins the race for each snapshot-based plan.
      if (lockFree[plans - 1]) {
        save(CHAT, [{ role: "user", text: `peer ${plans}`, createdAt: plans + 1 }]);
      }
      return planOver(CHAT, ["a", "mine"])(stored);
    });

    expect(written).toBe(true);
    expect(lockFree.at(-1)).toBe(false);
    expect(lockFree.slice(0, -1).every(Boolean)).toBe(true);
    expect(loadSession(CHAT)?.messages.map((message) => message.text)).toEqual(["a", "mine"]);
  });
});
