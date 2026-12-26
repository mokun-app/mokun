/** Default `AgentState` construction for a fresh `AgentStore`. */
import type { AgentState } from "../../contracts/agent-state.js";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "../../models/context-window-discovery.js";
import { emptyHarnessObservability } from "../harness-observability.js";

export function createInitialAgentState(): AgentState {
  return {
    messages: [],
    attachments: [],
    activeModel: "default",
    activeProvider: "",
    providerHealth: "healthy",
    mcpConnected: 0,
    mcpTotal: 0,
    generating: false,
    generationPhase: "idle",
    generationNotice: undefined,
    generationFailureKind: undefined,
    composerQueue: [],
    activeSkills: undefined,
    pendingPermission: undefined,
    pendingUserInput: undefined,
    activeSubAgents: [],
    todos: [],
    activeTodoObligationEpochId: null,
    isPaused: false,
    sessionId: "default",
    streamingText: null,
    streamingReasoning: null,
    promptProgress: undefined,
    tokensPerSecond: undefined,
    cacheHitRatio: undefined,
    completionTokens: 0,
    isLoading: false,
    currentView: "chat",
    contextTokens: 0,
    maxContextTokens: DEFAULT_MAX_CONTEXT_TOKENS,
    contextWindowSource: "assumed",
    activeTool: null,
    activeToolCallId: null,
    liveTurnPresentation: null,
    toolCallRecords: [],
    toolCallLifecycleLog: [],
    harnessObservability: emptyHarnessObservability(),
    harnessInlineNotice: null,
    skillsVersion: 0
  };
}
