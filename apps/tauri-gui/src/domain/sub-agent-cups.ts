/**
 * The desk pet's cups: one per running sub-agent, standing left of the pet. A
 * run this client saw running keeps its cup for a short while after it ends,
 * with a badge for how it ended, then the cup fades out. Runs that were
 * already finished when the transcript loaded never get a cup.
 * Rendering lives in `features/chat/SubAgentCups.tsx`.
 */

import type { SubAgentBlockStatus } from "./sub-agents.js";

/** Cups drawn at once; the rest count as `+N`. @provenance design */
export const SUB_AGENT_CUPS_VISIBLE = 3;
/** The outcome badge stays this long on a finished cup. @provenance design */
export const SUB_AGENT_CUP_BADGE_MS = 2_600;
/** Fade-out after the badge. @provenance design */
export const SUB_AGENT_CUP_FADE_MS = 600;

export type SubAgentCupOutcome = "completed" | "failed";

export interface SubAgentCupSource {
  agentId: string;
  name: string;
  icon: string | undefined;
  status: SubAgentBlockStatus;
  /** Live line while running. */
  activity: string | null;
  steps: number;
  startedAt: number;
}

interface TrackedCup {
  source: SubAgentCupSource;
  /** Set once the run ended: when, and how. */
  ended: { at: number; outcome: SubAgentCupOutcome } | null;
}

export interface SubAgentCupsState {
  cups: ReadonlyMap<string, TrackedCup>;
}

export const INITIAL_SUB_AGENT_CUPS: SubAgentCupsState = { cups: new Map() };

function outcomeOf(status: SubAgentBlockStatus): SubAgentCupOutcome {
  return status === "completed" ? "completed" : "failed";
}

/**
 * Fold the session's current runs into the tracked cups. A running run gets
 * (or keeps) a cup; a tracked cup whose run ended, or vanished from the list,
 * starts its badge now. Expired cups are dropped.
 */
export function observeSubAgentCups(
  state: SubAgentCupsState,
  runs: ReadonlyArray<SubAgentCupSource>,
  now: number
): SubAgentCupsState {
  const next = new Map<string, TrackedCup>();
  const seen = new Set<string>();
  for (const run of runs) {
    seen.add(run.agentId);
    const tracked = state.cups.get(run.agentId);
    if (run.status === "running") {
      next.set(run.agentId, { source: run, ended: null });
    } else if (tracked) {
      next.set(run.agentId, {
        source: tracked.source,
        ended: tracked.ended ?? { at: now, outcome: outcomeOf(run.status) }
      });
    }
  }
  for (const [id, tracked] of state.cups) {
    if (!seen.has(id)) {
      next.set(id, { ...tracked, ended: tracked.ended ?? { at: now, outcome: "completed" } });
    }
  }
  const lifetime = SUB_AGENT_CUP_BADGE_MS + SUB_AGENT_CUP_FADE_MS;
  for (const [id, tracked] of next) {
    if (tracked.ended && now - tracked.ended.at >= lifetime) next.delete(id);
  }
  const unchanged =
    next.size === state.cups.size &&
    [...next].every(([id, tracked]) => {
      const before = state.cups.get(id);
      return (
        before !== undefined &&
        before.ended === tracked.ended &&
        sameSource(before.source, tracked.source)
      );
    });
  return unchanged ? state : { cups: next };
}

function sameSource(a: SubAgentCupSource, b: SubAgentCupSource): boolean {
  return (
    a.agentId === b.agentId &&
    a.name === b.name &&
    a.icon === b.icon &&
    a.status === b.status &&
    a.activity === b.activity &&
    a.steps === b.steps &&
    a.startedAt === b.startedAt
  );
}

export interface SubAgentCupView {
  agentId: string;
  name: string;
  icon: string | undefined;
  activity: string | null;
  steps: number;
  phase: "running" | "badge" | "fading";
  outcome: SubAgentCupOutcome | null;
}

export interface SubAgentCupsView {
  /** Left to right: the newest cup is last, next to the pet. */
  visible: SubAgentCupView[];
  /** Cups that did not fit (`+N`). */
  overflow: number;
}

export function subAgentCupsView(state: SubAgentCupsState, now: number): SubAgentCupsView {
  const live: SubAgentCupView[] = [];
  const ordered = [...state.cups.values()].sort((a, b) => a.source.startedAt - b.source.startedAt);
  for (const { source, ended } of ordered) {
    if (ended && now - ended.at >= SUB_AGENT_CUP_BADGE_MS + SUB_AGENT_CUP_FADE_MS) continue;
    live.push({
      agentId: source.agentId,
      name: source.name,
      icon: source.icon,
      activity: ended ? null : source.activity,
      steps: source.steps,
      phase: !ended ? "running" : now - ended.at < SUB_AGENT_CUP_BADGE_MS ? "badge" : "fading",
      outcome: ended?.outcome ?? null
    });
  }
  const overflow = Math.max(0, live.length - SUB_AGENT_CUPS_VISIBLE);
  return { visible: live.slice(overflow), overflow };
}

/** When the view next changes without new data (a badge ends, a cup is gone); null when it never does. */
export function nextSubAgentCupChangeAt(state: SubAgentCupsState, now: number): number | null {
  let next: number | null = null;
  for (const { ended } of state.cups.values()) {
    if (!ended) continue;
    for (const at of [
      ended.at + SUB_AGENT_CUP_BADGE_MS,
      ended.at + SUB_AGENT_CUP_BADGE_MS + SUB_AGENT_CUP_FADE_MS
    ]) {
      if (at > now && (next === null || at < next)) next = at;
    }
  }
  return next;
}
