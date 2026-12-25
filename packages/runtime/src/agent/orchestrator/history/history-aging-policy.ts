/**
 * Aging / deduplication / large-result-pruning policy for HistoryManager's
 * request-view render. Split out of `history-manager.ts`.
 *
 * `computeHistoryOptimizationReplacements` is pure. The caller applies it via
 * {@link resolveOptimizationCheckpoint}, which keeps stubs monotonic and freezes
 * the already-served prefix (see `HISTORY_OPTIMIZATION_EPOCH_TURNS`). Recomputing
 * from scratch each epoch would un-prune mid-history reads and break the
 * longest common prefix.
 */
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { droppedActiveSkillBodies } from "../../../skills/skill-history.js";
import { scaleToolBudget } from "../../../utils/tool-call-context.js";
import { toolCallWritesFiles } from "../../../tools/tool-effects.js";
import {
  type AgingPass,
  dedupeFileRead,
  pruneLargeResult,
  replaceAgedDocumentContext
} from "./history-aging-replacements.js";

/** Semantic "turns ago" for each message index — user/assistant messages advance age; tool/system don't. */
export function computeSemanticAges(messages: ProviderMessage[]): number[] {
  const ages = new Array<number>(messages.length);
  let age = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    ages[i] = age;
    // Treat a user prompt or assistant response as a turn boundary. Tool and
    // system messages are support material inside a turn and should not make
    // nearby reads look older just because the agent used many tools.
    if (message.role === "user" || message.role === "assistant") {
      age++;
    }
  }
  return ages;
}

export function findRecentSemanticStart(messages: ProviderMessage[], keepTurns: number): number {
  let seenTurns = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.role !== "user" && message.role !== "assistant") continue;
    seenTurns++;
    if (seenTurns >= keepTurns) return i;
  }
  return 0;
}

/**
 * A positional keep window must not open on a tool result: the sanitizer would
 * demote it, cut from its assistant `tool_calls`, to lossy system text. Returns
 * the assistant message that owns the window's leading tool results, narrowed
 * to the calls whose results the window keeps, to sit in front of the window;
 * null when the window opens on anything else or the owner is not in history.
 */
export function leadingToolOwner(
  messages: readonly ProviderMessage[],
  start: number
): ProviderMessage | null {
  const resultIds = new Set<string>();
  for (let i = start; messages[i]?.role === "tool"; i++) {
    const id = messages[i]!.tool_call_id;
    if (id) resultIds.add(id);
  }
  if (resultIds.size === 0) return null;
  let owner = start - 1;
  while (owner >= 0 && messages[owner]?.role === "tool") owner--;
  const assistant = messages[owner];
  if (assistant?.role !== "assistant" || !assistant.tool_calls?.length) return null;
  const toolCalls = assistant.tool_calls.filter((call) => resultIds.has(call.id));
  return toolCalls.length > 0 ? { ...assistant, tool_calls: toolCalls } : null;
}

/** `messages` from `start` on, led by the narrowed owner of any tool results it opens on. */
export function windowFrom(messages: readonly ProviderMessage[], start: number): ProviderMessage[] {
  const owner = leadingToolOwner(messages, start);
  return owner ? [owner, ...messages.slice(start)] : messages.slice(start);
}

/**
 * The active brief survives every context reducer (bridge compaction,
 * retention). Returns the index of the last user message when it lies before
 * `keepStart` — the reducer would summarize or drop the only user turn the
 * request still carries — else -1. A long tool loop keeps N semantic turns that
 * are all assistant messages, so a keep window alone loses the brief; callers
 * re-seat this message verbatim right after their summary block. Without it the
 * model works with no brief and strict OpenAI-compatible servers reject the
 * request ("messages must include a user message").
 */
export function findDroppedActiveBriefIndex(
  messages: readonly ProviderMessage[],
  keepStart: number
): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role !== "user") continue;
    return i < keepStart ? i : -1;
  }
  return -1;
}

/**
 * The bodies of still-active skills that a reducer cutting at `keepStart`
 * would drop with the load message: system messages to seat right behind its
 * summary block, like the active brief. A skill that is no longer active is
 * not carried.
 */
export function reseatDroppedSkillBodies(
  messages: readonly ProviderMessage[],
  keepStart: number,
  activeSkillIds: ReadonlySet<string> | undefined
): ProviderMessage[] {
  return droppedActiveSkillBodies(messages, keepStart, activeSkillIds).map((span) => ({
    role: "system",
    content: span.text
  }));
}

/** Aged tool results longer than this are stubbed; sized for the default window, see {@link largeResultCharLimit}. @provenance design */
const LARGE_RESULT_CHAR_LIMIT = 8000;
/** Detect an active write window from the history itself (no caller flag). */
export function isActiveWriteWindow(messages: ProviderMessage[]): boolean {
  let writes = 0;
  for (let i = Math.max(0, messages.length - 60); i < messages.length; i++) {
    const msg = messages[i]!;
    if (msg.role !== "assistant" || !msg.tool_calls) continue;
    for (const call of msg.tool_calls) {
      if (toolCallWritesFiles(call.function.name, call.function.arguments)) writes++;
      if (writes >= 5) return true;
    }
  }
  return false;
}

/**
 * Positions-Gate for retroactive history rewrites.
 *
 * Replacing earlier messages changes the request prefix at an earlier index
 * and forces llama.cpp / LM Studio to re-prefill more of the conversation.
 * As a pragmatic approximation, dedup/pruning replacements are allowed only
 * inside the last ~15% of messages.
 *
 * For small histories, the absolute rewrite cost is low and unit tests
 * expect deterministic transforms; therefore we disable the gate below a
 * minimum message count.
 * @provenance design
 */
const HISTORY_POSITION_GATE_MIN_MESSAGES = 50;
/** The tail of the history where rewrites stay allowed (the ~15% above). @provenance design */
const HISTORY_POSITION_GATE_TAIL_FRACTION = 0.15;

/**
 * The size above which an aged tool result is stubbed: scales with the live
 * prompt budget like every other model-facing size (`scaleToolBudget`), and is
 * {@link LARGE_RESULT_CHAR_LIMIT} at the default window or an unknown budget.
 */
export function largeResultCharLimit(contextBudgetTokens: number | undefined): number {
  // An explicit "unknown" stays the base limit instead of the ambient tool budget.
  return contextBudgetTokens === undefined
    ? LARGE_RESULT_CHAR_LIMIT
    : scaleToolBudget(LARGE_RESULT_CHAR_LIMIT, contextBudgetTokens);
}

function toolCallAssistantIndex(messages: ProviderMessage[]): Map<string, number> {
  const toolCallToAssistantIndex = new Map<string, number>();
  messages.forEach((msg, i) => {
    if (msg.role !== "assistant" || !msg.tool_calls) return;
    for (const tc of msg.tool_calls) toolCallToAssistantIndex.set(tc.id, i);
  });
  return toolCallToAssistantIndex;
}

/**
 * Compute the history-optimization transforms (doc-context aging, file-read
 * deduplication, large tool-result pruning) as an index → replacement-content
 * map, WITHOUT mutating the input. The caller applies the map to its render
 * copy. Keeping this pure lets the HistoryManager replay a checkpointed
 * replacement set across turns so old-message renders stay byte-stable
 * between optimization epochs (KV/prefix-cache friendliness).
 */
export function computeHistoryOptimizationReplacements(
  messages: ProviderMessage[],
  contextBudgetTokens?: number
): Map<number, string> {
  const replacements = new Map<number, string>();
  replaceAgedDocumentContext(messages, replacements);
  if (messages.length < 5) return replacements;

  const pass: AgingPass = {
    messages,
    semanticAges: computeSemanticAges(messages),
    replacements,
    activeWriteWindow: isActiveWriteWindow(messages),
    positionGateStartIdx:
      messages.length >= HISTORY_POSITION_GATE_MIN_MESSAGES
        ? Math.floor(messages.length * (1 - HISTORY_POSITION_GATE_TAIL_FRACTION))
        : 0
  };
  const toolCallToAssistantIndex = toolCallAssistantIndex(messages);
  const largeResultLimit = largeResultCharLimit(contextBudgetTokens);
  const fileReadMap = new Map<string, { index: number; hash: number }>(); // read identity -> latest read
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    if (msg.role === "tool" && msg.tool_call_id) {
      const assistantIdx = toolCallToAssistantIndex.get(msg.tool_call_id);
      const call =
        assistantIdx === undefined
          ? undefined
          : messages[assistantIdx]!.tool_calls?.find((tc) => tc.id === msg.tool_call_id);
      if (call?.function.name === "workspace_read" && !dedupeFileRead(pass, fileReadMap, call, i)) {
        continue;
      }
    }
    pruneLargeResult(pass, largeResultLimit, i);
  }
  return replacements;
}

/** Checkpointed replacement set — see {@link resolveOptimizationCheckpoint}. */
export interface HistoryOptimizationCheckpoint {
  structureVersion: number;
  turnCount: number;
  replacements: Map<number, string>;
  /**
   * History length already rendered into a provider request under this
   * `structureVersion`. New stubs may only target `idx >= servedPrefixLength`;
   * earlier indices stay byte-stable except for replacements already recorded.
   */
  servedPrefixLength: number;
}

/**
 * Merge a freshly computed replacement map into the checkpointed one without
 * ever un-pruning or rewriting the already-served prefix.
 *
 * Recomputing from scratch each epoch would drop mid-history file-read stubs
 * once the position gate activates (≥50 msgs), then restore full tool bodies at
 * those indices. Monotonic merge + served-prefix freeze make that class
 * impossible.
 */
export function mergeHistoryOptimizationReplacements(options: {
  previous: Map<number, string>;
  fresh: Map<number, string>;
  servedPrefixLength: number;
}): Map<number, string> {
  const merged = new Map(options.previous);
  for (const [idx, replacement] of options.fresh) {
    // Once stubbed, stay stubbed — restoring full content mid-prefix breaks LCP.
    if (merged.has(idx)) continue;
    // Never newly rewrite a message that was already in a served request view.
    if (idx < options.servedPrefixLength) continue;
    merged.set(idx, replacement);
  }
  return merged;
}

/**
 * Decide whether the aging/dedup replacement set may be recomputed, and apply
 * whichever set is current to `history` in place.
 *
 * KV / prefix-cache rules (extend the existing epoch plane — do not mint a twin):
 * 1. **Monotonic stubs** — a replacement index is never removed or overwritten.
 *    Recomputing from scratch would un-prune already-served tool bodies.
 * 2. **Served-prefix freeze** — new stubs only for indices that have not yet been
 *    rendered to the provider. Stubbing after first serve rewrites the cached
 *    prefix.
 * 3. **Recompute on growth** — when history grows, recompute so forward-dedup can
 *    stub a NEW duplicate on its first assemble (before the freeze watermark
 *    advances past it). Epoch alone is too late once the message was served full.
 * 4. **Epoch still advances `turnCount`** — large-result / doc aging for the
 *    still-unfrozen tail stays epoch-bounded; structureVersion resets clear the
 *    map after compaction/retention (indices are invalid).
 * 5. **The budget is an input, not state** — `contextBudgetTokens` sizes only
 *    the stubs computed now; a window that grows or shrinks between turns
 *    cannot rewrite a served index (rule 2) or restore a stubbed one (rule 1).
 */
export function resolveOptimizationCheckpoint(
  history: ProviderMessage[],
  current: HistoryOptimizationCheckpoint | null,
  structureVersion: number,
  epochTurns: number,
  contextBudgetTokens?: number
): HistoryOptimizationCheckpoint {
  const semanticTurnCount = history.filter(
    (m) => m.role === "user" || m.role === "assistant"
  ).length;
  const structureChanged = !current || current.structureVersion !== structureVersion;
  const epochElapsed =
    !!current && !structureChanged && semanticTurnCount - current.turnCount >= epochTurns;
  const historyGrew = !!current && !structureChanged && history.length > current.servedPrefixLength;

  let replacements: Map<number, string>;
  let turnCount: number;
  let servedPrefixLength: number;

  if (structureChanged) {
    // Compaction/retention rewrote indices — previous replacements are invalid.
    replacements = computeHistoryOptimizationReplacements(history, contextBudgetTokens);
    turnCount = semanticTurnCount;
    servedPrefixLength = 0;
  } else if (historyGrew || epochElapsed) {
    const fresh = computeHistoryOptimizationReplacements(history, contextBudgetTokens);
    replacements = mergeHistoryOptimizationReplacements({
      previous: current.replacements,
      fresh,
      servedPrefixLength: current.servedPrefixLength
    });
    turnCount = epochElapsed ? semanticTurnCount : current.turnCount;
    servedPrefixLength = current.servedPrefixLength;
  } else {
    replacements = current.replacements;
    turnCount = current.turnCount;
    servedPrefixLength = current.servedPrefixLength;
  }

  for (const [idx, replacement] of replacements) {
    const msg = history[idx];
    // Index guard: replacements only ever target messages that existed at the
    // checkpoint; popped trailing messages (dropLastAssistantTextTurn) can never
    // carry a replacement because they are too recent to age out.
    if (msg && typeof msg.content === "string") {
      msg.content = replacement;
    }
  }

  return {
    structureVersion,
    turnCount,
    replacements,
    // After this assemble the full history length has been (or will be) served.
    servedPrefixLength: Math.max(servedPrefixLength, history.length)
  };
}
