/**
 * Harness-owned facts every compaction gets, whichever caller triggered it:
 * the files this run touched (most recent first), the latest verification
 * outcomes and the live workplan. The bridge seed would otherwise see only what
 * regexes find in the compacted region and lose the run's own write ledger and
 * test results.
 *
 * Also the ONE post-compaction step (`runPostCompactionStep`): every structural
 * compaction — model/deterministic bridge, retention-only, provider overflow,
 * user `/compact` — restates the ambient facts, re-commits the submit context
 * and re-hydrates the recently touched files, append-only.
 */

import { latinEquivalentCutIndex } from "../../utils/text-segmentation.js";
import path from "node:path";

import type { EvidenceRecord } from "../evidence/types.js";
import type { ContextUpdateSink } from "../context-epoch/controller.js";
import type { WorkplanStepProgress } from "../workplan/index.js";
import type { WorkplanScope } from "../workplan/types.js";
import type { LoopBootstrapRecord } from "./loop-turn/loop-turn-bootstrap-record.js";
import type { WorkplanRunState } from "./loop-turn/loop-turn-workplan-state.js";
import { CODE_LOCALIZATION_BLOCK_ID } from "../code-localization.js";
import { loadProjectInstructions } from "../../tools/project-instructions.js";
import {
  buildCompactionRehydrationMessage,
  commitCompactionRehydration
} from "../../tools/compaction-rehydration.js";
import {
  renderLiveWorkplan,
  WORKPLAN_LAYER_BLOCK_ID,
  type RenderedWorkplan
} from "./loop-turn/loop-turn-bootstrap-workplan.js";

export interface CompactionFacts {
  changedFiles: string[];
  evidenceLines: string[];
  /** The workplan as the store holds it now (steps finished mid-submit show as done). */
  workplanExcerpt?: string;
  /** Typed status of each listed step — the only source of the bridge's Progress sections. */
  workplanSteps?: WorkplanStepProgress[];
}

export interface CompactionFactsSource {
  readonly files: {
    recentlyTouchedPaths(limit: number): string[];
    readonly filesModifiedThisSession: ReadonlyMap<string, string>;
  };
  readonly evidenceLedger: { all(): readonly EvidenceRecord[] };
  readonly plan?: Pick<WorkplanRunState, "activeWorkplanEpoch" | "toolCalledThisSession">;
  readonly workplanScope?: WorkplanScope;
  /** Ids of the project-layer blocks committed at submit start (parallel to the texts). */
  readonly bootstrapRecord?: Pick<LoopBootstrapRecord, "projectLayerBlockIds">;
}

const MAX_CHANGED_FILES = 40; // @provenance cap
const MAX_EVIDENCE_LINES = 6; // @provenance cap
const REHYDRATE_MAX_FILES = 5; // @provenance cap
/** Candidates beyond the slots: excluded / deleted paths are skipped, not counted. @provenance cap */
const REHYDRATE_CANDIDATES = 15;

/**
 * The live workplan, only when this submit actually carries one — the bootstrap
 * committed its block, or the model used the `workplan` tool. A leftover epoch
 * from an earlier session is not this run's plan.
 */
async function liveWorkplan(source: CompactionFactsSource): Promise<RenderedWorkplan | null> {
  const shown =
    source.bootstrapRecord?.projectLayerBlockIds.includes(WORKPLAN_LAYER_BLOCK_ID) === true ||
    source.plan?.toolCalledThisSession === true;
  if (!shown || !source.plan?.activeWorkplanEpoch || !source.workplanScope) return null;
  return renderLiveWorkplan({
    activeWorkplanEpoch: source.plan.activeWorkplanEpoch,
    workplanScope: source.workplanScope,
    filesModifiedThisSession: source.files.filesModifiedThisSession
  });
}

export async function buildCompactionFacts(
  source: CompactionFactsSource | undefined
): Promise<CompactionFacts> {
  if (!source) return { changedFiles: [], evidenceLines: [] };
  const written = new Set(source.files.filesModifiedThisSession.keys());
  const changedFiles = source.files
    .recentlyTouchedPaths(MAX_CHANGED_FILES)
    .filter((p) => written.has(p));
  const workplan = await liveWorkplan(source);
  return {
    changedFiles,
    evidenceLines: formatEvidenceLines(source.evidenceLedger.all()),
    ...(workplan ? { workplanExcerpt: workplan.prompt, workplanSteps: workplan.steps } : {})
  };
}

/** Newest outcome per check, newest first: `check outcome — summary (failing: …)`. */
export function formatEvidenceLines(records: readonly EvidenceRecord[]): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (let i = records.length - 1; i >= 0 && lines.length < MAX_EVIDENCE_LINES; i--) {
    const record = records[i]!;
    if (seen.has(record.checkId)) continue;
    seen.add(record.checkId);
    const flat = record.summary.replace(/\s+/g, " ").trim();
    const summary = flat.slice(0, latinEquivalentCutIndex(flat, 120));
    const failing = record.failingTests?.length
      ? ` (failing: ${record.failingTests.slice(0, 3).join(", ")})`
      : "";
    lines.push(`${record.checkId} ${record.outcome}${summary ? ` — ${summary}` : ""}${failing}`);
  }
  return lines;
}

export interface PostCompactionLoopState extends CompactionFactsSource {
  /** Submit-scoped context blocks as committed at bootstrap. */
  readonly bootstrapRecord: Pick<
    LoopBootstrapRecord,
    "projectLayerBlocks" | "projectLayerBlockIds"
  >;
  /** Newest repo-map render (a mid-run refresh replaces the bootstrap one). */
  readonly files: CompactionFactsSource["files"] & {
    readonly admittedNestedInstructionRelPaths?: ReadonlySet<string>;
  };
}

export interface PostCompactionHistory {
  addSystemNoticeOnce: ContextUpdateSink["addSystemNoticeOnce"];
  commitMemoryInjectionForSubmit(): Promise<boolean>;
}

/**
 * The block as it should read NOW, or null when it no longer belongs in the
 * request. Blocks without live state are re-committed as submitted.
 */
async function liveSubmitContextBlock(
  loopCtx: PostCompactionLoopState,
  id: string | undefined,
  submitted: string
): Promise<string | null> {
  if (id === WORKPLAN_LAYER_BLOCK_ID) return (await liveWorkplan(loopCtx))?.prompt ?? submitted;
  // Pre-retrieved candidates orient the START of a task; once the run has
  // written files their snippets are stale and the re-hydrated files replace them.
  if (id === CODE_LOCALIZATION_BLOCK_ID && loopCtx.files.filesModifiedThisSession.size > 0)
    return null;
  return submitted;
}

/**
 * Re-append the submit-scoped context blocks after a mid-submit compaction,
 * rendered from live state (workplan from the store).
 * The bridge folded them away; `addSystemNoticeOnce` skips any block still
 * present, so this is append-only and idempotent.
 */
export async function recommitSubmitContextAfterCompaction(
  loopCtx: PostCompactionLoopState | undefined,
  history: PostCompactionHistory
): Promise<void> {
  if (!loopCtx) return;
  const { projectLayerBlocks, projectLayerBlockIds: ids } = loopCtx.bootstrapRecord;
  for (let i = 0; i < projectLayerBlocks.length; i++) {
    const block = await liveSubmitContextBlock(loopCtx, ids[i], projectLayerBlocks[i]!);
    if (block) history.addSystemNoticeOnce(block);
  }
  await history.commitMemoryInjectionForSubmit();
}

/**
 * Paths whose content the request already carries: the instruction files in
 * the system prompt and the nested instructions admitted this submit.
 */
export function resolveSystemBlockPaths(
  workspaceRoot: string,
  loopCtx: Pick<PostCompactionLoopState, "files"> | undefined
): string[] {
  const paths = new Set<string>(loopCtx?.files.admittedNestedInstructionRelPaths ?? []);
  try {
    for (const source of loadProjectInstructions(workspaceRoot).sources) {
      const rel = path.relative(workspaceRoot, source);
      if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) paths.add(rel.replace(/\\/g, "/"));
    }
  } catch (error) {
    console.warn("[compaction] could not resolve instruction files for re-hydration:", error);
  }
  return [...paths];
}

export interface PostCompactionHost {
  /** Tells the session's ambient facts again (`AgentOrchestratorConfig`). */
  readonly restateSessionContext?: ((history: PostCompactionHistory) => Promise<void>) | undefined;
  readonly loopCtx: PostCompactionLoopState | undefined;
  readonly history: PostCompactionHistory;
  readonly workspaceRoot: string;
  readonly taskId: string;
}

/** What the post-compaction step reads of an orchestrator, as of this call. */
export function postCompactionHostOf(orchestrator: {
  readonly id: string;
  readonly workspaceRoot: string;
  readonly run: { readonly activeLoopCtx: PostCompactionLoopState | undefined };
  readonly history: PostCompactionHistory;
  readonly restateSessionContext: PostCompactionHost["restateSessionContext"];
}): PostCompactionHost {
  return {
    restateSessionContext: orchestrator.restateSessionContext,
    loopCtx: orchestrator.run.activeLoopCtx,
    history: orchestrator.history,
    workspaceRoot: orchestrator.workspaceRoot,
    taskId: orchestrator.id
  };
}

/**
 * The one step after EVERY structural compaction (bridge, retention-only,
 * provider overflow, `/compact`): tell the session's ambient facts again,
 * re-commit the submit context from live state, then re-hydrate the most
 * recently touched files. All append at the end of history (KV: never spliced).
 * `bridgeSummary` is absent for retention.
 */
export async function runPostCompactionStep(
  host: PostCompactionHost,
  bridgeSummary = "",
  /** Token room under the target the compaction aimed at; absent = unbounded. */
  rehydrationMaxTokens?: number
): Promise<void> {
  await host.restateSessionContext?.(host.history);
  await recommitSubmitContextAfterCompaction(host.loopCtx, host.history);
  if (!host.workspaceRoot) return;
  try {
    const message = await buildCompactionRehydrationMessage(host.workspaceRoot, bridgeSummary, {
      taskId: host.taskId,
      maxFiles: REHYDRATE_MAX_FILES,
      ...(host.loopCtx
        ? { recentPaths: host.loopCtx.files.recentlyTouchedPaths(REHYDRATE_CANDIDATES) }
        : {}),
      ...(rehydrationMaxTokens !== undefined ? { maxTokens: rehydrationMaxTokens } : {}),
      excludePaths: resolveSystemBlockPaths(host.workspaceRoot, host.loopCtx)
    });
    commitCompactionRehydration(host.history, message);
  } catch (error) {
    // Re-hydration is best-effort: the bridge already names the files.
    console.warn("[compaction] post-compaction file re-hydration failed:", error);
  }
}
