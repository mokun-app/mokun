/**
 * Parent harness snapshot + support-plane excerpts for sub-agents.
 *
 * Sub-agents inherit the parent's task classification — they do not re-sniff
 * greenfield/strictness from the sub-task goal text.
 */

import type { LoopTurnContext } from "../orchestrator/loop-turn/loop-turn-context.js";
import type { ServingClass } from "../task-harness/task-harness-types.js";
import { resolveSubAgentExploreBudgetForServingClass } from "../policy/harness-strictness.js";
import { loadRepoContextMapArtifact } from "../repo-context-map/repo-context-map-store.js";
import { formatWorkplanPrompt } from "../workplan/render.js";
import { foldForMatch } from "../../utils/text-segmentation.js";
import { truncateWithin } from "../../utils/text-utils.js";
import type { SubAgentParentBrief } from "./types.js";

const MAX_REPO_EXCERPT_CHARS = 2_400;
const MAX_WORKPLAN_EXCERPT_CHARS = 1_800;

/** Paths mentioned in the spawn goal / ctx_files for repo-map slicing. */
export function extractPathHints(goal: string, ctxFiles: readonly string[]): string[] {
  const pathRegex = /[\p{L}\p{N}_/.-]+\.[\p{L}\p{N}_]{1,8}/gu;
  const fromGoal = goal.match(pathRegex) ?? [];
  return [...new Set([...fromGoal, ...ctxFiles])];
}

export function sliceRepoContextMapForPaths(
  mapText: string,
  pathHints: readonly string[],
  maxChars = MAX_REPO_EXCERPT_CHARS
): string | undefined {
  const trimmed = mapText.trim();
  if (!trimmed) return undefined;
  if (pathHints.length === 0) {
    return truncateWithin(trimmed, maxChars);
  }
  const lines = trimmed.split("\n");
  const foldedHints = pathHints.map(foldForMatch);
  const matched = lines.filter((line) => {
    const folded = foldForMatch(line);
    return foldedHints.some((hint) => folded.includes(hint));
  });
  const body =
    matched.length > 0 ? matched.join("\n") : lines.slice(0, Math.min(lines.length, 40)).join("\n");
  return truncateWithin(body, maxChars);
}

export function buildSubAgentParentHarness(
  loopCtx: Pick<LoopTurnContext, "harnessStrictness" | "scaffold" | "taskHarness" | "userMessage">
): SubAgentParentBrief["harness"] {
  return {
    servingClass: loopCtx.taskHarness.servingClass,
    greenfieldMode: loopCtx.scaffold.greenfieldMode,
    stackBootstrapped: loopCtx.scaffold.stackBootstrapped,
    scaffoldEstablished: loopCtx.scaffold.scaffoldEstablished,
    bootstrapRecovery: loopCtx.harnessStrictness.bootstrapRecovery,
    occupancy: loopCtx.taskHarness.occupancy,
    userMessage: loopCtx.userMessage
  };
}

export function buildSubAgentParentBrief(
  loopCtx: Pick<
    LoopTurnContext,
    "bootstrapRecord" | "harnessStrictness" | "plan" | "scaffold" | "taskHarness" | "userMessage"
  >,
  workspaceRoot: string,
  goal: string,
  ctxFiles: readonly string[],
  options?: {
    skillWorkspacePolicy?: import("../../skills/skill-workspace-policy.js").SkillWorkspacePolicy;
    provenance?: SubAgentParentBrief["provenance"];
    readRoots?: string[];
    hasPermissionChannel?: boolean;
    thinking?: SubAgentParentBrief["thinking"];
  }
): SubAgentParentBrief {
  // Guard facts first and infallibly: the sub-agent's scope guards (skill
  // package/artifact/deliverable, single-file scope, provenance) have no other
  // source for them. A failing support excerpt must cost the excerpt, never the
  // facts — losing the brief would drop every one of those deny guards.
  const harness = buildSubAgentParentHarness(loopCtx);
  const pathHints = extractPathHints(goal, ctxFiles);

  let repoContextExcerpt: string | undefined;
  if (loopCtx.bootstrapRecord.repoContextMapEnabled) {
    try {
      const artifact = loadRepoContextMapArtifact(workspaceRoot);
      if (artifact?.text) {
        repoContextExcerpt = sliceRepoContextMapForPaths(artifact.text, pathHints);
      }
    } catch (error) {
      console.warn("[sub-agent] repo-map excerpt for parent brief failed:", error);
    }
  }

  let workplanExcerpt: string | undefined;
  const epoch = loopCtx.plan.activeWorkplanEpoch;
  if (epoch) {
    try {
      const full = formatWorkplanPrompt(epoch);
      workplanExcerpt = truncateWithin(full, MAX_WORKPLAN_EXCERPT_CHARS);
    } catch (error) {
      console.warn("[sub-agent] workplan excerpt for parent brief failed:", error);
    }
  }

  return {
    harness,
    ...(options?.thinking ? { thinking: options.thinking } : {}),
    ...(repoContextExcerpt ? { repoContextExcerpt } : {}),
    ...(workplanExcerpt ? { workplanExcerpt } : {}),
    slicePlanState: loopCtx.plan.slicePlanState,
    ...(options?.skillWorkspacePolicy
      ? { skillWorkspacePolicy: options.skillWorkspacePolicy }
      : {}),
    ...(options?.provenance ? { provenance: options.provenance } : {}),
    ...(options?.readRoots ? { readRoots: options.readRoots } : {}),
    ...(options?.hasPermissionChannel ? { hasPermissionChannel: true as const } : {})
  };
}

export function resolveSubAgentExploreBudget(servingClass: ServingClass): number {
  return resolveSubAgentExploreBudgetForServingClass(servingClass);
}
