/**
 * Turn arbitration — one dominant model-facing control voice per turn.
 *
 * Two invariants make that structural instead of coincidental:
 *
 * 1. **One classifier, and it never sniffs prose.** A control's family is
 *    either declared by the emitter (`RunControlState.family`) or read from
 *    the `[MARKER]` prefix every harness control already carries. A substring
 *    scan over the rendered text would disagree with the declared family
 *    (`[RECOVERY MODE: verification_blocked]` contains the word "verification")
 *    and demote the done-gate recovery.
 *
 *    Count/byte pressure may drop optional notes. It may not drop attachment
 *    identity/evidence (`isMandatoryRunControl`) or the one dominant
 *    safety/recovery/verification command selected here.
 *
 * 2. **Arbitration runs at serve time over the whole set.** Pairwise set-time
 *    arbitration is order-dependent (a control registered while nothing else
 *    was active outlives a stronger recovery that arrives later) and
 *    destructive (superseded entries are deleted before the replacement's own
 *    drop decision). Serve-time arbitration is idempotent, order-independent,
 *    and cannot lose a control it did not replace.
 *
 * Set time keeps exactly one job: **repeat collapse**. Same family ⇒ the newest
 * statement replaces the older one, which auto-keyed emitters (`post-effect:N`
 * mints a fresh key every call) can never get from key equality alone.
 */

import type { RunControlEntry } from "./phases/types.js";
import type { RunSteeringState } from "./loop-turn/loop-turn-steering-state.js";
import { NOTICE_HEAD_TRAITS } from "../provenance/control-notice-heads.js";
import { isAttachmentContextBlock } from "./tail-volatility.js";

export type ControlSignalKind =
  | "safety_block"
  | "recovery"
  | "verification_follow_up"
  | "task_follow_up"
  | "optimization_nudge"
  | "informational_note";

export type ControlSignalPriority = 0 | 1 | 2 | 3 | 4 | 5;

export interface ControlSignal {
  kind: ControlSignalKind;
  priority: ControlSignalPriority;
  /** Repeat-collapse key — same family ⇒ newest replaces older at set time. */
  familyKey: string;
  /** Owns the turn: at most one dominant control is ever served. */
  dominant: boolean;
}

const PRIORITY_BY_KIND: Record<ControlSignalKind, ControlSignalPriority> = {
  safety_block: 5,
  recovery: 4,
  verification_follow_up: 3,
  task_follow_up: 2,
  optimization_nudge: 1,
  informational_note: 0
};

/** Kinds that command the model. Exactly one survives a turn. */
const DOMINANT_KINDS: ReadonlySet<ControlSignalKind> = new Set([
  "safety_block",
  "recovery",
  "verification_follow_up"
]);

/** Kinds that go quiet while the model is already making progress. */
const MOMENTUM_SUPPRESSED_KINDS: ReadonlySet<ControlSignalKind> = new Set([
  "optimization_nudge",
  "task_follow_up"
]);

/**
 * Marker → family for text controls that have not been migrated to a declared
 * `family` yet; read from the head registry (`control-notice-heads.ts`).
 * Unregistered markers fall back to `informational_note`: served as context,
 * never dominant, never suppressing anything. A new *reusable* control family
 * must declare `family` or register a `signal` trait there — see
 * `docs/Harness-Intentional-Exceptions.md`.
 */
export const MARKER_SIGNAL_KINDS: Readonly<Record<string, ControlSignalKind>> = Object.fromEntries(
  Object.entries(NOTICE_HEAD_TRAITS).flatMap(([head, traits]) =>
    traits.signal ? [[head, traits.signal] as const] : []
  )
);

// Opens uppercase, but the qualifier after `:` is snake_case
// (`[RECOVERY MODE: verification_blocked]`), so the tail must accept lowercase.
const MARKER_RE = /^\s*\[([A-Z][A-Za-z0-9 :/—–_→←-]{1,80})\]/;

/** Qualifier suffixes (`[AUTO VERIFY — 2]`) name one instance, not a family. */
function normalizeMarker(raw: string): string {
  return (raw.split(/\s[—–→]\s/)[0] ?? raw).trim();
}

/** The `[MARKER]` a harness control opens with, normalized to its family. */
function controlMarker(content: string): string | undefined {
  // Control-audience wrap puts `<system-reminder>` (and optional canary) first.
  const bare = content
    .replace(/^\s*<system-reminder>\s*/i, "")
    .replace(/^\s*<!--mokun-cx:[^>]+-->\s*/i, "");
  const raw = MARKER_RE.exec(bare)?.[1];
  return raw ? normalizeMarker(raw) : undefined;
}

function kindForMarker(marker: string | undefined): ControlSignalKind {
  if (!marker) return "informational_note";
  // Every `RecoveryModeState` renders as `[RECOVERY MODE: <kind>]`, including
  // `verification_blocked` — it is a recovery, not a verification follow-up.
  if (marker.startsWith("RECOVERY MODE:")) return "recovery";
  if (marker === "BLOCKED" || marker.startsWith("BLOCKED:")) return "safety_block";
  return MARKER_SIGNAL_KINDS[marker] ?? "informational_note";
}

/**
 * The single classifier. `family` (declared by structured emitters) wins;
 * otherwise the control's own marker decides.
 */
export function resolveControlSignal(options: {
  key: string;
  content: string;
  family?: ControlSignalKind | undefined;
}): ControlSignal {
  const marker = controlMarker(options.content);
  const kind = options.family ?? kindForMarker(marker);
  return {
    kind,
    priority: PRIORITY_BY_KIND[kind],
    // Unmarked prose has no family beyond its own key, so it cannot collapse —
    // identical text is still caught by the content dedup in `run-controls`.
    familyKey: `${kind}:${marker ?? options.key}`,
    dominant: DOMINANT_KINDS.has(kind)
  };
}

export type ControlMomentumState = {
  readonly steering: Pick<
    RunSteeringState,
    "recentProductiveTurnStreak" | "activeRecoveryProgress"
  >;
};

/**
 * Is the model already moving? One productive turn is not momentum — two in a
 * row is, and so is a recovery the model is visibly following. Shared with
 * `turn-efficiency-advisor` so "stay quiet" has one definition.
 */
export function hasControlMomentum(loopCtx: ControlMomentumState | undefined): boolean {
  if (!loopCtx) return false;
  return (
    loopCtx.steering.recentProductiveTurnStreak >= 2 || loopCtx.steering.activeRecoveryProgress > 0
  );
}

/**
 * The controls that speak this turn. Non-destructive by construction: a
 * suppressed entry stays in the map (and does not burn its TTL or one-shot),
 * so a control silenced by a stronger recovery still gets its turn afterwards.
 */
export function arbitrateControlSet(
  entries: ReadonlyArray<readonly [string, RunControlEntry]>,
  loopCtx?: ControlMomentumState
): Array<[string, RunControlEntry]> {
  const momentum = hasControlMomentum(loopCtx);

  // Highest priority wins; ties go to the most recent (map order is insertion
  // order, and re-setting a key refreshes it in place).
  let winner: { key: string; priority: ControlSignalPriority } | undefined;
  for (const [key, entry] of entries) {
    const signal = entry.signal;
    if (!signal?.dominant) continue;
    if (!winner || signal.priority >= winner.priority) {
      winner = { key, priority: signal.priority };
    }
  }

  const served: Array<[string, RunControlEntry]> = [];
  for (const [key, entry] of entries) {
    const signal = entry.signal;
    // Seeded submit context carries no signal and is never arbitrated away.
    if (!signal) {
      served.push([key, entry]);
      continue;
    }
    if (signal.dominant && winner && key !== winner.key) continue;
    if (
      winner &&
      key !== winner.key &&
      (signal.kind === "optimization_nudge" ||
        signal.kind === "verification_follow_up" ||
        signal.kind === "task_follow_up")
    ) {
      continue;
    }
    const rawContent = entry.message.content;
    const text = typeof rawContent === "string" ? rawContent : "";
    if (
      winner &&
      key !== winner.key &&
      signal.kind === "informational_note" &&
      !isAttachmentContextBlock(text, key)
    ) {
      continue;
    }
    if (momentum && MOMENTUM_SUPPRESSED_KINDS.has(signal.kind)) continue;
    served.push([key, entry]);
  }

  return served;
}
