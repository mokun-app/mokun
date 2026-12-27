/** Rows stored without an id (old imports) are named the same on every read path. */
import { mkdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { loadSessionMigrating } from "../agent/controller/session-persist.js";
import { toProviderHistoryMessages } from "../agent/history-utils.js";
import { AgentStore } from "../agent/store/agent-store.js";
import type { StoreMessage } from "../contracts/store-message.js";
import { defaultSettings } from "../settings/default-settings.js";
import { restoreSessionMessages } from "./session-restore.js";
import {
  getSessionsDir,
  loadRestoredSessionMessagePage,
  loadRestoredSessionMessages,
  loadSession,
  saveSession
} from "./session-store.js";

const previousHome = process.env.HOME;
const host = { settings: defaultSettings, workspaceRoot: "/work/demo" };

beforeEach(async () => {
  process.env.HOME = await makeTempDir("mokun-idless-");
  await mkdir(getSessionsDir(), { recursive: true });
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

const call = (id: string) => [
  { id, type: "function" as const, function: { name: "read_file", arguments: '{"path":"a.csv"}' } }
];

const ROWS = [
  { role: "system", text: "Welcome to Mokun. Ask anything." },
  { role: "user", text: "compare the two tide tables" },
  { role: "assistant", text: "", toolCalls: call("c1") },
  { role: "tool", text: "tide table", toolName: "read_file", toolCallId: "c1" },
  { role: "tool", text: "tide table", toolName: "read_file" },
  { role: "assistant", text: "North is higher." },
  { role: "user", text: "thanks" },
  { role: "assistant", text: "", toolCalls: call("c2") },
  { role: "tool", text: "tide table", toolName: "read_file", toolCallId: "c2" },
  { role: "assistant", text: "Any time." }
];

function save(id: string): void {
  const messages = ROWS.map((row, i) => ({
    ...row,
    createdAt: 1_700_000_000_000 + i
  })) as unknown as StoreMessage[];
  saveSession(id, { messages }, defaultSettings, host.workspaceRoot);
}

const identity = (messages: readonly StoreMessage[]) =>
  messages.map((message) => ({
    id: message.id,
    toolCallId: message.toolCallId,
    turnId: message.turnPresentation?.turnId
  }));

const history = (messages: StoreMessage[]) =>
  toProviderHistoryMessages(
    { ...new AgentStore({ messages: [] }).getState(), messages },
    Number.MAX_SAFE_INTEGER
  );

describe("stored rows without an id", () => {
  it("get the same ids and turn ids on a full load, a page, an older page and a migrating load", () => {
    save("tides");
    const full = loadRestoredSessionMessages("tides", loadSession)!;
    expect(full.filter((message) => message.turnPresentation)).toHaveLength(2);

    const page = loadRestoredSessionMessagePage("tides", Number.POSITIVE_INFINITY, 4)!.messages;
    const older = loadRestoredSessionMessagePage("tides", page[0]!.order, 20)!.messages;
    expect(identity([...older, ...page])).toEqual(identity(full));

    const before = history(restoreSessionMessages(loadSession("tides")!.messages));
    const migrated = loadSessionMigrating(host, "tides")!;
    const opened = restoreSessionMessages(migrated.messages);
    expect(identity(opened)).toEqual(identity(full));
    expect(history(opened)).toEqual(before);
    expect(JSON.stringify(migrated.messages)).not.toContain("undefined");

    const again = loadSessionMigrating(host, "tides")!;
    expect(identity(restoreSessionMessages(again.messages))).toEqual(identity(full));
    expect(identity(loadRestoredSessionMessagePage("tides", 99, 20)!.messages)).toEqual(
      identity(full)
    );
  });
});
