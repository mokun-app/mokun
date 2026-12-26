/**
 * Session-scope reducer — the store adopting a different chat.
 *
 * Class of concern: every field in `AgentState` belongs either to the *app*
 * (mode, workspace, provider health) or to the *session* (transcript, model
 * pick, staged attachments, live turn, telemetry, harness notices). Four
 * transitions cross that boundary — create, switch, activate-empty, IPC load —
 * and a field one of them forgets bleeds into the next chat: staged images
 * attach to the following message, the context meter keeps the previous chat's
 * fill, harness notices outlive their conversation.
 *
 * One reducer owns the boundary. A new session-scoped field is cleared for
 * every transition by being listed here once.
 */
import type { AgentState } from "../../contracts/agent-state.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { emptyHarnessObservability } from "../harness-observability.js";
import type { TodoItem } from "../../tools/todo.js";
import type { MainModelPick } from "../../models/role-provider-policy.js";

export interface BeginSessionArgs {
  sessionId: string;
  /** The entered chat's composer pick; `null` keeps the current one. */
  modelPick: MainModelPick | null;
  messages: StoreMessage[];
  todos: TodoItem[];
  activeTodoObligationEpochId?: string | null;
}

/** The session's own thinking level; `undefined` returns it to the app setting. */
export function withSessionThinkingState(prev: AgentState, mode: string | undefined): AgentState {
  if (prev.chatThinkingMode === mode) return prev;
  const { chatThinkingMode: _previous, ...rest } = prev;
  return mode === undefined ? rest : { ...rest, chatThinkingMode: mode };
}

export function beginSessionState(prev: AgentState, args: BeginSessionArgs): AgentState {
  return {
    ...prev,
    sessionId: args.sessionId,
    ...(args.modelPick
      ? { activeModel: args.modelPick.model, activeProvider: args.modelPick.provider }
      : {}),
    messages: args.messages,
    todos: args.todos,
    activeTodoObligationEpochId: args.activeTodoObligationEpochId ?? null,
    // Staged, not-yet-sent input belongs to the chat it was staged in.
    attachments: [],
    // Generation state — a switch never inherits the previous run's phase.
    generating: false,
    generationPhase: "idle",
    generationNotice: undefined,
    generationFailureKind: undefined,
    isLoading: false,
    isPaused: false,
    streamingText: null,
    streamingReasoning: null,
    activeSubAgents: [],
    activeTool: null,
    activeToolCallId: null,
    composerQueue: [],
    // Telemetry describes one conversation's turn — the meters must not carry
    // the previous chat's numbers until the next turn happens to overwrite them.
    promptProgress: undefined,
    tokensPerSecond: undefined,
    cacheHitRatio: undefined,
    completionTokens: 0,
    contextTokens: 0,
    contextBreakdown: undefined,
    // Presentation + harness surfaces.
    liveTurnPresentation: null,
    toolCallRecords: [],
    toolCallLifecycleLog: [],
    harnessObservability: emptyHarnessObservability(),
    harnessInlineNotice: null,
    activeSkills: undefined
    // `pendingPermission` / `pendingUserInput` are NOT dropped here: they hold
    // a `resolve` callback an awaiting tool call still depends on. Cancelling the run (`AgentController.cancel`) settles them.
  };
}

/**
 * The app's half of `AgentState`: what every conversation of the process
 * shows alike. A new conversation's store is seeded from the focused one with
 * exactly these, and the host fans app updates out to every live store.
 * Everything else is the session's (reset above, or carried by its owner:
 * pending asks, the usage ledger, the task budget, the context window).
 */
export const APP_SCOPED_STATE_KEYS = [
  "providerHealth",
  "mcpConnected",
  "mcpTotal",
  "currentView",
  "skillsVersion"
] as const satisfies readonly (keyof AgentState)[];

export type AppScopedState = Pick<AgentState, (typeof APP_SCOPED_STATE_KEYS)[number]>;

export function appScopedState(state: AgentState): Partial<AppScopedState> {
  const out: Partial<AppScopedState> = {};
  for (const key of APP_SCOPED_STATE_KEYS) {
    if (state[key] !== undefined) (out as Record<string, unknown>)[key] = state[key];
  }
  return out;
}

/** Highest `order` in a restored transcript — the message counter continues from here. */
export function maxMessageOrder(messages: StoreMessage[]): number {
  return messages.reduce((max, message) => Math.max(max, message.order), 0);
}
