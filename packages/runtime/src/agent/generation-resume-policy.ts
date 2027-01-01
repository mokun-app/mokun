import type { AgentState } from "../contracts/agent-state.js";
import type { ProviderFailureKind } from "../provider/provider-error-copy.js";
import { phrase, renderBasePhrase } from "../display-catalog/render-phrase.js";
import type { StatusProseKey } from "../display-catalog/status-prose-en.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import {
  looksLikeContentInspectionNotice,
  looksLikeContextOverflowNotice
} from "./turn/history/prompt-compaction-policy.js";

export interface GenerationResumePolicy {
  canResume: boolean;
  unavailableReason?: string;
  /** Display-catalog phrase behind `unavailableReason` (shown in each UI language). */
  unavailablePhrase?: DisplayPhrase;
}

/** A blocked verdict: its catalog phrase and the base text it renders. */
function blocked(key: StatusProseKey): GenerationResumePolicy {
  const unavailablePhrase = phrase(key);
  return {
    canResume: false,
    unavailableReason: renderBasePhrase(unavailablePhrase),
    unavailablePhrase
  };
}

function normalizedNotice(notice: string | undefined): string {
  return (notice ?? "").trim().toLowerCase();
}

/**
 * Continue verdict per structured failure kind — exhaustive, so a new kind
 * must decide here. A string blocks Continue (the same request against the
 * same pick cannot succeed); `null` allows it; `"notice"` defers to the notice
 * rules below because the kind alone is too coarse (a `provider_rejected` 400
 * can be an overflow that Continue shrinks away, or a schema error it cannot).
 */
const RESUME_VERDICT_BY_KIND: Record<ProviderFailureKind, StatusProseKey | null | "notice"> = {
  model_unloaded: "resume.load_model",
  // The user frees memory, connects the drive or changes the model's setup, and continues.
  local_model_failed: null,
  model_not_found: "resume.pick_model",
  provider_unselected: "resume.pick_provider",
  provider_not_set_up: "resume.pick_provider",
  deployment_not_found: "resume.fix_azure",
  invalid_layout: "resume.invalid_request",
  // Local and usually deterministic, but state the user can change (files, memory, disk) may
  // clear it; a heuristic verdict fails open, and Continue is always user-initiated.
  request_preparation: null,
  // Reloading the model with a larger context makes the same request fit; the next send re-reads the window.
  context_window_too_small: null,
  provider_rejected: "notice",
  unknown: "notice",
  provider_unreachable: null,
  stream_stalled: null,
  provider_crashed: null,
  malformed_sse: null,
  // The model's own output was refused; a fresh sample can succeed.
  model_output_rejected: null,
  client_cancelled: null,
  quota_exhausted: null,
  rate_limited: null,
  timeout: null,
  auth_missing: null,
  circuit_open: null
};

/**
 * Notice text classifier — the fallback for failures without a structured
 * kind (non-provider errors, states written before the kind existed).
 */
function nonResumableReason(notice: string): StatusProseKey | undefined {
  if (!notice) return undefined;
  if (notice.includes("model is unloaded") || notice.includes("model unloaded")) {
    return "resume.load_model";
  }
  // Payload-too-large / overflow / history-truncate / content-inspection: assemble
  // or the retry ladder commits shrink durably, so Continue retries from the
  // compacted window. Must run before the generic HTTP-400 block below.
  if (looksLikeContentInspectionNotice(notice) || looksLikeContextOverflowNotice(notice)) {
    return undefined;
  }
  if (
    notice.includes("payload") ||
    notice.includes("context window") ||
    notice.includes("empty body") ||
    notice.includes("too large") ||
    (/\btimed?\s*out\b|\btimeout\b/.test(notice) && !/not a timeout/.test(notice))
  ) {
    return undefined;
  }
  if (
    notice.includes("invalid") &&
    notice.includes("request") &&
    !notice.includes("inappropriate")
  ) {
    return "resume.invalid_request";
  }
  if (notice.includes("provider rejected") && notice.includes("http 400")) {
    // Remaining 400s (schema, unknown fields) stay blocked — not recoverable by Continue.
    return "resume.fix_request";
  }
  return undefined;
}

/**
 * A run that ended short without a failed/stopped phase leaves `idle`: a
 * harness stop (stored stop line carrying its `stopCode`), or a reopened chat whose last
 * run died with the process (`run_interrupted`) or was stopped by the user (`run_stopped`). Any as the newest
 * message is the structural evidence that a Continue has something to resume.
 */
function endedShortOfDone(messages: AgentState["messages"] | undefined): boolean {
  const newest = messages?.at(-1);
  if (!newest) return false;
  return newest.role === "assistant"
    ? newest.stopCode !== undefined
    : newest.role === "system" &&
        (newest.noticeKind === "run_interrupted" || newest.noticeKind === "run_stopped");
}

export function resolveGenerationResumePolicy(
  state: Pick<AgentState, "generating" | "generationPhase" | "generationNotice"> &
    Partial<Pick<AgentState, "generationFailureKind" | "messages">>
): GenerationResumePolicy {
  if (state.generating) return blocked("resume.already_running");

  const phase = state.generationPhase;
  if (phase !== "failed" && phase !== "stopped") {
    return phase === "idle" && endedShortOfDone(state.messages)
      ? { canResume: true }
      : blocked("resume.nothing_to_continue");
  }

  const kindVerdict =
    phase === "failed" && state.generationFailureKind
      ? RESUME_VERDICT_BY_KIND[state.generationFailureKind]
      : "notice";
  const reason =
    kindVerdict === "notice"
      ? nonResumableReason(normalizedNotice(state.generationNotice))
      : (kindVerdict ?? undefined);
  if (reason) return blocked(reason);

  return { canResume: true };
}
