/**
 * Per-turn selection of run controls: expiry, one dominant voice, KV
 * volatility order and the byte budget. Delivery into history is
 * `run-control-delivery.ts`.
 */

import { messageContentText } from "../../provider/openai-provider-types.js";
import type { ControlResolutionContext, RunControlEntry } from "./phases/types.js";
import {
  compareTailVolatility,
  classifyTailVolatility,
  isDerivedContextTailBlock,
  unwrapTailControlBody
} from "./tail-volatility.js";
import { recordRunControlLifecycle } from "./run-control-lifecycle.js";
import { arbitrateControlSet, type ControlSignalKind } from "./control-arbitration.js";
import { controlNeedsWrite, type ServedControl } from "./run-control-delivery.js";
import {
  clampRankedRunControlsToByteBudget,
  compactDominantRecoveryControls,
  EPHEMERAL_TAIL_BYTE_BUDGET,
  isMandatoryRunControl,
  runControlBytes,
  MAX_TURNS_ALIVE_UNSERVED
} from "./run-control-pressure.js";
import type { RecoveryModeState } from "./recovery-mode.js";
import { renderRunControlState } from "./run-controls-render.js";
import type { RunControlHost } from "./run-controls.js";

type RankedControls = Array<[string, RunControlEntry]>;

/** Submit-stable derived context belongs in history, not the re-served tail. */
function runControlAlreadyCommittedInHistory(
  host: RunControlHost,
  key: string,
  content: string
): boolean {
  const body = unwrapTailControlBody(content);
  if (classifyTailVolatility(body, key) > 0) return false;
  if (!isDerivedContextTailBlock(body, key)) return false;
  const history = host.history?.getHistory?.();
  if (!history) return false;
  return history.some(
    (message) =>
      message.role === "system" &&
      unwrapTailControlBody(messageContentText(message.content)) === body
  );
}

/** Compare the contract, not object identity, when retiring stale voices. */
function recoveryModeFingerprint(mode: RecoveryModeState): string {
  return JSON.stringify([
    mode.kind,
    mode.summary,
    mode.requiredNextAction,
    mode.exitCondition,
    mode.forbiddenPatterns ?? [],
    mode.allowedToolFamilies ?? [],
    mode.suggestedTools ?? [],
    mode.subjectPaths ?? [],
    mode.evidenceScope ?? ""
  ]);
}

export function retireStaleRecoveryControls(
  host: RunControlHost,
  activeMode: RecoveryModeState | null | undefined
): void {
  const activeFingerprint = activeMode ? recoveryModeFingerprint(activeMode) : undefined;
  for (const [key, entry] of [...host.activeRunControls.entries()]) {
    const state = entry.state;
    if (state?.kind !== "recovery-mode") continue;
    if (activeFingerprint && recoveryModeFingerprint(state.mode) === activeFingerprint) continue;
    host.activeRunControls.delete(key);
    recordRunControlLifecycle(host, "retire", key, entry.signal?.kind, undefined, {
      reason: "recovery_superseded"
    });
  }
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

function resolveControlContext(host: RunControlHost): ControlResolutionContext | undefined {
  const loopCtx = host.run.activeLoopCtx;
  return loopCtx
    ? {
        anchorRecoveryRequired: loopCtx.qaGateState.anchorRecoveryRequired === true,
        filesModifiedCount: loopCtx.filesModifiedThisSession.size,
        activeRecoveryKind: loopCtx.activeRecoveryMode?.kind ?? null,
        runGoal: loopCtx.runGoal,
        exploreOnlyTurns: loopCtx.explore.turns
      }
    : undefined;
}

/** Single expiry pass — runs on every turn including text-only. */
function expireRunControls(
  host: RunControlHost,
  resolutionCtx: ControlResolutionContext | undefined
): void {
  for (const [key, entry] of host.activeRunControls) {
    if (resolutionCtx && entry.isResolved?.(resolutionCtx)) {
      host.activeRunControls.delete(key);
      recordRunControlLifecycle(host, "retire", key, entry.signal?.kind, "predicate");
      continue;
    }
    if (entry.resolved) {
      host.activeRunControls.delete(key);
      recordRunControlLifecycle(host, "retire", key, entry.signal?.kind, "registrar");
      continue;
    }
    if (entry.ttlTurns !== undefined && entry.timesServed >= entry.ttlTurns) {
      host.activeRunControls.delete(key);
      recordRunControlLifecycle(host, "expire_ttl", key, entry.signal?.kind);
      continue;
    }
    // oneShot already served on a prior turn (including text-only turns, which
    // the tool-path-only expireServedOneShotRunControls does not reach).
    if (entry.oneShot === true && entry.timesServed > 0) {
      host.activeRunControls.delete(key);
      recordRunControlLifecycle(host, "expire_oneshot", key, entry.signal?.kind);
    }
  }
}

function recordArbitrationDeferrals(host: RunControlHost, survivorKeys: ReadonlySet<string>): void {
  for (const [key, entry] of host.activeRunControls) {
    if (survivorKeys.has(key)) continue;
    recordRunControlLifecycle(host, "defer_arbitration", key, entry.signal?.kind, undefined, {
      bytes: runControlBytes(entry),
      delivered: false,
      reason: "lower_priority_than_dominant_control"
    });
  }
}

function retireHistoryDuplicates(host: RunControlHost, survivorKeys: Set<string>): void {
  for (const [key, entry] of [...host.activeRunControls.entries()]) {
    if (runControlAlreadyCommittedInHistory(host, key, messageContentText(entry.message.content))) {
      host.activeRunControls.delete(key);
      survivorKeys.delete(key);
      recordRunControlLifecycle(host, "retire", key, entry.signal?.kind, "history_duplicate");
    }
  }
}

function expireUnservedRunControls(host: RunControlHost, survivorKeys: Set<string>): void {
  for (const [key, entry] of host.activeRunControls) {
    entry.turnsAlive = (entry.turnsAlive ?? 0) + 1;
    // A verification_follow_up silenced by a dominant recovery must not be
    // deleted as "stale" — it is waiting for its turn, not abandoned advice.
    // Other oneShot/ttl entries (optimization nudges) still expire so the tail
    // cannot grow unbounded under a long-lived dominant.
    const preserveWhileSuppressed =
      !survivorKeys.has(key) && entry.signal?.kind === "verification_follow_up";
    if (
      !preserveWhileSuppressed &&
      entry.timesServed === 0 &&
      (entry.oneShot === true || entry.ttlTurns !== undefined) &&
      entry.turnsAlive > MAX_TURNS_ALIVE_UNSERVED
    ) {
      host.activeRunControls.delete(key);
      survivorKeys.delete(key);
      recordRunControlLifecycle(host, "expire_unserved", key, entry.signal?.kind);
    }
  }
}

function rankSurvivors(
  host: RunControlHost,
  surviving: RankedControls,
  survivorKeys: ReadonlySet<string>
): RankedControls {
  return surviving
    .filter(([key]) => survivorKeys.has(key) && host.activeRunControls.has(key))
    .sort((a, b) =>
      compareTailVolatility(
        { content: messageContentText(a[1].message.content), key: a[0] },
        { content: messageContentText(b[1].message.content), key: b[0] }
      )
    );
}

/** Clamp what this turn writes to the tail budget, compacting dominant recoveries first. */
function applyTailByteBudget(host: RunControlHost, ranked: RankedControls): RankedControls {
  // The budget charges what this turn writes; delivery skips content already in history.
  const writeBytes = (key: string, entry: RunControlEntry): number =>
    controlNeedsWrite(host, {
      key,
      message: entry.message,
      commanding: isCommandingSignal(entry.signal?.kind)
    })
      ? runControlBytes(entry)
      : 0;
  let {
    kept: withinBudget,
    droppedKeys: overBudgetKeys,
    mandatoryBytes,
    optionalBytesDropped,
    exceededSoftBudget,
    oversizedKey
  } = clampRankedRunControlsToByteBudget(ranked, EPHEMERAL_TAIL_BYTE_BUDGET, writeBytes);
  const mandatoryBytesBeforeCompaction = mandatoryBytes;
  const exceededSoftBudgetBeforeCompaction = exceededSoftBudget;
  if (exceededSoftBudget && mandatoryBytes > EPHEMERAL_TAIL_BYTE_BUDGET) {
    const compacted = compactDominantRecoveryControls(host, ranked, (state) =>
      renderRunControlState(state, "minimal")
    );
    ({
      kept: withinBudget,
      droppedKeys: overBudgetKeys,
      mandatoryBytes,
      optionalBytesDropped,
      exceededSoftBudget,
      oversizedKey
    } = clampRankedRunControlsToByteBudget(compacted, EPHEMERAL_TAIL_BYTE_BUDGET, writeBytes));
  }
  for (const key of overBudgetKeys) {
    const entry = host.activeRunControls.get(key);
    // Byte pressure means "not delivered this turn", not "no longer needed".
    // Keep the control pending so a stronger recovery cannot erase a one-shot
    // before the model has ever received it.
    recordRunControlLifecycle(host, "defer_bytes", key, entry?.signal?.kind, undefined, {
      ...(entry ? { bytes: runControlBytes(entry) } : {}),
      delivered: false,
      reason: "ephemeral_tail_byte_budget"
    });
  }
  if (exceededSoftBudgetBeforeCompaction || exceededSoftBudget) {
    recordRunControlLifecycle(host, "soft_budget_exceeded", "tail", undefined, undefined, {
      bytes: mandatoryBytes,
      mandatoryBytesBeforeCompaction,
      mandatoryBytesAfterCompaction: mandatoryBytes,
      delivered: true,
      reason: `mandatory_bytes_before_compaction=${mandatoryBytesBeforeCompaction};mandatory_bytes_after_compaction=${mandatoryBytes};compaction_resolved=${!exceededSoftBudget};optional_dropped=${optionalBytesDropped};oversized=${oversizedKey ?? ""};keys=${withinBudget
        .filter(([key, entry]) => isMandatoryRunControl(entry, key))
        .map(([key]) => key)
        .join(",")}`
    });
  }
  return withinBudget;
}

function serveSelectedControls(host: RunControlHost, selected: RankedControls): ServedControl[] {
  const served: ServedControl[] = [];
  const servedKeys: string[] = [];
  for (const [key, entry] of selected) {
    // Suppressed entries keep timesServed at 0 on purpose: a control silenced
    // by a stronger recovery must not burn its TTL or one-shot unheard.
    entry.timesServed += 1;
    served.push({
      key,
      message: entry.message,
      commanding: isCommandingSignal(entry.signal?.kind)
    });
    servedKeys.push(key);
    recordRunControlLifecycle(host, "render", key, entry.signal?.kind, undefined, {
      bytes: runControlBytes(entry),
      delivered: true
    });
  }
  // oneShot means "served once, then removed" — enforce here so text-only
  // turns honour it without waiting for the tool-path expire helper.
  for (const key of servedKeys) {
    const entry = host.activeRunControls.get(key);
    if (entry?.oneShot) {
      host.activeRunControls.delete(key);
      recordRunControlLifecycle(host, "expire_oneshot", key, entry.signal?.kind);
    }
  }
  return served;
}

/**
 * This turn's speaking controls. Counts the turn for TTL / one-shot
 * lifecycles.
 */
export function selectRunControls(host: RunControlHost): ServedControl[] {
  const loopCtx = host.run.activeLoopCtx;
  // Some guard paths arm the context before publishing their structured
  // control. Reconcile here as the final boundary so a cleared or superseded
  // active mode cannot leave an older recovery voice served on a later turn.
  if (loopCtx) {
    retireStaleRecoveryControls(host, loopCtx.activeRecoveryMode);
  }
  expireRunControls(host, resolveControlContext(host));

  // One dominant voice per turn. Runs on map (= insertion) order so ties go to
  // the most recent control, and before the volatility sort so KV ordering
  // cannot change who wins.
  const surviving = arbitrateControlSet(
    [...host.activeRunControls.entries()],
    host.run.activeLoopCtx
  );
  const survivorKeys = new Set(surviving.map(([key]) => key));
  recordArbitrationDeferrals(host, survivorKeys);
  retireHistoryDuplicates(host, survivorKeys);
  expireUnservedRunControls(host, survivorKeys);

  const ranked = rankSurvivors(host, surviving, survivorKeys);
  return serveSelectedControls(host, applyTailByteBudget(host, ranked));
}
