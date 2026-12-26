import { createHash } from "node:crypto";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { truncate } from "../../utils/text-utils.js";
import { stripIntentField } from "../../tools/intent-field.js";
import {
  type TurnCycleFingerprint,
  type TurnCycleInput,
  isSameTurnCycle,
  turnCycleFingerprint
} from "../turn/run/turn-cycle-fingerprint.js";

/** How many identical tool-call signatures in a row before warning the agent. */
const WARN_REPEATED_TOOL_SIGS = 2;
/** How many identical tool-call signatures in a row before aborting. @provenance cap */
const ABORT_REPEATED_TOOL_SIGS = 3;

/** How many repeated reasoning/tool cycles before warning the agent. */
const WARN_REPEATED_TURN_CYCLES = 2;
/** How many repeated reasoning/tool cycles before aborting. @provenance cap */
const ABORT_REPEATED_TURN_CYCLES = 3;
const MAX_RECENT_TURN_CYCLES = ABORT_REPEATED_TURN_CYCLES * 3; // @provenance derived
/** How many consecutive tool failures before aborting. @provenance cap */
export const ABORT_CONSECUTIVE_TOOL_FAILURES = 3;

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, canonicalize(nested)])
    );
  }

  return value;
}

function canonicalizeToolArguments(argumentsJson: string): unknown {
  try {
    const parsed: unknown = JSON.parse(argumentsJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      // The injected intent field is prose the model rewrites every turn. Left
      // in the signature it would make two byte-identical calls look different
      // and hide the loop this guard exists to catch.
      const { args } = stripIntentField(parsed as Record<string, unknown>);
      return canonicalize(args);
    }
    return canonicalize(parsed);
  } catch {
    return argumentsJson.trim();
  }
}

function digestSignature(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** Name plus a digest of the canonical arguments: what the loop guard counts as the same call. */
function callFingerprint(toolCall: ProviderToolCall): string {
  const signature = {
    name: toolCall.function.name,
    args: canonicalizeToolArguments(toolCall.function.arguments)
  };

  return `${toolCall.function.name}:${digestSignature(signature)}`;
}

const VOLATILE_DIGITS: readonly RegExp[] = [
  // ISO timestamps and clock times.
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g,
  /\b\d{1,2}:\d{2}(?::\d{2})?\b/g,
  // Numbers with a duration unit: 12.3s, 450ms, 2m, 1h.
  /\b\d+(?:\.\d+)?\s?(?:ms|s|sec|secs|m|min|h)\b/g,
  // Numeric values of timing fields: running_for_ms, elapsed, uptime, *_at, duration.
  /("?[\w.]*(?:_ms|_s|_at|elapsed|duration|uptime|age|timestamp)[\w.]*"?\s*[:=]\s*)-?\d+(?:\.\d+)?/gi
];

/** The result with its ticking counters and durations blanked, so only real change differs. */
function normalizeVolatileDigits(text: string): string {
  let out = text.replace(/\s+/g, " ").trim();
  for (const pattern of VOLATILE_DIGITS) {
    out = out.replace(pattern, (match, prefix: unknown) =>
      typeof prefix === "string" && match.startsWith(prefix) ? `${prefix}#` : "#"
    );
  }
  return out;
}

/**
 * Termination and repetition logic for the orchestrator loop.
 */
export class LoopGuard {
  private recentToolSigs: string[] = [];
  /**
   * Last result text per batch signature. Telling a looping model "you already
   * ran this, and here is what came back" ends the loop far more reliably than
   * telling it to stop — it usually repeats because it did not register the
   * answer, not because it wants to.
   */
  private lastResultBySig = new Map<string, string>();
  private static readonly RESULT_SUMMARY_LIMIT = 240; // @provenance cap
  /** The live-state observation in progress: same call, same normalized result, how many times in a row. */
  private observation: { sig: string; normalized: string; repeats: number } | null = null;
  private recentTurnCycles: TurnCycleFingerprint[] = [];
  private consecutiveToolFailures = 0;
  private programFailureBatches = 0;
  private consecutiveTextOnlyTurns = 0;
  /** Turns with no text, no reasoning, and no tool calls — abort threshold uses this. */
  private consecutiveTrulyEmptyTurns = 0;
  private warnedRepetition = false;
  private warnedTurnCycle = false;
  private previewedSigs = new Set<string>();

  /** `keepProgramRun`: a recovery clears the streak of calls that did not execute, not the run of failing programs (only a success ends that). */
  reset(options: { keepProgramRun?: true } = {}) {
    this.recentToolSigs = [];
    this.lastResultBySig.clear();
    this.observation = null;
    this.recentTurnCycles = [];
    this.consecutiveToolFailures = 0;
    if (!options.keepProgramRun) this.programFailureBatches = 0;
    this.consecutiveTextOnlyTurns = 0;
    this.consecutiveTrulyEmptyTurns = 0;
    this.warnedRepetition = false;
    this.warnedTurnCycle = false;
    this.previewedSigs.clear();
  }

  recordTurn(hasToolCalls: boolean) {
    if (hasToolCalls) {
      this.consecutiveTextOnlyTurns = 0;
      this.consecutiveTrulyEmptyTurns = 0;
    } else {
      this.consecutiveTextOnlyTurns++;
    }
  }

  recordTrulyEmptyTurn() {
    this.consecutiveTextOnlyTurns++;
    this.consecutiveTrulyEmptyTurns++;
  }

  clearTrulyEmptyStreak() {
    this.consecutiveTrulyEmptyTurns = 0;
  }

  getConsecutiveTrulyEmptyTurns() {
    return this.consecutiveTrulyEmptyTurns;
  }

  getConsecutiveTextOnlyTurns() {
    return this.consecutiveTextOnlyTurns;
  }

  recordToolFailure(allFailed: boolean): { shouldAbort: boolean } {
    this.consecutiveToolFailures = allFailed ? this.consecutiveToolFailures + 1 : 0;
    return { shouldAbort: this.consecutiveToolFailures >= ABORT_CONSECUTIVE_TOOL_FAILURES };
  }

  /**
   * The second failure streak, and why there are two: a call that did not
   * execute is evidence of a stuck model after two batches, while a program
   * that ran and reported failure is ordinary debugging and only counts as a
   * long unbroken run of batches in which no call succeeded (a red test run is
   * normally followed by a read or an edit that works). `succeeded` ends the
   * run; `unchanged` (a batch that mixed in calls that did not execute) is
   * judged by the other streak. A `grep` with no match counts like any other
   * non-zero exit: eight batches without a single success is not progress.
   * Returns the run length.
   */
  recordProgramFailureBatch(outcome: "failed" | "succeeded" | "unchanged"): number {
    if (outcome === "failed") this.programFailureBatches++;
    else if (outcome === "succeeded") this.programFailureBatches = 0;
    return this.programFailureBatches;
  }

  getConsecutiveFailures() {
    return this.consecutiveToolFailures;
  }

  /**
   * `observing`: every call of the batch observes live state, so the same
   * arguments are not the same question twice. Such a batch runs; it is judged
   * after the result (`recordObservation`) and only counts here once its
   * results have stalled.
   */
  checkRepetition(
    toolCalls: ProviderToolCall[],
    observing = false
  ): {
    shouldWarn: boolean;
    shouldAbort: boolean;
    count: number;
  } {
    if (toolCalls.length === 0) return { shouldWarn: false, shouldAbort: false, count: 0 };

    const sig = toolCalls.map((tc) => callFingerprint(tc)).join("|");
    if (observing && !this.observationExhausted(sig)) {
      return { shouldWarn: false, shouldAbort: false, count: 0 };
    }

    // Capture the previous sig BEFORE pushing so the comparison is meaningful.
    const prevSig =
      this.recentToolSigs.length > 0 ? this.recentToolSigs[this.recentToolSigs.length - 1] : null;

    this.recentToolSigs.push(sig);
    if (this.recentToolSigs.length > ABORT_REPEATED_TOOL_SIGS * 2) {
      this.recentToolSigs.shift();
    }

    // Count trailing identical signatures only. A windowed occurrence
    // count false-positive aborted healthy A↔B alternation (grep → edit → grep).
    let consecutive = 0;
    for (let i = this.recentToolSigs.length - 1; i >= 0; i--) {
      if (this.recentToolSigs[i] !== sig) break;
      consecutive += 1;
    }

    // Reset the warning flag only when the signature genuinely changes.
    // Comparing against prevSig (captured before push) avoids the off-by-one
    // where [length-1] and [length-2] are always the current and previous sigs
    // after the push, which caused the flag to reset on every alternation.
    if (prevSig !== null && prevSig !== sig) {
      this.warnedRepetition = false;
    }

    const shouldAbort = consecutive >= ABORT_REPEATED_TOOL_SIGS;
    const shouldWarn = !this.warnedRepetition && consecutive >= WARN_REPEATED_TOOL_SIGS;

    if (shouldWarn) this.warnedRepetition = true;

    return {
      shouldWarn,
      shouldAbort,
      count: consecutive
    };
  }

  private observationExhausted(sig: string): boolean {
    return this.observation?.sig === sig && this.observation.repeats >= ABORT_REPEATED_TOOL_SIGS;
  }

  /**
   * Judge a live-state observation by what it returned. A changed result is
   * progress and clears the ring; a wait that used its whole timeout cost real
   * time and is never a repeat; the same normalized result again is a stall —
   * `steer` on the warn count, and from the abort count every further repeat
   * feeds the signature ring, so the finite repetition budgets bound it.
   */
  recordObservation(
    toolCalls: ProviderToolCall[],
    resultText: string,
    waitedFullTimeout: boolean
  ): { steer: boolean; repeats: number } {
    if (toolCalls.length === 0) return { steer: false, repeats: 0 };
    const sig = toolCalls.map((tc) => callFingerprint(tc)).join("|");
    const normalized = normalizeVolatileDigits(resultText);
    const same = this.observation?.sig === sig && this.observation.normalized === normalized;
    if (waitedFullTimeout || !same) {
      this.recentToolSigs = [];
      this.warnedRepetition = false;
      this.observation = waitedFullTimeout ? null : { sig, normalized, repeats: 1 };
      return { steer: false, repeats: waitedFullTimeout ? 0 : 1 };
    }
    const observation = this.observation!;
    observation.repeats += 1;
    if (observation.repeats >= ABORT_REPEATED_TOOL_SIGS) this.recentToolSigs.push(sig);
    return {
      steer: observation.repeats === WARN_REPEATED_TOOL_SIGS,
      repeats: observation.repeats
    };
  }

  /**
   * The workspace changed — a call that repeats after this is not a repeat.
   *
   * The signature ring has no notion of time. `shell_exec npm test` before a fix
   * and after it is byte-identical but semantically opposite: the first is the
   * repetition this guard exists to stop, the second is the verification the
   * harness demands elsewhere ("run targeted verification tied to that edit").
   * Counting them together would punish the model for following an instruction.
   * The turn-cycle ring shares the same invariant.
   * Called from the write post-effects.
   */
  notchWorkspaceMutation(): void {
    this.recentToolSigs = [];
    this.warnedRepetition = false;
    this.observation = null;
    this.recentTurnCycles = [];
    this.warnedTurnCycle = false;
  }

  /**
   * The model previewed a write: it acted, so the turn cycle starts over. The
   * identical-call ring stays, and a preview already given starts nothing over,
   * as a rewrite of the same content changes nothing.
   */
  notchPreviewedWrite(toolCalls: ProviderToolCall[]): void {
    const fresh = toolCalls.map(callFingerprint).filter((sig) => !this.previewedSigs.has(sig));
    if (fresh.length === 0) return;
    for (const sig of fresh) this.previewedSigs.add(sig);
    this.recentTurnCycles = [];
    this.warnedTurnCycle = false;
  }

  /**
   * Remember what a batch returned, keyed by the same signature the repetition
   * check uses. Call after the results are known.
   */
  rememberToolResults(toolCalls: ProviderToolCall[], resultText: string): void {
    if (toolCalls.length === 0) return;
    const sig = toolCalls.map((tc) => callFingerprint(tc)).join("|");
    const summary = resultText.replace(/\s+/g, " ").trim();
    if (!summary) return;
    this.lastResultBySig.set(sig, truncate(summary, LoopGuard.RESULT_SUMMARY_LIMIT, "…"));
    // Bounded alongside the signature ring so a long session cannot grow it.
    if (this.lastResultBySig.size > ABORT_REPEATED_TOOL_SIGS * 4) {
      const oldest = this.lastResultBySig.keys().next();
      if (!oldest.done) this.lastResultBySig.delete(oldest.value);
    }
  }

  /**
   * The harness answered this batch by asking for it again (it ran the call
   * somewhere narrower first): that send is not a repeat of the next one.
   */
  forgetRepeat(toolCalls: ProviderToolCall[]): void {
    const sig = toolCalls.map((tc) => callFingerprint(tc)).join("|");
    if (this.recentToolSigs[this.recentToolSigs.length - 1] === sig) this.recentToolSigs.pop();
    this.warnedRepetition = false;
  }

  /** What this exact batch returned last time, if it has run before. */
  previousResultSummary(toolCalls: ProviderToolCall[]): string | undefined {
    if (toolCalls.length === 0) return undefined;
    return this.lastResultBySig.get(toolCalls.map((tc) => callFingerprint(tc)).join("|"));
  }

  checkTurnCycle(input: TurnCycleInput): {
    shouldWarn: boolean;
    shouldAbort: boolean;
    count: number;
  } {
    const fingerprint = turnCycleFingerprint(input);
    if (!fingerprint) return { shouldWarn: false, shouldAbort: false, count: 0 };

    const prevFingerprint =
      this.recentTurnCycles.length > 0
        ? this.recentTurnCycles[this.recentTurnCycles.length - 1]
        : null;

    this.recentTurnCycles.push(fingerprint);
    if (this.recentTurnCycles.length > MAX_RECENT_TURN_CYCLES) {
      this.recentTurnCycles.shift();
    }

    // Near-identical reasoning (not just byte-identical) with the same tool
    // pattern counts as the same cycle — that is how small models actually loop.
    const repeatCount = this.recentTurnCycles.filter((entry) =>
      isSameTurnCycle(entry, fingerprint)
    ).length;
    if (prevFingerprint && !isSameTurnCycle(prevFingerprint, fingerprint)) {
      this.warnedTurnCycle = false;
    }

    const shouldAbort = repeatCount >= ABORT_REPEATED_TURN_CYCLES;
    const shouldWarn = !this.warnedTurnCycle && repeatCount >= WARN_REPEATED_TURN_CYCLES;

    if (shouldWarn) this.warnedTurnCycle = true;

    return {
      shouldWarn,
      shouldAbort,
      count: repeatCount
    };
  }
}
