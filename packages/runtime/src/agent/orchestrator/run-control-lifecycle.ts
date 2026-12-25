import { createHash } from "node:crypto";
import { truncate } from "../../utils/text-utils.js";
import type { RunControlHost } from "./run-controls.js";
import type { TailBlockClass } from "../../provider/tail-volatility.js";
import type { SubmitInputHost } from "./host-submit-input-state.js";

export type RunControlTraceAction =
  | "set"
  | "retire"
  | "expire_ttl"
  | "expire_oneshot"
  | "expire_unserved"
  | "prune_bytes"
  | "defer_bytes"
  | "defer_arbitration"
  | "render"
  | "write"
  | "compact_mandatory"
  | "supersede"
  | "dedupe"
  | "soft_budget_exceeded";

// @provenance cap
const MAX_TRACED_TEXT_CHARS = 4_000;

/** Last text hash traced per recorder and control key, so an unchanged body is written once. */
const tracedTextHash = new WeakMap<object, Map<string, string>>();

/**
 * The control body for a trace event: the hash always, the (capped) text only
 * when it differs from the last one traced for this key. The recorder redacts
 * the line, and nothing here reaches the wire.
 */
function tracedBody(recorder: object, controlKey: string, text: string) {
  const textHash = createHash("sha256").update(text).digest("hex").slice(0, 12);
  const seen = tracedTextHash.get(recorder) ?? new Map<string, string>();
  tracedTextHash.set(recorder, seen);
  if (seen.get(controlKey) === textHash) return { textHash };
  seen.set(controlKey, textHash);
  return { textHash, text: truncate(text, MAX_TRACED_TEXT_CHARS, "…") };
}

/** Persist lifecycle metadata; the body rides only on `set` and `write` (redacted by the recorder). */
export function recordRunControlLifecycle(
  host: Partial<Pick<RunControlHost, "traceRecorder">> & SubmitInputHost<"traceSubmitId">,
  action: RunControlTraceAction,
  controlKey: string,
  family?: string,
  via?: "registrar" | "predicate" | "history_duplicate",
  details?: {
    bytes?: number;
    tokens?: number;
    tailClass?: TailBlockClass;
    mandatoryBytesBeforeCompaction?: number;
    mandatoryBytesAfterCompaction?: number;
    delivered?: boolean;
    reason?: string;
    text?: string;
  }
): void {
  const recorder = host.traceRecorder;
  if (!recorder) return;
  recorder.record({
    type: "run_control",
    ...(host.submitInput.traceSubmitId ? { submitId: host.submitInput.traceSubmitId } : {}),
    action,
    controlKey,
    ...(family ? { family } : {}),
    ...(via ? { via } : {}),
    ...(details?.bytes !== undefined ? { bytes: details.bytes } : {}),
    ...(details?.tokens !== undefined ? { tokens: details.tokens } : {}),
    ...(details?.tailClass ? { tailClass: details.tailClass } : {}),
    ...(details?.mandatoryBytesBeforeCompaction !== undefined
      ? { mandatoryBytesBeforeCompaction: details.mandatoryBytesBeforeCompaction }
      : {}),
    ...(details?.mandatoryBytesAfterCompaction !== undefined
      ? { mandatoryBytesAfterCompaction: details.mandatoryBytesAfterCompaction }
      : {}),
    ...(details?.delivered !== undefined ? { delivered: details.delivered } : {}),
    ...(details?.reason ? { reason: details.reason } : {}),
    ...(details?.text ? tracedBody(recorder, controlKey, details.text) : {})
  });
}
