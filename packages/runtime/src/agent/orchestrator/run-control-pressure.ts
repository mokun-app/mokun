/** Count/byte pressure for the existing run-control plane. */

import { messageContentText } from "../../provider/openai-provider-types.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import type { RunControlEntry } from "./phases/types.js";
import { arbitrateControlSet } from "./control-arbitration.js";
import { compareTailVolatility, isAttachmentContextBlock } from "./tail-volatility.js";
import { prepareControlInjection } from "./control-injection.js";
import { renderProviderControlBlock } from "./history-message-sanitizer.js";
import { recordRunControlLifecycle } from "./run-control-lifecycle.js";
import type { RunControlHost } from "./run-controls.js";
import { runControlWriteBytes, type ControlDeliveryHost } from "./run-control-delivery.js";

type PressureHost = {
  activeRunControls: Map<string, RunControlEntry>;
  readonly run: { readonly activeLoopCtx?: LoopTurnContext | undefined };
};

const AUTO_KEYED_RUN_CONTROL_PREFIXES = [
  "post-effect:",
  "tool-guard:",
  "bootstrap:",
  "context:"
] as const;

export const MAX_AUTO_KEYED_RUN_CONTROLS = 16; // @provenance cap

/** Bytes of controls one turn may write (`run-control-delivery.ts`); large derived context belongs in history notices. */
export const EPHEMERAL_TAIL_BYTE_BUDGET = 2048;

/** Never-served optional controls may wait, but not forever. */
export const MAX_TURNS_ALIVE_UNSERVED = 6;

export function runControlBytes(entry: Pick<RunControlEntry, "message">): number {
  return Buffer.byteLength(messageContentText(entry.message.content), "utf8");
}

/** Attachment identity/evidence and the dominant command survive every clamp. */
export function isMandatoryRunControl(
  entry: Pick<RunControlEntry, "message" | "signal">,
  key: string
): boolean {
  if (entry.signal?.dominant === true) return true;
  return isAttachmentContextBlock(messageContentText(entry.message.content), key);
}

export function isAutoKeyedRunControl(key: string): boolean {
  return AUTO_KEYED_RUN_CONTROL_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function optionalDropRank(key: string, entry: Pick<RunControlEntry, "message" | "signal">): number {
  const kind = entry.signal?.kind;
  const auto = isAutoKeyedRunControl(key);
  if (kind === "informational_note") return auto ? 0 : 1;
  if (kind === "optimization_nudge" || kind === "task_follow_up") return auto ? 2 : 3;
  return auto ? 4 : 5;
}

function compareRunControlDropPriority(
  a: [string, Pick<RunControlEntry, "message" | "signal">],
  b: [string, Pick<RunControlEntry, "message" | "signal">]
): number {
  const byKind = optionalDropRank(a[0], a[1]) - optionalDropRank(b[0], b[1]);
  if (byKind !== 0) return byKind;
  const byVolatility = compareTailVolatility(
    { content: messageContentText(b[1].message.content), key: b[0] },
    { content: messageContentText(a[1].message.content), key: a[0] }
  );
  if (byVolatility !== 0) return byVolatility;
  return runControlBytes(b[1]) - runControlBytes(a[1]);
}

export interface RunControlByteClampResult {
  kept: Array<[string, RunControlEntry]>;
  droppedKeys: string[];
  mandatoryBytes: number;
  optionalBytesDropped: number;
  exceededSoftBudget: boolean;
  /** Optional control larger than the whole budget, admitted alone this turn. */
  oversizedKey?: string;
}

/** Bytes a selected control writes this turn; delivery skips content already in history. */
export type RunControlWriteBytes = (key: string, entry: RunControlEntry) => number;

/**
 * Clamp what this turn writes to `budget`. The budget charges write bytes only
 * (`writeBytes`; a control already written costs nothing when selected again).
 * Mandatory controls always stay. An optional control whose write alone
 * exceeds the whole budget can never fit by waiting, so deferring it would
 * starve it for the whole submit: the highest-priority such control is admitted
 * alone — every
 * other optional write waits one turn, when the oversized one costs nothing.
 */
export function clampRankedRunControlsToByteBudget(
  ranked: Array<[string, RunControlEntry]>,
  budget: number = EPHEMERAL_TAIL_BYTE_BUDGET,
  writeBytes: RunControlWriteBytes = (_key, entry) => runControlBytes(entry)
): RunControlByteClampResult {
  const limit = Math.max(0, Math.floor(budget));
  const cost = new Map(ranked.map(([key, entry]) => [key, writeBytes(key, entry)] as const));
  const costOf = (key: string): number => cost.get(key) ?? 0;
  let total = ranked.reduce((sum, [key]) => sum + costOf(key), 0);
  const mandatoryBytes = ranked.reduce(
    (sum, [key, entry]) => (isMandatoryRunControl(entry, key) ? sum + costOf(key) : sum),
    0
  );
  if (total <= limit) {
    return {
      kept: ranked,
      droppedKeys: [],
      mandatoryBytes,
      optionalBytesDropped: 0,
      exceededSoftBudget: false
    };
  }

  const dropOrder = ranked
    .filter(([key, entry]) => !isMandatoryRunControl(entry, key))
    .sort(compareRunControlDropPriority);
  const oversizedKey = dropOrder.findLast(([key]) => costOf(key) > limit)?.[0];
  const keep = new Set(ranked.map(([key]) => key));
  const droppedKeys: string[] = [];
  let optionalBytesDropped = 0;
  for (const [key] of dropOrder) {
    if (key === oversizedKey) continue;
    if (oversizedKey === undefined && total <= limit) break;
    const bytes = costOf(key);
    if (bytes === 0) continue; // writes nothing this turn — never competes
    keep.delete(key);
    droppedKeys.push(key);
    optionalBytesDropped += bytes;
    total -= bytes;
  }
  return {
    kept: ranked.filter(([key]) => keep.has(key)),
    droppedKeys,
    mandatoryBytes,
    optionalBytesDropped,
    exceededSoftBudget: total > limit,
    ...(oversizedKey !== undefined ? { oversizedKey } : {})
  };
}

/** Re-render mandatory recovery controls minimally before exceeding the tail budget. */
export function compactDominantRecoveryControls(
  host: RunControlHost,
  ranked: Array<[string, RunControlEntry]>,
  renderMinimal: (state: NonNullable<RunControlEntry["state"]>) => string
): Array<[string, RunControlEntry]> {
  return ranked.map(([key, entry]) => {
    if (entry.signal?.dominant !== true || entry.state?.kind !== "recovery-mode") {
      return [key, entry];
    }
    const control = {
      ...entry.control,
      content: prepareControlInjection(renderMinimal(entry.state), {
        canary: host.run.controlCanary
      })
    };
    const compacted: RunControlEntry = {
      ...entry,
      control,
      message: renderProviderControlBlock(control)
    };
    const beforeBytes = runControlBytes(entry);
    const afterBytes = runControlBytes(compacted);
    if (afterBytes >= beforeBytes) return [key, entry];
    host.activeRunControls.set(key, compacted);
    recordRunControlLifecycle(host, "compact_mandatory", key, entry.signal.kind, undefined, {
      bytes: afterBytes,
      delivered: false,
      reason: `mandatory_recovery_minimal;before=${beforeBytes}`
    });
    return [key, compacted];
  });
}

/** Bytes the controls this turn serves write into the prompt (already written ones are free). */
export function servedRunControlBytes(host: PressureHost & ControlDeliveryHost): number {
  const ranked = arbitrateControlSet(
    [...host.activeRunControls.entries()],
    host.run.activeLoopCtx
  ).sort((a, b) =>
    compareTailVolatility(
      { content: messageContentText(a[1].message.content), key: a[0] },
      { content: messageContentText(b[1].message.content), key: b[0] }
    )
  );
  const writeBytes = (key: string, entry: RunControlEntry): number =>
    runControlWriteBytes(host, key, entry);
  const { kept } = clampRankedRunControlsToByteBudget(
    ranked,
    EPHEMERAL_TAIL_BYTE_BUDGET,
    writeBytes
  );
  return kept.reduce((total, [key, entry]) => total + writeBytes(key, entry), 0);
}

function listAutoKeyedRunControlKeys(host: PressureHost): string[] {
  return [...host.activeRunControls.keys()].filter(isAutoKeyedRunControl);
}

export function enforceAutoKeyedRunControlCap(
  host: PressureHost,
  maxAutoKeyed: number = MAX_AUTO_KEYED_RUN_CONTROLS
): number {
  const autoKeys = listAutoKeyedRunControlKeys(host);
  const optionalAutoKeys = autoKeys.filter((key) => {
    const entry = host.activeRunControls.get(key);
    return !entry || !isMandatoryRunControl(entry, key);
  });
  const mandatoryAutoCount = autoKeys.length - optionalAutoKeys.length;
  const overflow = autoKeys.length - Math.max(mandatoryAutoCount, Math.floor(maxAutoKeyed));
  if (overflow <= 0) return 0;
  let dropped = 0;
  for (const key of optionalAutoKeys.slice(0, overflow)) {
    host.activeRunControls.delete(key);
    dropped++;
  }
  return dropped;
}
