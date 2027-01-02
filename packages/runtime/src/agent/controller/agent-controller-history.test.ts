import { describe, expect, it } from "vitest";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";
import { AgentStore } from "../store/agent-store.js";
import { UsageLedger } from "../turn/provider-limits/usage-ledger.js";
import {
  cutAssistantTextInHistory,
  restoreConversationHistory
} from "./agent-controller-history.js";
import type { ControllerSessionState } from "./agent-controller-session-state.js";
import type { ControllerToolSurface } from "./agent-controller-tool-surface.js";

const ANSWER = "The ferry leaves at nine. Bring a coat, it gets windy on deck.";
const KEPT = "The ferry leaves at nine.";

function sessionWith(history: ProviderMessage[]) {
  const orchestrator = {
    history,
    getHistory: () => orchestrator.history,
    setHistory: (next: ProviderMessage[]) => {
      orchestrator.history = next;
    }
  };
  const session = {
    sessionOrchestrator: orchestrator,
    currentOrchestrator: orchestrator
  } as unknown as ControllerSessionState;
  return { session, orchestrator };
}

describe("cutAssistantTextInHistory", () => {
  it("rewrites the answer while it is the last, unserved message", () => {
    const { session, orchestrator } = sessionWith([
      { role: "user", content: "When does the ferry leave?" },
      { role: "assistant", content: ANSWER }
    ]);
    expect(cutAssistantTextInHistory(session, ANSWER, KEPT)).toBe(true);
    expect(orchestrator.history.at(-1)?.content).toBe(KEPT);
  });

  it("appends what was heard when the cancelled run committed no answer", () => {
    const history: ProviderMessage[] = [{ role: "user", content: "When does the ferry leave?" }];
    const { session, orchestrator } = sessionWith(history);
    expect(cutAssistantTextInHistory(session, ANSWER, KEPT)).toBe(true);
    expect(orchestrator.history).toEqual([...history, { role: "assistant", content: KEPT }]);
    expect(orchestrator.history.slice(0, 1)).toEqual(history);
  });

  it("leaves an answer a later request already served as it was written", () => {
    const history: ProviderMessage[] = [
      { role: "user", content: "Find the ferry" },
      { role: "assistant", content: ANSWER, tool_calls: [] },
      { role: "tool", tool_call_id: "t1", content: "timetable" }
    ];
    const { session, orchestrator } = sessionWith(history);
    expect(cutAssistantTextInHistory(session, ANSWER, KEPT)).toBe(false);
    expect(orchestrator.history).toEqual(history);
  });

  it("does not append behind an assistant message that awaits its tool results", () => {
    const history: ProviderMessage[] = [
      { role: "user", content: "Find the ferry" },
      { role: "assistant", content: "Looking it up.", tool_calls: [] }
    ];
    const { session } = sessionWith(history);
    expect(cutAssistantTextInHistory(session, ANSWER, KEPT)).toBe(false);
  });
});

describe("restoreConversationHistory", () => {
  const sessionId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

  async function contextAfterOpening(compactedLater: boolean): Promise<number | undefined> {
    const sessionsDir = await makeTempDir("mokun-reopen-");
    const ledger = new UsageLedger({ persistDir: sessionsDir });
    ledger.bindSession(sessionId);
    const turn = { sessionId, submitId: "sub-1" };
    ledger.recordTurn({ ...turn, usage: { promptTokens: 9_000, completionTokens: 40 } });
    ledger.recordTurn({ ...turn, usage: { promptTokens: 12_500, completionTokens: 60 } });
    ledger.recordTurn({ ...turn, agentId: "helper", usage: { promptTokens: 700 } });
    const store = new AgentStore();
    store.setState((prev) => ({
      ...prev,
      sessionId,
      messages: [
        {
          id: "m1",
          order: 1,
          role: "system",
          text: "",
          createdAt: Date.now() + (compactedLater ? 60_000 : -60_000),
          compaction: { status: "completed", trigger: "manual" }
        }
      ]
    }));
    const session = {
      currentOrchestrator: null,
      resetContextEpoch: () => undefined
    } as unknown as ControllerSessionState;
    const surface = { resetForSession: () => undefined } as unknown as ControllerToolSurface;
    restoreConversationHistory(session, surface, { sessionsDir }, store, []);
    return store.getState().contextTokens;
  }

  it("shows how full the context was at the chat's own last request", async () => {
    expect(await contextAfterOpening(false)).toBe(12_500);
  });

  it("claims nothing when the chat was compacted after that request", async () => {
    expect(await contextAfterOpening(true)).toBe(0);
  });
});
