/**
 * High-rung auto-locate — drive, not only brake.
 *
 * When RecoveryMode requires `use_high_rung_discovery`, blocking browse alone
 * burns fail rounds until the model guesses Knowledge/Structural/Graph. This
 * plane runs `search_project_knowledge` on the harness side once per episode,
 * injects a compact candidate list, and (on hits) clears the locate gate so
 * the model can `workspace_read` those paths. It never forces `tool_choice`: a
 * forced call forbids the answer too.
 *
 * Compact by design: full symbol bodies belong in submit-time code localization
 * (project layer). Mid-loop only paths fit the ephemeral-tail budget.
 */

import { toWorkspaceRelative } from "../code-localization.js";
import {
  formatHighRungExitCondition,
  requiresHighRungDiscovery,
  resolveHighRungExitTools
} from "./discovery-craft-policy.js";
import type { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import { isSourceCodePath } from "../../project-knowledge/project-knowledge-helpers.js";
import { PROJECT_SEARCH_DEADLINE_MS } from "../../project-knowledge/project-knowledge-types.js";
import { failOpenBounds, withLearnedDeadline } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { RunControlKey } from "./run-control-keys.js";

export const HIGH_RUNG_AUTO_LOCATE_CONTROL_KEY = "high-rung-auto-locate";

const MIN_QUERY_CHARS = 12;
const DEFAULT_MAX_HITS = 6; // @provenance cap

export interface HighRungAutoLocateResult {
  /** True when this call attempted a search (or skipped for missing host). */
  attempted: boolean;
  /** True when hits were injected and high-rung recovery was cleared. */
  cleared: boolean;
  hitCount: number;
}

function formatCompactAutoLocateBlock(
  paths: readonly string[],
  exitTools: readonly string[]
): string {
  const header = [
    "## HIGH-RUNG AUTO-LOCATE (harness)",
    "Browse/locate stalled — the harness already ran project-knowledge search for this request.",
    "Treat these as CANDIDATES: `workspace_read` these paths next (not `workspace_ls` / shell `cat`), then act."
  ];
  // Registry-derived: never name a tool that is not on the wire.
  if (exitTools.length > 0) {
    header.push(`If none fit: ${formatHighRungExitCondition(exitTools)}.`);
  }
  return [...header, "", ...paths.map((path) => `- \`${path}\``)].join("\n");
}

/**
 * Mark a freshly armed high-rung recovery episode: allow one auto-locate attempt.
 * The steer never forces `tool_choice` — a forced call forbids the answer too.
 */
export function markHighRungRecoveryArmed(loopCtx: Pick<LoopTurnContext, "explore">): void {
  loopCtx.explore.rearmHighRungAutoLocate();
}

/** Clear the active high-rung recovery. */
export function clearHighRungRecoveryEpisode(
  loopCtx: Pick<LoopTurnContext, "clearRecoveryMode">
): void {
  loopCtx.clearRecoveryMode();
}

/** A search without candidates: end the episode when no exit is reachable, else name the exits. */
function settleEmptyAutoLocate(
  loopCtx: Pick<LoopTurnContext, "clearRecoveryMode">,
  exitTools: readonly string[],
  sink: { inject: (key: RunControlKey, text: string) => void }
): HighRungAutoLocateResult {
  // No candidates AND no reachable exit means the episode has nothing left to
  // demand — keeping it armed would block every read.
  if (exitTools.length === 0) {
    clearHighRungRecoveryEpisode(loopCtx);
    return { attempted: true, cleared: true, hitCount: 0 };
  }
  sink.inject(
    HIGH_RUNG_AUTO_LOCATE_CONTROL_KEY,
    [
      "## HIGH-RUNG AUTO-LOCATE (harness)",
      "Browse/locate stalled — harness project-knowledge search returned no candidates.",
      `Next: ${formatHighRungExitCondition(exitTools)} — not more \`workspace_ls\` / blind reads / shell dumps.`
    ].join("\n")
  );
  return { attempted: true, cleared: false, hitCount: 0 };
}

/**
 * Once per high-rung episode: search project knowledge and inject candidates.
 * Call from assemble (async) — not from sync pre-guards.
 */
export async function maybeApplyHighRungAutoLocate(input: {
  loopCtx: LoopTurnContext;
  search?: (
    query: string,
    maxResults: number
  ) => Promise<Array<{ path: string; title?: string; text: string }>>;
  workspaceRoot: string;
  /** Surface tools, so injected guidance names only reachable exits. */
  registryToolNames?: readonly string[];
  inject: (key: RunControlKey, text: string) => void;
}): Promise<HighRungAutoLocateResult> {
  const { loopCtx } = input;
  const exitTools = resolveHighRungExitTools(input.registryToolNames);
  const noop: HighRungAutoLocateResult = {
    attempted: false,
    cleared: false,
    hitCount: 0
  };

  if (!requiresHighRungDiscovery(loopCtx.activeRecoveryMode)) return noop;
  if (loopCtx.explore.highRungAutoLocateDone) return noop;

  const query = loopCtx.userMessage.trim();
  if (!input.search || latinEquivalentLength(query) < MIN_QUERY_CHARS) {
    // No search host, or nothing to search for: the rescue line never ran, so it
    // must not be marked as spent — and, more importantly, the episode it was
    // supposed to rescue must not stay armed with no way out. Marking the flag
    // before this check would consume the one attempt without a single search
    // and leave the block guarding forever.
    clearHighRungRecoveryEpisode(loopCtx);
    loopCtx.explore.rearmHighRungAutoLocate();
    return { attempted: false, cleared: true, hitCount: 0 };
  }

  // A real attempt starts here — from now on this episode has had its shot.
  loopCtx.explore.markHighRungAutoLocateDone();

  const { search } = input;
  const hits = await withLearnedDeadline(
    opClass("search", "project-knowledge"),
    failOpenBounds(PROJECT_SEARCH_DEADLINE_MS),
    () => search(query, DEFAULT_MAX_HITS),
    null
  ).catch((error: unknown) => {
    noteSuppressedError("discovery-auto-locate.maybeApplyHighRungAutoLocate", error, "probe");
    return null;
  });

  const paths: string[] = [];
  for (const hit of hits ?? []) {
    const rel = toWorkspaceRelative(hit.path, input.workspaceRoot);
    if (rel && isSourceCodePath(rel) && !paths.includes(rel)) paths.push(rel);
    if (paths.length >= DEFAULT_MAX_HITS) break;
  }

  if (paths.length === 0) return settleEmptyAutoLocate(loopCtx, exitTools, input);

  for (const p of paths) {
    loopCtx.explore.addLocalizedPath(p);
  }

  input.inject(HIGH_RUNG_AUTO_LOCATE_CONTROL_KEY, formatCompactAutoLocateBlock(paths, exitTools));

  clearHighRungRecoveryEpisode(loopCtx);
  loopCtx.explore.markHighRungAutoLocateDone();

  return { attempted: true, cleared: true, hitCount: paths.length };
}
