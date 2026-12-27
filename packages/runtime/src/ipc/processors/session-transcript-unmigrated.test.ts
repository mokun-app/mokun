import { describe, expect, it, vi } from "vitest";

import type { StoreMessage } from "../../contracts/store-message.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

import {
  handleFetchOlderMessages,
  handleLoadSession,
  handlePeekSession
} from "./session-transcript-handlers.js";

/** A record as a host without migrating loaders hands it out: a tool row without presentation. */
const record = {
  messages: [
    { id: "u1", order: 1, role: "user", text: "open notes", createdAt: 1 },
    {
      id: "t1",
      order: 2,
      role: "tool",
      toolName: "read_file",
      toolCallId: "c1",
      text: "x",
      createdAt: 2
    },
    { id: "a1", order: 3, role: "assistant", text: "Done.", createdAt: 3 }
  ]
};

function context(beginSession = vi.fn()) {
  const deps = {
    store: {
      getState: () => ({ sessionId: "live", messages: [] }),
      beginSession,
      applyNotice: vi.fn()
    },
    agentController: { restoreHistory: vi.fn() },
    loadSession: () => record
  } as unknown as IpcServerDeps;
  return { deps, broadcastSessionListUpdated: () => undefined };
}

const toolRow = (result: unknown) =>
  (result as { messages: StoreMessage[] }).messages.find((message) => message.role === "tool");

describe("a record read without a migrating loader", () => {
  it("is migrated when peeked and when paged back", () => {
    expect(toolRow(handlePeekSession(context(), { id: "other" }))?.presentation).toBeDefined();
    const older = handleFetchOlderMessages(context(), { id: "other", beforeOrder: 10 });
    expect(toolRow(older)?.presentation).toBeDefined();
  });

  it("is migrated when loaded into the store", () => {
    const beginSession = vi.fn();
    handleLoadSession(context(beginSession), { id: "other" });
    const { messages } = beginSession.mock.calls[0]![0] as { messages: StoreMessage[] };
    expect(messages[1]?.presentation).toBeDefined();
    expect(messages[2]?.turnPresentation?.steps).toHaveLength(1);
  });
});
