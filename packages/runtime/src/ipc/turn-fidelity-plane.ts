/**
 * Turn-Fidelity Plane — the single owner of "what the UI may see on open".
 *
 * Mokun's worst session-open failure mode is the *class*: the whole session
 * transcript (including heavy string bodies) is serialized into the WebSocket
 * `state` snapshot on every open/switch/broadcast.
 *
 * This plane owns the projection end-to-end:
 *  - `projectMessagesLight` — what Swift receives by default (light);
 *  - `findTurnInMessages` / `findTurnInSession` — heavy turn retrieval on demand
 *    (`fetchTurnDetails`), so a turn's full bodies are always one round-trip away;
 *  - `findMessageReasoningIn*` — heavy assistant reasoning (`fetchMessageDetails`)
 *    when `reasoningDeferred` is set on the light message;
 *  - the caps live here, centrally, so no caller invents its own rules.
 *
 * The store is intentionally untouched: it keeps full fidelity (model history,
 * permission flows, expand-anytime). Projection is a serialization-layer concern.
 *
 * Light keeps every rail scalar (title/icon/phase/stats/filesChanged/duration)
 * plus short previews. Heavy bodies (full thinking, huge tool args) are deferred
 * and marked with `bodiesDeferred` so clients fetch once on expand.
 *
 * The live rail uses the same projection. `completeThinking` keeps full episode
 * text on the store step (expand / the eventual message commit). A long tool
 * loop otherwise ships every episode in one `state` frame and the client
 * receive buffer drops the socket.
 */
import { splitDiffByFile, type FileDiff } from "../agent/presentation/file-changes.js";
import type { LiveTurnPresentation, TurnStepSnapshot } from "../contracts/presentation-types.js";
import type { StoreMessage } from "../agent/store/agent-store-types.js";
import type { SessionData } from "../agent/theme.js";
import { truncate, truncateUtf8Bytes } from "../utils/text-utils.js";

/** Per-turn-step args preview on the open payload. Full preview stays on the
 *  matching tool message's `presentation.argsPreview` (also capped below). */
export const MAX_STEP_ARGS_PREVIEW_CHARS = 600; // @provenance design
/**
 * Thinking preview on finished-turn steps for the open rail (collapsed row
 * shows ≤72 chars). Full reasoning lands via `fetchTurnDetails` on expand.
 * @provenance design
 */
export const MAX_STEP_REASONING_PREVIEW_CHARS = 240;
/**
 * Wire cap for assistant `message.reasoning` on the open payload. Thinking that
 * belongs on the rail lives in `turnPresentation.steps`; expand recovers full
 * bodies via `fetchTurnDetails` / `fetchMessageDetails`. One cap — no legacy
 * exception that reopens the hang class on intermediate assistant stubs.
 * @provenance design
 */
export const MAX_MESSAGE_REASONING_WIRE_CHARS = 600;
/** Presentation argsPreview on tool/assistant messages for the open payload. */
export const MAX_PRESENTATION_ARGS_PREVIEW_CHARS = 2_048; // @provenance design
/**
 * Tool / system message `text` on the open wire. Diff/read bodies hydrate via
 * `fetchMessageDetails` when `textDeferred` is set. Failure previews stay.
 * @provenance design
 */
export const MAX_TOOL_TEXT_WIRE_CHARS = 480;
/**
 * A tool step's whole failure text (`presentation.detail.failure`) on the open
 * wire. Past it the failure ships cut with `failureTruncated`; `fetchMessageDetails`
 * returns it whole. Sized for a long compiler or test report that stays
 * readable in one expanded row.
 * @provenance design
 */
export const MAX_STEP_FAILURE_WIRE_CHARS = 8_000;

/**
 * The receive cap the Mac and iOS clients set explicitly
 * (`URLSessionWebSocketTask.maximumMessageSize`; the browser client has none).
 * A frame over it fails their receive and drops the socket, so no frame may
 * exceed it. It is a transport contract, not a performance budget: open-payload
 * size is `WIRE_VIEWPORT_BYTE_BUDGET`.
 * @provenance contract
 */
export const IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET = 64 * 1_048_576;

/**
 * Target size of the message window on the open payload and on history pages:
 * first paint and page fetches stay quick however long the rows are. Count-capping
 * the viewport (`WIRE_MESSAGE_VIEWPORT`) does not bound a rail-heavy tail. The
 * newest row always ships, even when it alone is over.
 * @provenance design
 */
export const WIRE_VIEWPORT_BYTE_BUDGET = 640_000;

/**
 * User / assistant `text` on the wire, in UTF-8 bytes. A longer body ships as a
 * preview of this size with `textDeferred`; `fetchMessageDetails` returns the
 * rest. The limit is rendering, not transport: one row of this size stays far
 * below `IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET` even after JSON escaping (up to six
 * bytes per control character), but past it the client's markdown layout is
 * what suffers.
 * @provenance design
 */
export const MAX_CHAT_TEXT_WIRE_BYTES = 1_048_576;

export interface HeavyTurnDetails {
  turnId: string;
  assistantMessageId: string;
  /** Full, un-projected step timeline including command/diff/full reasoning. */
  turnPresentation: LiveTurnPresentation;
}

export interface HeavyMessageDetails {
  messageId: string;
  /** Full assistant reasoning when present. */
  reasoning?: string;
  /** Full message text (tool output / assistant body) when present. */
  text?: string;
  /**
   * UI-only unified diff from `presentation.diff` (write tools). Stripped on the
   * light open wire; expand recovers it here so Swift can paint Before/After.
   */
  diff?: string;
  /** `diff` taken apart per file when the call changed several; each file's own unified diff. */
  fileDiffs?: FileDiff[];
  /** A tool row's whole output (`presentation.detail.output` carries only a preview). */
  output?: string;
  /** A tool row's whole failure text, when the light wire cut it. */
  failure?: string;
}

/** The write diff of a message, and its per-file sections when the call changed several files. */
function setDiffDetails(details: HeavyMessageDetails, diff: unknown): void {
  if (typeof diff !== "string" || !diff) return;
  details.diff = diff;
  const files = splitDiffByFile(diff);
  if (files.length > 1) details.fileDiffs = files;
}

function projectStepLight(step: TurnStepSnapshot): { step: TurnStepSnapshot; deferred: boolean } {
  let deferred = false;
  let next: TurnStepSnapshot | null = null;

  if (step.diff !== undefined) {
    next = next ?? { ...step };
    delete next.diff;
    deferred = true;
  }
  if (step.argsPreview && step.argsPreview.length > MAX_STEP_ARGS_PREVIEW_CHARS) {
    next = next ?? { ...step };
    next.argsPreview = truncate(step.argsPreview, MAX_STEP_ARGS_PREVIEW_CHARS, "");
    deferred = true;
  }
  if (step.reasoning && step.reasoning.length > MAX_STEP_REASONING_PREVIEW_CHARS) {
    next = next ?? { ...step };
    next.reasoning = truncate(step.reasoning, MAX_STEP_REASONING_PREVIEW_CHARS, "");
    deferred = true;
  }
  return { step: next ?? step, deferred };
}

function projectStepCached(
  step: TurnStepSnapshot,
  cache?: WeakMap<TurnStepSnapshot, TurnStepSnapshot>
): { step: TurnStepSnapshot; deferred: boolean } {
  if (cache) {
    const hit = cache.get(step);
    if (hit) return { step: hit, deferred: hit !== step };
  }
  const projected = projectStepLight(step);
  cache?.set(step, projected.step);
  return projected;
}

function projectTurnLight(
  turn: LiveTurnPresentation,
  stepCache?: WeakMap<TurnStepSnapshot, TurnStepSnapshot>
): LiveTurnPresentation {
  let deferred = false;
  const steps = turn.steps.map((step) => {
    const projected = projectStepCached(step, stepCache);
    if (projected.deferred) deferred = true;
    return projected.step;
  });

  if (!deferred) {
    // Identity-stable when nothing was trimmed.
    const unchanged = steps.every((step, index) => step === turn.steps[index]);
    if (unchanged && !turn.bodiesDeferred) return turn;
  }

  return {
    ...turn,
    steps,
    ...(deferred ? { bodiesDeferred: true } : {})
  };
}

/**
 * A row as clients receive it: without `untrustedInput`, the outside content a
 * submit declared — the provenance ledger reads it, no client does. Every IPC
 * exit that returns stored messages goes through this (`ipc-message-exit.inventory.test.ts`).
 */
export function withoutUntrustedInput(message: StoreMessage): StoreMessage {
  if (message.untrustedInput === undefined) return message;
  const { untrustedInput: _declared, ...rest } = message;
  return rest;
}

function projectMessageLight(message: StoreMessage): StoreMessage {
  // Lazily allocate a copy only when something is actually trimmed — untouched
  // messages keep their object identity, so repeated projections stay cheap and
  // reference-based diffing (lightweightPatch) sees no phantom changes.
  let next: StoreMessage | null =
    message.untrustedInput === undefined ? null : withoutUntrustedInput(message);

  if (message.toolCalls && message.toolCalls.length > 0) {
    const anyArgs = message.toolCalls.some((call) => call.function.arguments);
    if (anyArgs) {
      next = next ?? { ...message };
      next.toolCalls = message.toolCalls.map((call) =>
        call.function.arguments ? { ...call, function: { ...call.function, arguments: "" } } : call
      );
    }
  }

  if (message.turnPresentation && message.turnPresentation.steps.length > 0) {
    const projectedTurn = projectTurnLight(message.turnPresentation);
    if (projectedTurn !== message.turnPresentation) {
      next = next ?? { ...message };
      next.turnPresentation = projectedTurn;
    }
  }

  const reasoningCap = MAX_MESSAGE_REASONING_WIRE_CHARS;
  if (message.reasoning && message.reasoning.length > reasoningCap) {
    next = next ?? { ...message };
    next.reasoning = truncate(message.reasoning, reasoningCap, "");
    next.reasoningDeferred = true;
  }

  // Tool (and bulky system) bodies — rail uses presentation scalars; expand
  // hydrates full text for diff/read previews.
  if (
    (message.role === "tool" || message.role === "system") &&
    message.text.length > MAX_TOOL_TEXT_WIRE_CHARS
  ) {
    next = next ?? { ...message };
    next.text = truncate(message.text, MAX_TOOL_TEXT_WIRE_CHARS, "");
    next.textDeferred = true;
  }

  if (message.role !== "tool" && message.role !== "system") {
    const preview = truncateUtf8Bytes(message.text, MAX_CHAT_TEXT_WIRE_BYTES);
    if (preview !== message.text) {
      next = next ?? { ...message };
      next.text = preview;
      next.textDeferred = true;
    }
  }

  // The model-facing tool body is history input (up to ~96 kB per row), not UI data.
  if (message.modelText !== undefined) {
    next = next ?? { ...message };
    delete next.modelText;
  }

  const presentation = message.presentation;
  if (presentation) {
    let nextPresentation: typeof presentation | null = null;
    const argsPreview = presentation.argsPreview;
    if (argsPreview && argsPreview.length > MAX_PRESENTATION_ARGS_PREVIEW_CHARS) {
      nextPresentation = nextPresentation ?? { ...presentation };
      nextPresentation.argsPreview = truncate(argsPreview, MAX_PRESENTATION_ARGS_PREVIEW_CHARS, "");
    }
    // Unified diffs are expand-only — same class as step.diff (open hang risk).
    if (presentation.diff !== undefined) {
      nextPresentation = nextPresentation ?? { ...presentation };
      delete nextPresentation.diff;
    }
    const failure = presentation.detail?.failure;
    if (presentation.detail && failure && failure.length > MAX_STEP_FAILURE_WIRE_CHARS) {
      nextPresentation = nextPresentation ?? { ...presentation };
      nextPresentation.detail = {
        ...presentation.detail,
        failure: truncate(failure, MAX_STEP_FAILURE_WIRE_CHARS, ""),
        failureTruncated: true
      };
    }
    // A cut body cannot be re-rendered in another language, so its phrase stays home.
    if (next?.textDeferred && presentation.phrases?.body !== undefined) {
      const { body: _body, ...stepPhrases } = presentation.phrases;
      nextPresentation = nextPresentation ?? { ...presentation };
      nextPresentation.phrases = stepPhrases;
    }
    // An MCP App's preserved result (≤ 1 MiB) is page input, not rail data:
    // `getMcpAppView` reads it from the store when the view mounts.
    if (presentation.mcpApp?.result !== undefined) {
      nextPresentation = nextPresentation ?? { ...presentation };
      const { result: _result, ...binding } = presentation.mcpApp;
      nextPresentation.mcpApp = binding;
    }
    if (nextPresentation) {
      next = next ?? { ...message };
      next.presentation = nextPresentation;
    }
  }

  return next ?? message;
}

/** Pure light projection (no caching). Use for one-shot payloads like peek. */
export function projectMessagesLightUncached(messages: StoreMessage[]): StoreMessage[] {
  return messages.map(projectMessageLight);
}

/** One-shot wire rows: light when the runtime has a fidelity plane, never with `untrustedInput`. */
export function projectMessagesForWire(messages: StoreMessage[], light: boolean): StoreMessage[] {
  return light ? projectMessagesLightUncached(messages) : messages.map(withoutUntrustedInput);
}

/**
 * Identity-stable light projection for the live state snapshot.
 *
 * `lightweightPatch` / `diffMessagesDelta` decide "unchanged" by **message object
 * identity**. Caching only on the source *array* reference is not enough: the
 * store replaces the array on every append while keeping prior row objects.
 * Remapping every row through `projectMessageLight` then allocates new light
 * copies for every tool/system body that needs trimming — so one append looks
 * like N upserts, trips `MAX_MESSAGE_DELTA_UPSERTS`, and forces full-state
 * storms (thousands of `messages_delta_unsafe` fallbacks under high churn).
 *
 * Mechanism: memoize projection per **source message object** (WeakMap).
 * Unchanged store rows reuse the same projected object across array versions;
 * replaced rows (new object, same id) project fresh. Array-level memo remains
 * for the no-mutation hot path (20 Hz streaming flushes with identical source).
 */
export class TurnFidelityPlane {
  private lastSource: StoreMessage[] | null = null;
  private lastProjected: StoreMessage[] | null = null;
  /** Source message object → last light projection of that exact object. */
  private readonly projectedBySource = new WeakMap<StoreMessage, StoreMessage>();
  /**
   * Live `getPresentation()` allocates a new wrapper every flush but reuses
   * unchanged step objects. Memoize per step so a trimmed episode stays one
   * projected object — otherwise every tick looks like N upserts.
   */
  private readonly projectedStepBySource = new WeakMap<TurnStepSnapshot, TurnStepSnapshot>();
  private readonly projectedTurnBySource = new WeakMap<
    LiveTurnPresentation,
    LiveTurnPresentation
  >();

  projectMessagesLight(messages: StoreMessage[]): StoreMessage[] {
    if (this.lastProjected && this.lastSource === messages) return this.lastProjected;
    const projected = messages.map((message) => {
      const cached = this.projectedBySource.get(message);
      if (cached) return cached;
      const light = projectMessageLight(message);
      this.projectedBySource.set(message, light);
      return light;
    });
    this.lastSource = messages;
    this.lastProjected = projected;
    return projected;
  }

  /**
   * Light live rail for the open snapshot. Store copy stays full so
   * `fetchTurnDetails` can hydrate expand. Same step caps as a committed turn.
   */
  projectLiveTurnLight(turn: LiveTurnPresentation | null | undefined): LiveTurnPresentation | null {
    if (!turn) return null;
    const cached = this.projectedTurnBySource.get(turn);
    if (cached) return cached;
    const light = projectTurnLight(turn, this.projectedStepBySource);
    this.projectedTurnBySource.set(turn, light);
    return light;
  }
}

/** Find the heavy turn detail in an in-memory message list (active session). */
export function findTurnInMessages(
  messages: StoreMessage[],
  turnId: string
): HeavyTurnDetails | null {
  if (!turnId) return null;
  for (const message of messages) {
    if (message.role !== "assistant" || !message.turnPresentation) continue;
    if (message.turnPresentation.turnId === turnId) {
      // Strip the wire-only flag — store copies must never advertise deferred.
      const { bodiesDeferred: _deferred, ...full } = message.turnPresentation;
      return {
        turnId,
        assistantMessageId: message.id,
        turnPresentation: full
      };
    }
  }
  return null;
}

/** Find the heavy turn detail directly in a persisted session record. */
export function findTurnInSession(session: SessionData, turnId: string): HeavyTurnDetails | null {
  if (!turnId) return null;
  for (const message of session.messages) {
    const raw = message as {
      role?: string;
      id?: unknown;
      turnPresentation?: LiveTurnPresentation;
    };
    if (raw.role !== "assistant" || !raw.turnPresentation) continue;
    if (raw.turnPresentation.turnId === turnId) {
      const { bodiesDeferred: _deferred, ...full } = raw.turnPresentation;
      return {
        turnId,
        assistantMessageId: typeof raw.id === "string" ? raw.id : "",
        turnPresentation: full
      };
    }
  }
  return null;
}

/** Find full assistant/tool bodies in an in-memory message list (active session). */
export function findMessageReasoningInMessages(
  messages: StoreMessage[],
  messageId: string
): HeavyMessageDetails | null {
  if (!messageId) return null;
  for (const message of messages) {
    if (message.id !== messageId) continue;
    const details: HeavyMessageDetails = { messageId };
    if (typeof message.reasoning === "string" && message.reasoning) {
      details.reasoning = message.reasoning;
    }
    if (typeof message.text === "string" && message.text) {
      const toolBody =
        message.role === "tool" && typeof message.modelText === "string" && message.modelText
          ? message.modelText
          : message.text;
      details.text = toolBody;
    }
    setDiffDetails(details, message.presentation?.diff);
    if (!details.reasoning && details.text === undefined && details.diff === undefined) {
      return null;
    }
    return details;
  }
  return null;
}

/** Find full assistant/tool bodies in a persisted session record. */
export function findMessageReasoningInSession(
  session: SessionData,
  messageId: string
): HeavyMessageDetails | null {
  if (!messageId) return null;
  for (const message of session.messages) {
    const raw = message as {
      id?: unknown;
      role?: unknown;
      reasoning?: unknown;
      text?: unknown;
      modelText?: unknown;
      presentation?: { diff?: unknown };
    };
    if (raw.id !== messageId) continue;
    const details: HeavyMessageDetails = { messageId };
    if (typeof raw.reasoning === "string" && raw.reasoning) {
      details.reasoning = raw.reasoning;
    }
    if (typeof raw.text === "string" && raw.text) {
      const toolBody =
        raw.role === "tool" && typeof raw.modelText === "string" && raw.modelText
          ? raw.modelText
          : raw.text;
      details.text = toolBody;
    }
    setDiffDetails(details, raw.presentation?.diff);
    if (!details.reasoning && details.text === undefined && details.diff === undefined) {
      return null;
    }
    return details;
  }
  return null;
}
