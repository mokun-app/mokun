import { describe, expect, it } from "vitest";

import { AgentStore } from "./agent-store.js";
import { settlePassiveQueueItems } from "./agent-controller-composer-flush.js";
import { ControllerSessionState } from "./agent-controller-session-state.js";
import { normalizeComposerQueueItem } from "./composer-queue.js";
import type { AgentOrchestrator } from "./orchestrator.js";
import { recordSessionNote } from "./session-message-note.js";
import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";

const ORIGIN = { sessionId: "sess-a", intent: "inform" as const, hop: 1 };
const TEXT = "[Message from another Mokun session: session sess-a]\n\nDo not touch src/scene.js";

function fakeOrchestrator(history: ProviderMessage[]): AgentOrchestrator {
  return {
    getHistory: () => history,
    appendHistoryMessage: (message: ProviderMessage) => void history.push(message)
  } as unknown as AgentOrchestrator;
}

describe("recordSessionNote", () => {
  it("adds the row without a run and appends to the end of a warm history", () => {
    const store = new AgentStore({ sessionId: "sess-b", messages: [] });
    const session = new ControllerSessionState();
    const history: ProviderMessage[] = [
      { role: "user", content: "earlier ask" },
      { role: "assistant", content: "earlier answer" }
    ];
    session.sessionOrchestrator = fakeOrchestrator(history);

    recordSessionNote(store, session, TEXT, ORIGIN);

    expect(store.getState().generating).toBe(false);
    expect(store.getState().messages.at(-1)).toMatchObject({ role: "user", fromSession: ORIGIN });
    expect(history.map((message) => message.content)).toEqual([
      "earlier ask",
      "earlier answer",
      TEXT
    ]);
  });

  it("needs no history of a cold chat: the stored row is what its next run reads", () => {
    const store = new AgentStore({ sessionId: "sess-b", messages: [] });
    expect(() =>
      recordSessionNote(store, new ControllerSessionState(), TEXT, ORIGIN)
    ).not.toThrow();
    expect(store.getState().messages).toHaveLength(1);
  });

  it("notes the text on the chat's ledger as untrusted when it has one", () => {
    const store = new AgentStore({ sessionId: "sess-b", messages: [] });
    const session = new ControllerSessionState();
    const { ledger } = session.ledgerFor("sess-b");
    expect(ledger.isExposed()).toBe(false);
    recordSessionNote(store, session, TEXT, ORIGIN);
    expect(ledger.isExposed()).toBe(true);
  });
});

describe("settlePassiveQueueItems", () => {
  const fyi = normalizeComposerQueueItem({
    text: TEXT,
    steer: true,
    fromSession: ORIGIN
  })!;
  const typed = normalizeComposerQueueItem({ text: "next, please" })!;

  it("moves an FYI nobody took out of the queue into the transcript, keeping the user's items", () => {
    const store = new AgentStore({
      sessionId: "sess-b",
      messages: [],
      composerQueue: [fyi, typed]
    });
    const noted: string[] = [];
    settlePassiveQueueItems(store, (text) => noted.push(text));
    expect(noted).toEqual([TEXT]);
    expect(store.getState().composerQueue).toEqual([typed]);
  });

  it("leaves a running chat's queue alone", () => {
    const store = new AgentStore({
      sessionId: "sess-b",
      messages: [],
      generating: true,
      composerQueue: [fyi]
    });
    const noted: string[] = [];
    settlePassiveQueueItems(store, (text) => noted.push(text));
    expect(noted).toEqual([]);
    expect(store.getState().composerQueue).toEqual([fyi]);
  });
});
