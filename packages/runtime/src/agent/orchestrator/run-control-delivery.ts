/**
 * Append-only delivery of tail controls (KV: resumable request ends).
 *
 * What the model was shown stays in history at the position it was served.
 * A control that only rode the end of one request sat behind the next
 * assistant turn one request later, so no request was ever a prefix of the
 * next. Hybrid-recurrent models (Qwen3.6, Gated DeltaNet) cannot cut a cached
 * sequence mid-way: Splash and the llama fork resume only at stored states
 * (the previous prompt end, the post-response warm state, fixed prefill
 * checkpoints). Every turn that rendered a control therefore fell back to the
 * last fixed checkpoint and re-prefilled the model's own previous output —
 * up to 80 % of all prefill tokens; turns without a rendered control reuse
 * ~100 % of the previous prompt.
 *
 * A control is committed once per content. Selection (arbitration, expiry,
 * byte budget) stays per turn in `run-controls.ts`; this module only decides
 * whether the selected text still has to be written. A commanding control
 * that stays active unchanged is written again after `CONTROL_REFRESH_TURNS`
 * turns, so it stays recent without being re-served on every request.
 */
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import type { ControlSignalKind } from "./control-arbitration.js";
import type { RunControlEntry } from "./phases/run-control-types.js";
import { renderDerivedContextNotices } from "../../provider/history-message-sanitizer.js";
import { countTokensMemo } from "../../utils/tokenizer.js";
import { recordRunControlLifecycle } from "./run-control-lifecycle.js";
import { classifyTailBlock, unwrapTailControlBody } from "../../provider/tail-volatility.js";
import type { RunControlHost } from "./run-controls.js";
import type { RunOutputState } from "./loop-turn/loop-turn-output-state.js";
import type { SubmitInputHost } from "./host-submit-input-state.js";

/** Turns after which an unchanged commanding control is written again. */
export const CONTROL_REFRESH_TURNS = 6;

export interface ServedControl {
  /** Stable identity across turns (run-control key or tail slot). */
  key: string;
  message: ProviderMessage;
  /** Tells the model what to do or which mode holds (refreshed while active) vs informational context. */
  commanding: boolean;
}

/** A control's last delivery: its content, the loop turn, and the bytes it wrote (0 when history already held it). */
export interface ControlDelivery {
  content: string;
  turn: number;
  bytes: number;
}

export interface ControlDeliveryHost
  extends Partial<Pick<RunControlHost, "traceRecorder">>, SubmitInputHost<"traceSubmitId"> {
  history: {
    getHistory(): ProviderMessage[];
    addMessage(message: ProviderMessage): void;
  };
  /** Last delivery per key; see `ControlDelivery`. */
  controlDeliveries: Map<string, ControlDelivery>;
  readonly run: {
    readonly activeLoopCtx?:
      { readonly output: Pick<RunOutputState, "turnCount"> } | null | undefined;
  };
}

function contentKey(message: ProviderMessage): string {
  const content = message.content;
  return typeof content === "string" ? content : JSON.stringify(content ?? "");
}

/**
 * `canonical`: compare the harness body without wrap and per-submit canary, so
 * an informational control that did not change is not written again on the
 * next submit (the canary alone differs between submits).
 */
function isInHistory(
  history: readonly ProviderMessage[],
  message: ProviderMessage,
  canonical = false
): boolean {
  const key = (m: ProviderMessage) =>
    canonical ? unwrapTailControlBody(contentKey(m)) : contentKey(m);
  const content = key(message);
  for (let i = history.length - 1; i >= 0; i--) {
    const candidate = history[i]!;
    if (candidate.role === message.role && key(candidate) === content) return true;
  }
  return false;
}

function isRefreshDue(host: ControlDeliveryHost, control: ServedControl, turn: number): boolean {
  const last = host.controlDeliveries.get(control.key);
  return (
    control.commanding &&
    last?.content === contentKey(control.message) &&
    turn - last.turn >= CONTROL_REFRESH_TURNS
  );
}

/**
 * Whether `control` has to be written now. `answered`: the model's own answer
 * is the newest history row (a gate kept it and sent the run back to work). A
 * request must not end on it, and a commanding control written before that
 * answer was already answered, so it follows the answer again.
 */
function mustWrite(
  host: ControlDeliveryHost,
  control: ServedControl,
  turn: number,
  history: readonly ProviderMessage[],
  answered: boolean
): boolean {
  return (
    isRefreshDue(host, control, turn) ||
    (answered && control.commanding) ||
    !isInHistory(history, control.message, !control.commanding)
  );
}

function endsOnAnswer(history: readonly ProviderMessage[]): boolean {
  return history.at(-1)?.role === "assistant";
}

/**
 * Whether serving `control` this turn writes it into history. The byte budget
 * in `run-controls.ts` charges only these: a control already written (and not
 * due for a refresh) costs the request nothing when it is selected again.
 */
export function controlNeedsWrite(host: ControlDeliveryHost, control: ServedControl): boolean {
  const turn = host.run.activeLoopCtx?.output.turnCount ?? 0;
  const history = host.history.getHistory();
  return mustWrite(host, control, turn, history, endsOnAnswer(history));
}

/** UTF-8 bytes `control` adds to the prompt this turn: its text when it has to be written, nothing when history holds it. */
export function controlWriteBytes(host: ControlDeliveryHost, control: ServedControl): number {
  return controlNeedsWrite(host, control)
    ? Buffer.byteLength(messageContentText(control.message.content), "utf8")
    : 0;
}

/** Families that tell the model what to do next — refreshed while they stay active. */
function isCommandingSignal(kind: ControlSignalKind | undefined): boolean {
  return (
    kind === "safety_block" ||
    kind === "recovery" ||
    kind === "verification_follow_up" ||
    kind === "task_follow_up"
  );
}

/** Whether delivery treats a control as commanding: by its family, or because it states a mode. */
export function isCommandingControl(
  entry: Pick<RunControlEntry, "signal" | "everyMessage">
): boolean {
  return entry.everyMessage === true || isCommandingSignal(entry.signal?.kind);
}

/** `controlWriteBytes` of a run-control entry, as the byte-budget clamp charges it. */
export function runControlWriteBytes(
  host: ControlDeliveryHost,
  key: string,
  entry: Pick<RunControlEntry, "message" | "signal" | "everyMessage">
): number {
  return controlWriteBytes(host, {
    key,
    message: entry.message,
    commanding: isCommandingControl(entry)
  });
}

/** Bytes the controls delivered so far wrote into the prompt this turn. */
export function controlBytesWrittenThisTurn(host: ControlDeliveryHost): number {
  const turn = host.run.activeLoopCtx?.output.turnCount ?? 0;
  let total = 0;
  for (const delivery of host.controlDeliveries.values()) {
    if (delivery.turn === turn) total += delivery.bytes;
  }
  return total;
}

/** The delivery owner's own record of what this turn's steering cost the prompt. */
function recordControlWrite(host: ControlDeliveryHost, control: ServedControl, content: string) {
  if (!host.traceRecorder) return;
  recordRunControlLifecycle(host, "write", control.key, undefined, undefined, {
    bytes: Buffer.byteLength(content, "utf8"),
    tokens: countTokensMemo(content),
    tailClass: classifyTailBlock(content, control.key),
    text: content
  });
}

/**
 * Write the controls selected this turn into history (once per content) and
 * return the request view with the newly written ones appended — the same
 * bytes the next request reads back from history.
 */
export function deliverControlsToHistory(
  host: ControlDeliveryHost,
  messages: ProviderMessage[],
  served: readonly ServedControl[]
): ProviderMessage[] {
  if (served.length === 0) return messages;
  const turn = host.run.activeLoopCtx?.output.turnCount ?? 0;
  const history = host.history.getHistory();
  // Only the first write follows the answer; after it the tail is a control.
  let answered = endsOnAnswer(history);
  const appended: ProviderMessage[] = [];
  for (const control of served) {
    const content = contentKey(control.message);
    const last = host.controlDeliveries.get(control.key);
    // Compaction or aging may have dropped an earlier write: write it again.
    if (!mustWrite(host, control, turn, history, answered)) {
      if (last?.content !== content) {
        host.controlDeliveries.set(control.key, { content, turn, bytes: 0 });
      }
      continue;
    }
    const message = { ...control.message };
    host.history.addMessage(message);
    host.controlDeliveries.set(control.key, {
      content,
      turn,
      bytes: Buffer.byteLength(content, "utf8")
    });
    recordControlWrite(host, control, content);
    appended.push(message);
    answered = false;
  }
  if (appended.length === 0) return messages;
  // Same rendering the next request applies to these messages from history.
  return renderDerivedContextNotices([...messages, ...appended]);
}
