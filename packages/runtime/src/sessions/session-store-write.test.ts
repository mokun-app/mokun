import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { ensureSessionDb, isBusyError } from "./session-db.js";
import { selectMessagePage } from "./session-db-messages.js";
import { prepareTranscript } from "./session-prepared-messages.js";
import { planPersist, readStoredTranscriptIn, writePlanned } from "./session-store-write.js";
import { deleteSession } from "./session-store-delete.js";
import { getSessionsDir, loadSession, saveSession } from "./session-store.js";
import { defaultSettings } from "../agent/theme.js";

const previousHome = process.env.HOME;
let peers: DatabaseSync[] = [];

beforeEach(async () => {
  process.env.HOME = await makeTempDir("mokun-session-write-");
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

/** True when a second connection can take the write lock right now. */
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

function user(text: string, createdAt: number) {
  return { role: "user", text, createdAt };
}

describe("saving a chat", () => {
  it("serializes the transcript before it takes the write lock", () => {
    saveSession("probe", { messages: [user("first", 1)] }, defaultSettings);
    const peer = openPeer();
    const lockFreeDuringSerialization: boolean[] = [];
    const watched = {
      ...user("second", 2),
      toJSON() {
        lockFreeDuringSerialization.push(writeLockIsFree(peer));
        return { role: "user", text: "second", createdAt: 2 };
      }
    };
    saveSession("probe", { messages: [user("first", 1), watched] }, defaultSettings);
    expect(lockFreeDuringSerialization.length).toBeGreaterThan(0);
    expect(lockFreeDuringSerialization.every(Boolean)).toBe(true);
    expect(loadSession("probe")?.messages.map((m) => m.text)).toEqual(["first", "second"]);
  });

  it("takes no write lock for a save that changes nothing", () => {
    const state = { messages: [user("same", 1)] };
    saveSession("quiet", state, defaultSettings);
    ensureSessionDb().exec("PRAGMA busy_timeout = 20;");
    const peer = openPeer();
    peer.exec("BEGIN IMMEDIATE");
    expect(() => saveSession("quiet", state, defaultSettings)).not.toThrow();
    peer.exec("ROLLBACK");
  });
});

describe("saving an unchanged transcript prefix", () => {
  function counted(text: string, createdAt: number, counter: { calls: number }) {
    return {
      ...user(text, createdAt),
      toJSON() {
        counter.calls += 1;
        return { role: "user", text, createdAt };
      }
    };
  }

  it("serializes and redacts each message object once across autosaves", () => {
    const counter = { calls: 0 };
    const first = counted("first", 1, counter);
    const secret = user("deploy with token=sk-abcdefghijklmnopqrstuvwxyz", 2);
    saveSession("memo", { messages: [first, secret] }, defaultSettings);
    const afterFirst = counter.calls;
    expect(afterFirst).toBeGreaterThan(0);

    saveSession("memo", { messages: [first, secret, user("third", 3)] }, defaultSettings);
    expect(counter.calls).toBe(afterFirst);
    const stored = loadSession("memo")?.messages.map((m) => m.text);
    expect(stored).toHaveLength(3);
    expect(stored?.[1]).not.toContain("sk-abcdefghijklmnopqrstuvwxyz");
    expect(stored?.[2]).toBe("third");
  });

  it("matches a cold full redaction byte for byte", () => {
    const messages = [
      user("plain", 1),
      user("export API_KEY=hunter2hunter2 now", 2),
      { ...user("nested", 3), toolCalls: [{ id: "c", args: { password: "pw-123456789" } }] }
    ];
    saveSession("warm", { messages: messages.slice(0, 2) }, defaultSettings);
    saveSession("warm", { messages }, defaultSettings);
    const cold = messages.map((m) => ({ ...m }));
    saveSession("cold", { messages: cold }, defaultSettings);
    const rows = (id: string) =>
      ensureSessionDb()
        .prepare("SELECT message_json FROM messages WHERE session_id = ? ORDER BY seq")
        .all(id);
    expect(rows("warm")).toEqual(rows("cold"));
  });

  it("rewrites from an edited middle message", () => {
    saveSession("edit", { messages: [user("a", 1), user("b", 2), user("c", 3)] }, defaultSettings);
    saveSession("edit", { messages: [user("a", 1), user("B", 2), user("c", 3)] }, defaultSettings);
    expect(loadSession("edit")?.messages.map((m) => m.text)).toEqual(["a", "B", "c"]);
    saveSession("edit", { messages: [user("a", 1)] }, defaultSettings);
    expect(loadSession("edit")?.messages.map((m) => m.text)).toEqual(["a"]);
  });

  it("does not trust remembered rows after a peer rewrote the chat", () => {
    saveSession("peer", { messages: [user("a", 1), user("b", 2)] }, defaultSettings);
    const peer = openPeer();
    peer.exec(
      `UPDATE messages SET message_json = '{"role":"user","text":"zzz","createdAt":2}'
       WHERE session_id = 'peer' AND seq = 1;
       UPDATE sessions SET rev = rev + 1 WHERE id = 'peer';`
    );
    saveSession("peer", { messages: [user("a", 1), user("b", 2)] }, defaultSettings);
    expect(loadSession("peer")?.messages.map((m) => m.text)).toEqual(["a", "b"]);
  });

  it("forgets remembered rows when the chat is deleted and re-created", async () => {
    saveSession("again", { messages: [user("aaaa", 1)] }, defaultSettings);
    expect((await deleteSession("again")).ok).toBe(true);
    saveSession("again", { messages: [user("bbbb", 1)] }, defaultSettings);
    expect(loadSession("again")?.messages.map((m) => m.text)).toEqual(["bbbb"]);
  });
});

describe("writePlanned", () => {
  const settings = defaultSettings;

  function planAppend(id: string, texts: string[], stored: Parameters<typeof planPersist>[2]) {
    const messages = texts.map((text, i) => user(text, i + 1));
    const data = {
      id,
      messages,
      settings,
      createdAt: stored?.row.createdAt ?? 1,
      updatedAt: 1
    };
    return planPersist(data, prepareTranscript(messages), stored);
  }

  it("plans again from the locked state when a peer wrote the chat in between", () => {
    saveSession("race", { messages: [user("a", 1)] }, settings);
    const db = ensureSessionDb();
    let plans = 0;
    const written = writePlanned(db, "race", (stored) => {
      plans += 1;
      if (plans === 1) {
        // A peer appends after our snapshot was read.
        saveSession("race", { messages: [user("a", 1), user("peer", 2)] }, settings);
      }
      return planAppend("race", ["a", "mine"], stored);
    });
    expect(written).toBe(true);
    expect(plans).toBe(2);
    expect(loadSession("race")?.messages.map((m) => m.text)).toEqual(["a", "mine"]);
    const seqs = db
      .prepare("SELECT seq FROM messages WHERE session_id = 'race' ORDER BY seq")
      .all();
    expect(seqs).toEqual([{ seq: 0 }, { seq: 1 }]);
  });

  it("applies the first plan when the chat did not change under it", () => {
    saveSession("calm", { messages: [user("a", 1)] }, settings);
    let plans = 0;
    const written = writePlanned(ensureSessionDb(), "calm", (stored) => {
      plans += 1;
      return planAppend("calm", ["a", "b"], stored);
    });
    expect(written).toBe(true);
    expect(plans).toBe(1);
    expect(loadSession("calm")?.messages.map((m) => m.text)).toEqual(["a", "b"]);
  });
});

describe("saving an edited transcript", () => {
  const settings = defaultSettings;

  function planFor(id: string, messages: Array<ReturnType<typeof user>>) {
    const db = ensureSessionDb();
    const stored = readStoredTranscriptIn(db, id);
    const data = { id, messages, settings, createdAt: 1, updatedAt: 1 };
    return planPersist(data, prepareTranscript(messages), stored);
  }

  function storedRows(id: string) {
    return ensureSessionDb()
      .prepare(
        `SELECT seq, restore_index, order_value, role, created_at, message_json
         FROM messages WHERE session_id = ? ORDER BY seq`
      )
      .all(id);
  }

  function expectSameAsFreshWrite(id: string, messages: Array<ReturnType<typeof user>>) {
    saveSession(`${id}-fresh`, { messages: messages.map((m) => ({ ...m })) }, settings);
    expect(storedRows(id)).toEqual(storedRows(`${id}-fresh`));
  }

  /** Message-table writes issued while `fn` runs. */
  function messageWrites(fn: () => void): string[] {
    const proto = Object.getPrototypeOf(ensureSessionDb().prepare("SELECT 1"));
    const original = proto.run;
    const seen: string[] = [];
    proto.run = function (this: { sourceSQL: string }, ...args: unknown[]) {
      if (/messages/.test(this.sourceSQL) && /^\s*(INSERT|UPDATE|DELETE)/i.test(this.sourceSQL)) {
        seen.push(`${this.sourceSQL.trim().split(/\s+/)[0]} seq=${String(args[1])}`);
      }
      return original.apply(this, args);
    };
    try {
      fn();
    } finally {
      proto.run = original;
    }
    return seen;
  }

  it("writes only the edited row when a middle message changes", () => {
    const base = [user("a", 1), user("b", 2), user("c", 3), user("d", 4)];
    saveSession("mid", { messages: base }, settings);
    const edited = [base[0]!, user("B", 2), base[2]!, base[3]!];
    expect(planFor("mid", edited)?.rows.map((row) => row.seq)).toEqual([1]);
    saveSession("mid", { messages: edited }, settings);
    expect(loadSession("mid")?.messages.map((m) => m.text)).toEqual(["a", "B", "c", "d"]);
    expectSameAsFreshWrite("mid", edited);
  });

  it("writes one row for an in-place edit of the last message and none for the rest", () => {
    const base = [user("a", 1), user("b", 2), user("c", 3)];
    saveSession("last", { messages: base }, settings);
    const edited = [base[0]!, base[1]!, { ...base[2]!, text: "c, patched" }];
    expect(messageWrites(() => saveSession("last", { messages: edited }, settings))).toEqual([
      "INSERT seq=2"
    ]);
    expectSameAsFreshWrite("last", edited);
  });

  it("writes only the appended rows for an append", () => {
    const base = [user("a", 1), user("b", 2)];
    saveSession("append", { messages: base }, settings);
    const grown = [...base, user("c", 3), user("d", 4)];
    const plan = planFor("append", grown);
    expect(plan?.rows.map((row) => row.seq)).toEqual([2, 3]);
    expect(plan?.truncateFrom).toBeNull();
    saveSession("append", { messages: grown }, settings);
    expectSameAsFreshWrite("append", grown);
  });

  it("deletes the rows behind a rewound transcript", () => {
    const base = [user("a", 1), user("b", 2), user("c", 3), user("d", 4)];
    saveSession("rewind", { messages: base }, settings);
    const rewound = base.slice(0, 2);
    const plan = planFor("rewind", rewound);
    expect(plan?.rows).toEqual([]);
    expect(plan?.truncateFrom).toBe(2);
    saveSession("rewind", { messages: rewound }, settings);
    expect(storedRows("rewind")).toHaveLength(2);
    expectSameAsFreshWrite("rewind", rewound);
  });

  it("deletes and edits in one save when a rewound transcript also changed", () => {
    const base = [user("a", 1), user("b", 2), user("c", 3), user("d", 4)];
    saveSession("both", { messages: base }, settings);
    const next = [base[0]!, user("B", 2)];
    saveSession("both", { messages: next }, settings);
    expectSameAsFreshWrite("both", next);
  });

  it("rewrites the rows a reorder moved", () => {
    const base = [user("a", 1), user("b", 2), user("c", 3), user("d", 4)];
    saveSession("order", { messages: base }, settings);
    const swapped = [base[0]!, base[2]!, base[1]!, base[3]!];
    expect(planFor("order", swapped)?.rows.map((row) => row.seq)).toEqual([1, 2]);
    saveSession("order", { messages: swapped }, settings);
    expect(loadSession("order")?.messages.map((m) => m.text)).toEqual(["a", "c", "b", "d"]);
    expectSameAsFreshWrite("order", swapped);
  });

  it("re-indexes later rows when an edit changes what restore keeps", () => {
    const base = [user("a", 1), user("b", 2), user("c", 3)];
    saveSession("reindex", { messages: base }, settings);
    const dropped = [
      base[0]!,
      { role: "system", text: "Welcome to Mokun. Hi.", createdAt: 2 },
      base[2]!
    ];
    saveSession("reindex", { messages: dropped }, settings);
    expectSameAsFreshWrite("reindex", dropped);
    const page = selectMessagePage(ensureSessionDb(), "reindex", Infinity, 10);
    expect(page.messages.map((m) => m.restoreIndex)).toEqual([0, 1]);
  });
});

describe("a chat's own thinking level", () => {
  it("is saved with the chat, kept by a save that omits it and cleared by null", () => {
    const messages = [user("go", 1)];
    saveSession("deep-chat", { messages, chatThinkingMode: "high" }, defaultSettings);
    expect(loadSession("deep-chat")?.chatThinkingMode).toBe("high");

    saveSession("deep-chat", { messages }, defaultSettings);
    expect(loadSession("deep-chat")?.chatThinkingMode).toBe("high");

    saveSession("deep-chat", { messages, chatThinkingMode: null }, defaultSettings);
    expect(loadSession("deep-chat")?.chatThinkingMode).toBeUndefined();
  });
});
