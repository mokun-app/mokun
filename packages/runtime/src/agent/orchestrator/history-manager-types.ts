/**
 * Shared types and constants for HistoryManager and its domain modules.
 */
import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import type { WatermarkDecision } from "../compaction-watermark.js";
import type { CompactionBridgeSource, CompactionTrigger } from "../compaction-checkpoint-types.js";

/**
 * Everything the compaction call needs to run as an APPEND-TURN on the live
 * conversation instead of as a side request.
 *
 * A side request with its own `messages` array, system prompt, no tools and
 * `enable_thinking: false` is four simultaneous prefix breaks at byte 0 on a
 * single-slot llama.cpp: the bridge itself prefills cold AND evicts the main
 * conversation.
 *
 * Sending the identical prefix (same system prompt, same tool block, same
 * template kwargs, the full live history) with the summary prompt appended at
 * the end makes the bridge an ordinary append: the server reuses the cache and
 * only prefills the new tail.
 */
export interface CompactionBridgeTurn {
  /** The live system prompt — must be byte-identical to the turn's. */
  systemPrompt: string;
  /** The live (run-frozen) tool block, sent with `tool_choice: "none"`. */
  tools: ProviderToolDefinition[] | undefined;
  /** Session-frozen template kwargs flag — not per-turn `effectiveThinking`. */
  enableThinking: boolean;
  /** Session `reasoning_effort` and the live row it samples with — see `WarmTurnSurface`. */
  reasoningEffort?: import("../thinking-mode-config.js").ReasoningEffortWire;
  sampling?: import("../../models/sampling-policy.js").SamplingParams;
  /**
   * The live turn's view of native history (family hint, in-band catalog and
   * re-encoding), applied to the bridge's prefix so the append-turn serves the
   * same head. Absent: the native history is the live view.
   */
  renderLivePrefix?: (messages: ProviderMessage[]) => ProviderMessage[];
  /**
   * Read-only snapshot of the active run controls — goal anchors for the
   * bridge seed (e.g. the workplan block). Deliberately NOT
   * `host.withRunControls`: that one counts a serve and writes into history.
   */
  readRunControlTail: () => ProviderMessage[];
  /**
   * Hard ceiling of the served context window. The append-turn carries the
   * live prefix, so when that prefix plus the summary brief would not fit,
   * polish is skipped and the deterministic seed is committed instead.
   * Never fall back to an isolated `bridge-side` family — that evicts the
   * single-slot cache.
   */
  contextCeilingTokens: number | undefined;
  /** The run's cancel signal: a cancelled bridge call commits nothing. */
  abortSignal?: AbortSignal;
}

/** Summary prompt + reply reserved on top of the live prompt for the bridge turn. */
export const BRIDGE_APPEND_TURN_OVERHEAD_TOKENS = 2_400;

/**
 * Marker left behind when raw messages are dropped to fit the prompt budget.
 *
 * It carries NO dropped-count and NO reason string, and that is the whole point.
 * The marker lands at history index 0 — in the request, directly behind the
 * system prompt — and under sustained budget pressure retention re-runs on
 * EVERY turn. Any number inside this text therefore changes from turn to turn at
 * the second-earliest position in the prompt, and the provider must re-prefill
 * the entire conversation behind it.
 *
 * The count and the reason still reach the operator — the callers record them on
 * their recovery events, and `MOKUN_DEBUG_PREFIX` logs them — where they cost no
 * cache. The model never needed the number.
 */
export const RETAINED_HISTORY_MARKER =
  "[Older raw messages were dropped to fit the prompt budget. Use workspace tools to re-read " +
  "exact file contents if needed; continue from the saved workspace and current todo state.]";

/** Prefix of the system message that replaces a compacted history region. */
export const CONTEXT_BRIDGE_HEADER = "## INTERMEDIATE CONTEXT BRIDGE\n";

/**
 * Kinds of context removal the loop-level guards must know about.
 *
 * Both tell the model, in their own words, to **re-read** what they took
 * (`RETAINED_HISTORY_MARKER`, the context bridge).
 * The counters that punish re-reading — the explore budget, floor discovery,
 * modified-path reads, spec re-reads — live on `LoopTurnContext`,
 * which this module cannot import. So removal is reported as an EVENT and the
 * orchestrator resets those counters: whoever takes context away pays for
 * getting it back.
 */
export type ContextRemovalKind = "compaction" | "retention";

export interface CompactionProvenance {
  readonly bridgeFingerprint: string;
  readonly replacedRange: [number, number];
  readonly decisions: WatermarkDecision[];
}

export interface ContextRemovalEvent {
  readonly kind: ContextRemovalKind;
  /** Free-text reason for traces; never shown to the model (it would move bytes). */
  readonly reason: string;
}

/** What a committed bridge reports to the transcript (`ContextCompactedAgentEvent`). */
export interface BridgeCommit {
  trigger: CompactionTrigger;
  summary: string;
  bridgeSource: CompactionBridgeSource;
  replacedMessages: number;
  /** The model-history messages that survived the bridge, in order. */
  retained: readonly ProviderMessage[];
}

export interface HistoryCompactionOptions {
  /** What starts this compaction, as the transcript row names it. Default `auto`. */
  trigger?: CompactionTrigger;
  /** Compact even when the token estimate is still below the usual threshold. */
  force?: boolean;
  /**
   * User-initiated compact (`/compact`): allow structural bridge splicing even
   * inside the model-bridge epoch. Automatic pressure paths use the growth gate
   * in `shouldAllowMidEpochStructuralCompaction` instead; only an explicit user
   * control may skip that check entirely.
   */
  bypassEpochGate?: boolean;
  /**
   * Prompt is already over the live budget. Shrinks keep-recent so short /
   * tool-heavy threads are not vetoed by the default turn-count gate.
   */
  tokenPressure?: boolean;
  /**
   * Prefer this estimate (same units as `thresholdTokens`) over the internal
   * raw o200k history sum — assemble passes the calibrated prompt estimate.
   */
  estimatedTokens?: number;
  /** Number of recent semantic user/assistant turns to preserve after the bridge. */
  keepRecentTurns?: number;
  /** Number of raw recent messages to preserve if the bridge model call fails. */
  fallbackRecentMessages?: number;
  /** Optional workplan excerpt for deterministic Progress/Next Steps. */
  workplanExcerpt?: string;
  /** Optional evidence ledger lines for Critical Context. */
  evidenceLines?: string[];
  /** Optional changed-file list from the current run. */
  changedFiles?: string[];
  /**
   * Live request shape. When present and the live prompt still fits under
   * `contextCeilingTokens`, the bridge summary is requested via
   * `buildWarmSideCall` as an append-turn. Otherwise the deterministic seed
   * is committed with no LLM call — never a cold isolated `bridge-side` family.
   */
  bridgeTurn?: CompactionBridgeTurn;
}

export interface HistoryCompactionResult {
  compacted: boolean;
  summary?: string;
  /**
   * How the committed bridge text was produced. Absent when compaction was a
   * raw retain / drop rather than a bridge.
   */
  bridgeSource?: CompactionBridgeSource;
}

export function isContextBridgeMessage(message: ProviderMessage | undefined): boolean {
  return (
    message?.role === "system" &&
    typeof message.content === "string" &&
    message.content.startsWith(CONTEXT_BRIDGE_HEADER)
  );
}

/** Recompute history optimizations only every N semantic turns (see buildRequestMessages). @provenance design */
export const HISTORY_OPTIMIZATION_EPOCH_TURNS = 8;

/**
 * How often the MODEL may be asked to polish a bridge, in semantic turns.
 * Same value as the history-optimization epoch — see HistoryManager.
 */
export const MODEL_BRIDGE_EPOCH_TURNS = HISTORY_OPTIMIZATION_EPOCH_TURNS;
