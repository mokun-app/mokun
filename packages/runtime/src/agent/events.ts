/**
 * Agent event types and event emitter for the sub-agent management system.
 *
 * Replaces late-main's Go channel-based event system with a TypeScript
 * callback/event-emitter pattern. Each event carries an orchestrator ID
 * for multi-agent routing.
 */

import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import type { ToolOutcomePresentation } from "./airlock/types.js";
import type { TurnPhase } from "./turn/run/turn-phase.js";
import type { TaskBudgetSnapshot } from "../contracts/task-budget.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import type { HarnessStopCode } from "../display-catalog/harness-stop.js";
import type { HarnessTextBlock, TransportRetryDiscard } from "../contracts/agent-state.js";
import type {
  CompactionBridgeSource,
  CompactionTrigger,
  RetainedAnchor
} from "../contracts/compaction-checkpoint-types.js";

// ---------------------------------------------------------------------------
// Event types
// ---------------------------------------------------------------------------

/** Unique identifier for each agent/orchestrator instance. */
export type OrchestratorId = string;

/** Status values an orchestrator can report during its lifecycle. */
export type AgentStatus = "thinking" | "idle" | "error" | "closed";

/** All possible agent event types. */
export type AgentEventType =
  | "compaction_activity"
  | "context_compacted"
  | "status"
  | "content"
  | "child_added"
  | "child_progress"
  | "child_finished"
  | "harness_check"
  | "tool_call"
  | "tool_progress"
  | "tool_result"
  | "turn_started"
  | "turn_phase"
  | "turn_discarded"
  | "turn_ended"
  | "stream_telemetry";

// ---------------------------------------------------------------------------
// Event interfaces (discriminated unions)
// ---------------------------------------------------------------------------

/** Base event carried by every agent. */
export interface AgentEvent {
  type: AgentEventType;
  orchestratorId: OrchestratorId;
}

/** Emitted when the orchestrator's status changes. */
export interface StatusAgentEvent extends AgentEvent {
  type: "status";
  status: AgentStatus;
  error?: Error;
}

/** Emitted with streamed content, reasoning, or tool calls. */
export interface ContentAgentEvent extends AgentEvent {
  type: "content";
  content?: string;
  reasoningContent?: string;
  toolCalls?: ProviderToolCall[];
}

/**
 * Emitted when a sub-agent run starts: a spawn, or a resume after the main
 * agent messaged a finished agent (`resumed`). `goal` is the short label (spawn
 * `description`, else the brief); `brief` the full brief or message.
 */
export interface ChildAddedAgentEvent extends AgentEvent {
  type: "child_added";
  childId: OrchestratorId;
  childName: string;
  agentType?: "explore" | "general";
  /** The named agent file it runs as. */
  definition?: string;
  goal?: string;
  brief?: string;
  resumed?: boolean;
  /** The parent's tool call that started this run. */
  spawnToolCallId?: string;
}

/** Structured progress of a running sub-agent (replaces `[name] ⚙ …` content strings). */
export interface ChildProgressAgentEvent extends AgentEvent {
  type: "child_progress";
  childId: OrchestratorId;
  childName: string;
  progress: import("./sub-agent/types.js").SubAgentProgress;
}

/** Emitted when a sub-agent run ends; the agent stays resumable. */
export interface ChildFinishedAgentEvent extends AgentEvent {
  type: "child_finished";
  childId: OrchestratorId;
  childName: string;
  outcome: "completed" | "partial" | "failed";
  /** The report this run handed the parent (absent when it produced none). */
  report?: string;
}

/** Emitted when an individual tool call begins execution. */
export interface ToolCallAgentEvent extends AgentEvent {
  type: "tool_call";
  toolName: string;
  toolCallId?: string;
  arguments?: string;
}

/** Live progress of a running tool call (`display-catalog/tool-progress.ts`) — presentation only. */
export interface ToolProgressAgentEvent extends AgentEvent {
  type: "tool_progress";
  toolName: string;
  toolCallId: string;
  progress: import("../display-catalog/tool-progress.js").ToolProgressUpdate;
}

/** A check the harness runs on its own takes time (`harness-check-progress.ts`); null once it is over. */
export interface HarnessCheckAgentEvent extends AgentEvent {
  type: "harness_check";
  progress: import("../display-catalog/tool-progress.js").ToolProgressUpdate | null;
}

/** Emitted when an individual tool call finishes execution. */
export interface ToolResultAgentEvent extends AgentEvent {
  type: "tool_result";
  toolName: string;
  toolCallId?: string;
  arguments?: string;
  output: string;
  outcome?: ToolOutcomePresentation;
  /** A preview answered in the tool's place (`reportSimulatedResult`): nothing ran. */
  simulated?: true;
  /** Human-only unified diff — never stored in model history. */
  uiDiff?: string;
  /** Dual-channel GUI summary — never model history. */
  displaySummary?: string;
  /** Catalog phrase behind `displaySummary`: the wire shows it in the client's language. */
  displayPhrase?: import("../contracts/presentation-types.js").DisplayPhrase;
  /** Expand-only action lines for presentation. */
  displayActions?: string[];
  /** Catalog phrases behind lines of `displayActions`: the wire shows them in the client's language. */
  displayActionPhrases?: import("../contracts/presentation-types.js").DisplayPhrase[];
  /** Citation sources the tool declared (a local file + unit anchor, a loaded page's icon) — GUI only. */
  sources?: Array<{ url: string; title?: string; snippet?: string; favicon?: string }>;
  /** MCP App view (binding + preserved result) — GUI only, never model history. */
  mcpApp?: import("../contracts/mcp-app-meta.js").McpAppChannel;
  /** Expanded-row body (facts / output / failure / images) — GUI only, never model history. */
  detail?: import("../contracts/step-detail-types.js").StepDetail;
}

export interface TurnStartedAgentEvent extends AgentEvent {
  type: "turn_started";
}

export interface TurnPhaseAgentEvent extends AgentEvent {
  type: "turn_phase";
  phase: TurnPhase;
}

export interface TurnDiscardedAgentEvent extends AgentEvent {
  type: "turn_discarded";
  /** User-facing explanation shown in chat when a streamed turn is retracted. */
  reason?: string;
  /** `reason` as a catalog phrase, rendered in each client's UI language. */
  copy?: DisplayPhrase;
  /**
   * When true, the discarded draft was buffered (never streamed to the client),
   * so the UI must drop it without a trace instead of preserving it as a
   * retracted message (e.g. a redirected tool batch or a soft-continue retry).
   */
  silent?: boolean;
  /**
   * The very same answer is being re-committed in this frame — the retraction is
   * a mechanical re-emit (e.g. attaching a note), not a withdrawal.
   *
   * Distinct from `silent`: the rail and the tool records must SURVIVE (they are
   * history the re-commit hangs under), only the "Mokun withdrew the completed
   * answer" notice must not fire. Without this the D1 acceptance path — whose
   * entire point is that the answer is delivered — announced that it had been
   * withdrawn, one frame before showing it again.
   */
  recommitted?: boolean;
  /** Debug-only audit metadata for why a visible draft was retracted. */
  audit?: TurnDiscardEventAudit;
}

export interface TurnDiscardEventAudit {
  code?: string;
  contentChars?: number;
  reasoningChars?: number;
  expectedToolCall?: boolean;
  forcedToolChoice?: boolean;
  /** Structured user line of a transport retry (rendered per UI language by the display catalog). */
  transport?: TransportRetryDiscard;
}

export interface TurnEndedAgentEvent extends AgentEvent {
  type: "turn_ended";
  content?: string;
  reasoningContent?: string;
  toolCalls?: ProviderToolCall[];
  /** Set when this turn ends the run by harness decision (`harness-stop.ts`). */
  stopCode?: HarnessStopCode;
  /** Harness blocks inside `content` (`StoreMessage.harnessBlocks`). */
  harnessBlocks?: HarnessTextBlock[];
}

/** Emitted with streaming telemetry (prompt progress, tokens/sec). */
export interface StreamTelemetryAgentEvent extends AgentEvent {
  type: "stream_telemetry";
  /** Prompt processing progress (0.0–1.0), as LM Studio streams it. */
  promptProgress?: number;
  /** Tokens generated in this event. */
  completionTokensDelta?: number;
  /** Exact total completion tokens for this turn (from final usage chunk — overrides delta accumulation). */
  completionTokensTotal?: number;
  /** Cumulative tokens per second rate. */
  tokensPerSecond?: number;
  /** Number of prompt (input) tokens used in this turn, from usage chunk. */
  promptTokens?: number;
  /** Prompt tokens actually prefilled this request (usage total − cached; else llama.cpp `timings.prompt_n`). */
  promptTokensProcessed?: number;
  /** Prompt tokens reused from the provider's KV cache (usage `cached_tokens`; else `timings.cache_n`). */
  promptTokensCached?: number;
  /**
   * KV/prefix-cache hit ratio for this request (cached / (cached + prefilled)),
   * 0.0–1.0. Low values on long conversations mean the prompt prefix changed
   * and the server re-prefilled — the dominant latency cost on local hardware.
   */
  cacheHitRatio?: number;
  /** Cumulative submit task-budget snapshot for GUI display. */
  taskBudget?: TaskBudgetSnapshot;
  /** What the request just assembled is made of; sent with its estimated `promptTokens`. */
  contextBreakdown?: import("./context-breakdown.js").ContextBreakdown;
  /** Honest provider usage for the turn that just ended (no guessed USD). */
  usageTurn?: import("./turn/provider-limits/usage-ledger.js").ProviderUsageReport & {
    submitId?: string;
    /** Set when a sub-agent made the request — booked under its own id. */
    agentId?: string;
  };
}

/**
 * Emitted while history compaction / context-bridge work is in flight.
 * GUI maps this to generationPhase "compacting" — do not use status:"thinking"
 * (that resets loading chrome; assemble-request explicitly avoids it).
 */
export interface CompactionActivityAgentEvent extends AgentEvent {
  type: "compaction_activity";
  active: boolean;
  /** Why the compaction runs; absent on the closing event. */
  trigger?: CompactionTrigger;
}

/**
 * A context bridge was committed to model history. Carries what the transcript
 * row needs to become a checkpoint (`compaction-checkpoint.ts`): the bridge
 * text and the anchors of the messages the bridge did not replace.
 */
export interface ContextCompactedAgentEvent extends AgentEvent {
  type: "context_compacted";
  trigger: CompactionTrigger;
  summary: string;
  bridgeSource: CompactionBridgeSource;
  replacedMessages: number;
  retained: RetainedAnchor[];
}

/** Union of all agent event variants. */
export type AnyAgentEvent =
  | StatusAgentEvent
  | ContentAgentEvent
  | ChildAddedAgentEvent
  | ChildProgressAgentEvent
  | ChildFinishedAgentEvent
  | ToolCallAgentEvent
  | ToolProgressAgentEvent
  | ToolResultAgentEvent
  | TurnStartedAgentEvent
  | TurnPhaseAgentEvent
  | TurnDiscardedAgentEvent
  | TurnEndedAgentEvent
  | StreamTelemetryAgentEvent
  | CompactionActivityAgentEvent
  | HarnessCheckAgentEvent
  | ContextCompactedAgentEvent;

// ---------------------------------------------------------------------------
// Event emitter (callback-based, no external dependencies)
// ---------------------------------------------------------------------------

/** Handler function for agent events. */
export type AgentEventHandler = (event: AnyAgentEvent) => void;

/** Subscription handle that can be used to remove the listener. */
export interface EventSubscription {
  unsubscribe(): void;
}

/**
 * Lightweight event emitter for agent events.
 *
 * Supports subscribing with a callback and unsubscribing via the returned
 * handle. All handlers are called synchronously in registration order.
 */
export class AgentEventEmitter {
  private readonly handlers = new Map<string, AgentEventHandler>();
  private nextId = 0;

  /**
   * Register an event handler. Returns a subscription handle for removal.
   * @param handler — callback invoked for every event
   */
  on(handler: AgentEventHandler): EventSubscription {
    const id = `sub-${this.nextId++}`;
    this.handlers.set(id, handler);

    return {
      unsubscribe: () => {
        this.handlers.delete(id);
      }
    };
  }

  /**
   * Register an event handler that is only called once.
   */
  once(handler: AgentEventHandler): EventSubscription {
    let called = false;
    const wrapper = (event: AnyAgentEvent) => {
      if (!called) {
        called = true;
        handler(event);
      }
    };
    const sub = this.on(wrapper);

    return {
      unsubscribe: () => {
        called = true;
        sub.unsubscribe();
      }
    };
  }

  /** Emit an event to all registered handlers. */
  emit(event: AnyAgentEvent): void {
    for (const handler of this.handlers.values()) {
      handler(event);
    }
  }

  /** Remove all registered handlers. */
  clear(): void {
    this.handlers.clear();
  }

  /** Number of currently registered handlers. */
  get listenerCount(): number {
    return this.handlers.size;
  }
}
