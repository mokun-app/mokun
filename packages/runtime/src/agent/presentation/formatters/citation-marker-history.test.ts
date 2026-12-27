import { describe, expect, it } from "vitest";

import { AgentStore } from "../../store/agent-store.js";
import { toFullProviderHistoryMessages } from "../../history-utils.js";
import { AgentEventBridge } from "../../event-bridge/agent-event-bridge.js";
import { restoreSessionMessages } from "../../../sessions/session-restore.js";
import { migrateTurnPresentations } from "../turn-presentation-migrate.js";
import type { StoreMessage } from "../../../contracts/store-message.js";

const URL_A = "https://kites.example/guide";

function stored(text: string, citations?: StoreMessage["citations"]): StoreMessage[] {
  return [
    { id: "u1", order: 1, role: "user", text: "How do kites fly?", createdAt: 1 },
    {
      id: "a1",
      order: 2,
      role: "assistant",
      text,
      createdAt: 2,
      ...(citations ? { citations } : {})
    }
  ];
}

const history = (messages: StoreMessage[]) =>
  toFullProviderHistoryMessages({ messages } as never).map((message) => message.content);

describe("restored answers get their citation links", () => {
  it.each([
    ["Lift [1].", `Lift [1](<${URL_A}>).`],
    ["Lift [S1].", `Lift [1](<${URL_A}>).`]
  ])("links %s and keeps what the model reads", (before, after) => {
    const messages = stored(before, [{ url: URL_A }]);
    const first = migrateTurnPresentations(messages);
    expect(first.changed).toBe(true);
    expect(first.messages[1]).toMatchObject({ text: after, modelText: before });
    expect(history(first.messages)).toEqual(history(messages));
    const reloaded = restoreSessionMessages(JSON.parse(JSON.stringify(first.messages)), "r");
    expect(migrateTurnPresentations(reloaded).changed).toBe(false);
    expect(history(reloaded)).toEqual(history(messages));
  });

  it.each([stored(`Lift [1](<${URL_A}>).`, [{ url: URL_A }]), stored("Lift [1].")])(
    "leaves an already linked or unsourced answer alone",
    (...messages) => {
      const result = migrateTurnPresentations(messages);
      expect(result.changed).toBe(false);
      expect(result.messages[1]).toBe(messages[1]);
    }
  );
});

describe("a committed answer", () => {
  function commit(content: string): StoreMessage {
    let emit: (event: unknown) => void = () => {};
    const orchestrator = {
      on: (handler: (event: unknown) => void) => {
        emit = handler;
        return () => {};
      }
    };
    const store = new AgentStore({ messages: [] });
    const bridge = new AgentEventBridge(orchestrator as never, store, 0);
    bridge.attach();
    store.applyUserMessage("How do kites fly?");
    emit({ type: "turn_started", orchestratorId: "main" });
    emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "web_search",
      toolCallId: "c1",
      output: JSON.stringify([{ url: URL_A, title: "Kite guide" }])
    });
    emit({ type: "turn_ended", orchestratorId: "main", content });
    return store.getState().messages.at(-1)!;
  }

  it("shows the link while the history keeps the authored text", () => {
    const answer = commit("Lift [1].");
    expect(answer.text).toBe(`Lift [1](<${URL_A}>).`);
    expect(answer.modelText).toBe("Lift [1].");
    expect(toFullProviderHistoryMessages({ messages: [answer] } as never)[0]!.content).toBe(
      "Lift [1]."
    );
  });

  it("carries the sources of an answer without markers", () => {
    const answer = commit("Kites fly by lift.");
    expect(answer.text).toBe("Kites fly by lift.");
    expect(answer.modelText).toBeUndefined();
    expect(answer.citations?.map((source) => source.url)).toEqual([URL_A]);
    const restored = migrateTurnPresentations([answer]).messages[0]!;
    expect(restored.citations).toEqual(answer.citations);
  });
});
