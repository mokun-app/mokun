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
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { droppedActiveSkillBodies, skillBodiesIn } from "../../skills/skill-history.js";
import { scaleToolBudget } from "../../tools/tool-call-context.js";
import { readIdentity } from "../../tools/tool-effects-read-only.js";
import { parseToolArgumentsStrict } from "../../tools/tool-arg-normalize.js";
import {
  DOC_CONTEXT_SENTINEL,
  buildAgedDocumentContextStub
} from "../document-attachment-context.js";

/**
 * "User turns ago" for each message index — only USER messages advance age.
 *
 * The sibling `computeSemanticAges` counts assistant messages too, which is
 * right for tool-result pruning (each loop turn really does push results
 * further back). It is wrong for an attached document: a code-mode tool loop
 * produces an assistant message every turn, so a spec PDF aged out after six
 * LOOP turns of a task that typically needs thirty — effectively immediately.
 * A document belongs to the user's request, so its age is measured in user
 * requests.
 */
export function computeUserTurnAges(messages: ProviderMessage[]): number[] {
  const ages = new Array<number>(messages.length);
  let age = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    ages[i] = age;
    if (messages[i]!.role === "user") age++;
  }
  return ages;
}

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

/** Fast non-cryptographic hash — FNV-1a 32-bit, good enough for content-change detection. */
function simpleStringHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Keep an attached document available for this many USER turns.
 * Counted with `computeUserTurnAges`, not `computeSemanticAges`: the attachment
 * belongs to a request, and a request can take thirty assistant turns.
 */
const DOC_CONTEXT_AGE_LIMIT = 6;
/** Aged tool results longer than this are stubbed; sized for the default window, see {@link largeResultCharLimit}. @provenance design */
const LARGE_RESULT_CHAR_LIMIT = 8000;
const LARGE_RESULT_AGE_LIMIT = 24;
/**
 * Fresh-work floor for file-read aging: during an active
 * build the agent re-reads its own working files (`server.js` header read
 * four times, twice because the first read was already stubbed). Duplicate
 * reads younger than this stay full even when content is unchanged — the
 * token cost is far below the re-read + re-prefill churn of losing them
 * mid-build. `computeSemanticAges` counts assistant loop turns, so a floor of
 * 40 covers roughly the current user request.
 * @provenance design
 */
const READ_DEDUP_MIN_AGE = 40;
/**
 * Same floor for large-result pruning in an active write window: a
 * write-heavy submit is the one moment a big read is about to be edited
 * against, not archived trivia.
 * @provenance design
 */
const ACTIVE_WRITE_LARGE_RESULT_AGE_FLOOR = 40;
/** Detect an active write window from the history itself (no caller flag). */
export function isActiveWriteWindow(messages: ProviderMessage[]): boolean {
  let writes = 0;
  for (let i = Math.max(0, messages.length - 60); i < messages.length; i++) {
    const msg = messages[i]!;
    if (msg.role !== "assistant" || !msg.tool_calls) continue;
    for (const call of msg.tool_calls) {
      if (WRITE_TOOL_NAMES.has(call.function.name)) writes++;
      if (writes >= 5) return true;
    }
  }
  return false;
}

const WRITE_TOOL_NAMES = new Set([
  "workspace_create",
  "workspace_replace",
  "workspace_append",
  "workspace_edit_anchored",
  "workspace_write"
]);
/** Aged stubs must say they can be re-read — the wording is shared. */
export function agedReadStub(path: string): string {
  return `[${path} unchanged since an earlier read this session — content pruned to save context. workspace_read it again if you need the exact bytes.]`;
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

/**
 * Document context aging — stored as a hidden system message immediately
 * before the user message it belongs to. Keep it for that turn, then replace
 * the large extracted text with a tiny marker so future requests and session
 * reuse do not keep paying for the same PDF over and over.
 */
function replaceAgedDocumentContext(
  messages: ProviderMessage[],
  replacements: Map<number, string>
): void {
  const userTurnAges = computeUserTurnAges(messages);
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    const age = userTurnAges[i] ?? 0;
    if (
      age > DOC_CONTEXT_AGE_LIMIT &&
      typeof msg.content === "string" &&
      msg.content.includes(DOC_CONTEXT_SENTINEL)
    ) {
      if (msg.role === "system") {
        replacements.set(i, buildAgedDocumentContextStub(msg.content));
      } else if (msg.role === "user") {
        const sentinelIdx = msg.content.indexOf(DOC_CONTEXT_SENTINEL);
        const userText = msg.content.slice(0, sentinelIdx).trimEnd();
        const stub = buildAgedDocumentContextStub(msg.content.slice(sentinelIdx));
        replacements.set(i, userText.length > 0 ? `${userText}\n${stub}` : stub);
      }
    }
  }
}

interface AgingPass {
  messages: ProviderMessage[];
  semanticAges: number[];
  replacements: Map<number, string>;
  activeWriteWindow: boolean;
  /** Messages before this index are never stubbed (position gate). */
  positionGateStartIdx: number;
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
 * File read deduplication for the tool message at `i`. FORWARD dedup: when a
 * file is re-read and its content is UNCHANGED, the NEW read is stubbed — the
 * replacement is append-only, so the cached prefix up to the first read stays
 * byte-stable. When the content CHANGED the OLD read is stubbed (the latest
 * version is the one the model needs). Returns false when the call's arguments
 * do not parse, so the caller skips the rest of that message's aging.
 */
function dedupeFileRead(
  pass: AgingPass,
  fileReadMap: Map<string, { index: number; hash: number }>,
  call: { function: { name: string; arguments: string } },
  i: number
): boolean {
  const { messages, semanticAges, replacements, activeWriteWindow } = pass;
  const msg = messages[i]!;
  const age = semanticAges[i] ?? 0;
  const canReplaceAtIndex = (idx: number) => idx >= pass.positionGateStartIdx;
  const parsed = parseToolArgumentsStrict(call.function.arguments, {
    toolName: call.function.name
  });
  if (!parsed.ok) return false;
  const parsedArgs = parsed.args;
  const pathValue = parsedArgs.path;
  const path = typeof pathValue === "string" && pathValue.trim() ? pathValue.trim() : undefined;
  // Windows of one file are different reads — only the same window
  // is a duplicate or an older version.
  const readKey = readIdentity("workspace_read", parsedArgs);
  if (!path || !readKey || typeof msg.content !== "string" || msg.content.length <= 500) {
    return true;
  }
  const currentHash = simpleStringHash(msg.content);
  const prev = fileReadMap.get(readKey);
  if (!prev) {
    fileReadMap.set(readKey, { index: i, hash: currentHash });
  } else if (currentHash === prev.hash) {
    // Content unchanged — stub the NEW (later) read, keep the old one cached.
    // Fresh-work floor: in an active write window a young duplicate read
    // stays full — losing it mid-build forces immediate re-reads.
    // No message NUMBER: nothing is numbered in any rendering, so a pointer
    // would lead nowhere while the content is gone.
    if (canReplaceAtIndex(i) && (!activeWriteWindow || age > READ_DEDUP_MIN_AGE)) {
      replacements.set(i, agedReadStub(path));
    }
  } else {
    // Content changed — stub the OLD read, keep the fresh version.
    const prevMsg = messages[prev.index]!;
    if (
      (!activeWriteWindow || (semanticAges[prev.index] ?? 0) > READ_DEDUP_MIN_AGE) &&
      canReplaceAtIndex(prev.index) &&
      !replacements.has(prev.index) &&
      typeof prevMsg.content === "string"
    ) {
      replacements.set(
        prev.index,
        `[Older version of ${path} pruned — the file was modified; a newer read of it appears later in this conversation. workspace_read it again if you need the exact current bytes.]`
      );
    }
    fileReadMap.set(readKey, { index: i, hash: currentHash });
  }
  return true;
}

/**
 * Large result pruning (aging) for the message at `i`. Fresh-work floor: in an
 * active write window the age limit loosens — a big read younger than the
 * floor stays full because the build is about to edit against it.
 */
function pruneLargeResult(pass: AgingPass, largeResultLimit: number, i: number): void {
  const msg = pass.messages[i]!;
  const effectiveLargeResultAge = pass.activeWriteWindow
    ? ACTIVE_WRITE_LARGE_RESULT_AGE_FLOOR
    : LARGE_RESULT_AGE_LIMIT;
  if (
    (pass.semanticAges[i] ?? 0) > effectiveLargeResultAge &&
    msg.role === "tool" &&
    typeof msg.content === "string" &&
    msg.content.length > largeResultLimit &&
    skillBodiesIn(msg.content).length === 0 &&
    i >= pass.positionGateStartIdx &&
    !pass.replacements.has(i)
  ) {
    pass.replacements.set(
      i,
      `[Tool output (${msg.content.length} chars) pruned to save context. Use tool again if needed.]`
    );
  }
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
