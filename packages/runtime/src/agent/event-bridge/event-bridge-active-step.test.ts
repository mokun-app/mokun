/**
 * The status line's "what runs now" is the running rail step the state already
 * carries: `activeToolCallId` names it and its title is in the client's
 * language, so no client reads a tool name.
 */
import { describe, expect, it } from "vitest";

import { AgentEventBridge } from "./agent-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import { localizeLiveTurn } from "../presentation/localize-wire.js";
import { DISPLAY_LOCALES } from "../../utils/display-locale.js";
import type { LiveTurnPresentation } from "../../contracts/presentation-types.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";

class FakeOrchestrator {
  private handler: AgentEventHandler | null = null;

  on(handler: AgentEventHandler): EventSubscription {
    this.handler = handler;
    return { unsubscribe: () => (this.handler = null) };
  }

  emit(event: AnyAgentEvent): void {
    this.handler?.(event);
  }

  getQaGateState(): undefined {
    return undefined;
  }

  getEvidenceLedger(): undefined {
    return undefined;
  }

  getSlicePlanActive(): boolean {
    return false;
  }
}

const CALL_ID = "call-1";

function harness(): { store: AgentStore; orchestrator: FakeOrchestrator } {
  const store = new AgentStore({ messages: [] });
  const orchestrator = new FakeOrchestrator();
  new AgentEventBridge(orchestrator as never, store, 0, {}, undefined, undefined, null).attach();
  orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
  return { store, orchestrator };
}

/** The title of the step `activeToolCallId` names, as each UI language reads it. */
function activeStepTitles(store: AgentStore): string[] {
  const state = store.getState();
  return DISPLAY_LOCALES.map((locale) => {
    const turn = localizeLiveTurn(state.liveTurnPresentation, locale) as LiveTurnPresentation;
    const step = turn.steps.find((entry) => entry.toolCallId === state.activeToolCallId);
    expect(step?.phase).toBe("running");
    return step!.title;
  });
}

/** In `DISPLAY_LOCALES` order. */
const CASES = [
  {
    kind: "a known tool",
    toolName: "workspace_glob",
    titles: [
      "Looking for files",
      "Suche Dateien",
      "Buscando archivos",
      "Recherche de fichiers",
      "正在匹配文件",
      "ファイルを検索中"
    ]
  },
  {
    kind: "an unknown tool, in generic words",
    toolName: "invented_tool",
    titles: [
      "Working on the next step",
      "Arbeite am nächsten Schritt",
      "Trabajando en el siguiente paso",
      "Traitement de l’étape suivante",
      "正在处理下一步",
      "次の手順を実行中"
    ]
  },
  {
    kind: "an MCP tool, by server and tool",
    toolName: "mcp_slack_send",
    titles: DISPLAY_LOCALES.map(() => "Slack · Send")
  }
];

describe("the running step behind activeToolCallId", () => {
  for (const { kind, toolName, titles } of CASES) {
    it(`names ${kind} while the call streams`, () => {
      const { store, orchestrator } = harness();
      orchestrator.emit({
        type: "content",
        orchestratorId: "main",
        toolCalls: [{ id: CALL_ID, type: "function", function: { name: toolName, arguments: "" } }]
      });
      expect(store.getState().activeToolCallId).toBe(CALL_ID);
      expect(activeStepTitles(store)).toEqual(titles);
    });

    it(`names ${kind} on a call that arrives whole`, () => {
      const { store, orchestrator } = harness();
      orchestrator.emit({
        type: "tool_call",
        orchestratorId: "main",
        toolCallId: CALL_ID,
        toolName,
        arguments: "{}"
      });
      expect(activeStepTitles(store)).toEqual(titles);
    });
  }
});
