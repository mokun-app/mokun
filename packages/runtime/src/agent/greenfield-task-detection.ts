import { resolveDeliverableFamily } from "./task-harness/task-harness-deliverable-view.js";

import { latinEquivalentLength } from "../utils/text-segmentation.js";
import type { ModelReliabilityTier } from "../models/model-runtime-profile.js";
import { resolveServingClass } from "../models/serving-class.js";
import {
  filterPlannableMapPaths,
  isLikelyRealProjectPath,
  MENTIONED_FILE_PATH_RE
} from "./project-map/map-path-sanitizer.js";
import { classifyUserActClass } from "./task-harness/task-harness-act-class.js";
import {
  formatScaffoldBootstrapGuidance,
  type HarnessContextStrictness
} from "./policy/harness-strictness.js";
import {
  applyGoalPin,
  refineActClassSemantic,
  refineQualityPassRequested
} from "../embeddings/task-harness-semantic.js";
import type { ContrastiveEmbedFn } from "../embeddings/contrastive-match.js";
import type {
  TaskHarnessContext,
  UserActClass,
  WorkspaceOccupancy
} from "./task-harness/task-harness-types.js";
import {
  foldRunGoal,
  resolveOpenRunGoal,
  resolveResearchOnly,
  resolveSubmitWebIntent
} from "./task-harness/task-harness-submit-views.js";
import {
  readWorkspaceScanCache,
  resolveWorkspaceScanCacheKey,
  writeWorkspaceScanCache
} from "./workspace-scan-cache.js";
import { scanWorkspaceBootstrapSnapshot } from "./workspace-occupancy.js";

export type {
  ServingClass,
  TaskHarnessContext,
  UserActClass,
  WorkspaceOccupancy
} from "./task-harness/task-harness-types.js";
export { defaultTaskHarnessContext } from "./task-harness/task-harness-types.js";

/**
 * Large task from structure only — a long brief, many open todos, or many
 * named project paths. Never from words such as "roadmap" / "milestones",
 * which only English briefs would trigger.
 */
export function detectLargeTaskFromMessage(input: {
  userMessage: string;
  pendingTodoCount?: number;
}): boolean {
  const msg = input.userMessage.trim();
  if (!msg) return false;
  // Brief length in Latin equivalents: a 700-character Japanese brief carries
  // what a 2,000-character English one does.
  if (latinEquivalentLength(msg) >= 2_000) return true;
  if ((input.pendingTodoCount ?? 0) >= 4) return true;
  return countMentionedPaths(msg) >= 4;
}

function countMentionedPaths(text: string): number {
  const paths = new Set<string>();
  for (const match of text.matchAll(MENTIONED_FILE_PATH_RE)) {
    const candidate = match[1]?.replace(/^\.\//, "").trim();
    if (!candidate || !isLikelyRealProjectPath(candidate)) continue;
    paths.add(candidate);
  }
  return filterPlannableMapPaths([...paths]).length;
}

export interface DetectTaskHarnessInput {
  workspaceRoot: string;
  userMessage: string;
  pendingTodoCount?: number;
  providerUrl?: string;
  provider?: string;
  reliabilityTier?: ModelReliabilityTier;
  /** Contrastive overlay on a lexical `bounded_act` miss. Optional. */
  embedTexts?: ContrastiveEmbedFn;
  /** Language-free /goal pin (composer / slash / chip). */
  goalRequested?: boolean;
  /** Record workspace-scan cache hits into bootstrap telemetry. */
  onScanCacheHit?: (label: string) => void;
  /** Tools on this request: the deliverable view routes only to an offered renderer. */
  offeredToolNames?: ReadonlySet<string>;
}

async function resolveActClass(input: {
  occupancy: WorkspaceOccupancy;
  userMessage: string;
  hasSpecDocument: boolean;
  embedTexts?: ContrastiveEmbedFn;
  goalRequested?: boolean;
}): Promise<{ actClass: UserActClass; untilDonePinned: boolean }> {
  const lexical = classifyUserActClass(input.userMessage, input.occupancy, {
    hasSpecDocument: input.hasSpecDocument
  });
  const refined = await refineActClassSemantic({
    lexical,
    occupancy: input.occupancy,
    userMessage: input.userMessage,
    ...(input.embedTexts ? { embedTexts: input.embedTexts } : {})
  });
  return applyGoalPin(refined, input.goalRequested === true);
}

/** Canonical submit snapshot builder. */
export async function detectTaskHarnessContext(
  input: DetectTaskHarnessInput
): Promise<TaskHarnessContext> {
  const msg = input.userMessage.trim();
  const cacheKey = await resolveWorkspaceScanCacheKey(input.workspaceRoot);
  const cached = readWorkspaceScanCache(cacheKey);
  let occupancy: WorkspaceOccupancy;
  let specMarkdownPaths: string[];
  if (cached) {
    occupancy = cached.occupancy;
    specMarkdownPaths = cached.specMarkdownPaths;
    input.onScanCacheHit?.("workspace_scan");
  } else {
    const snapshot = await scanWorkspaceBootstrapSnapshot(input.workspaceRoot);
    occupancy = snapshot.occupancy;
    specMarkdownPaths = snapshot.specMarkdownPaths;
    writeWorkspaceScanCache(cacheKey, snapshot);
  }
  const servingClass = resolveServingClass({
    ...(input.providerUrl !== undefined ? { providerUrl: input.providerUrl } : {}),
    ...(input.provider !== undefined ? { provider: input.provider } : {}),
    ...(input.reliabilityTier !== undefined ? { reliabilityTier: input.reliabilityTier } : {})
  });
  // The contrastive views read the message and the disk facts above, never each
  // other, so they share the embedding queue instead of stacking their deadlines.
  // The investigate view runs speculatively; the act class decides whether it counts.
  const [
    { actClass, untilDonePinned },
    qualityPassRequested,
    webIntent,
    openGoal,
    deliverableFamily
  ] = await Promise.all([
    resolveActClass({
      occupancy,
      userMessage: msg,
      hasSpecDocument: specMarkdownPaths.length > 0,
      ...(input.embedTexts ? { embedTexts: input.embedTexts } : {}),
      ...(input.goalRequested !== undefined ? { goalRequested: input.goalRequested } : {})
    }),
    refineQualityPassRequested({
      lexical: false,
      userMessage: msg,
      ...(input.embedTexts ? { embedTexts: input.embedTexts } : {})
    }),
    resolveSubmitWebIntent(msg, input.embedTexts),
    resolveOpenRunGoal(msg, input.embedTexts),
    resolveDeliverableFamily(msg, input.embedTexts, input.offeredToolNames)
  ]);
  const researchOnly = resolveResearchOnly(webIntent, actClass);
  const { runGoal, runGoalSource } = foldRunGoal(actClass, openGoal);

  const sparseLike = occupancy === "empty" || occupancy === "sparse";
  const fromMessage = detectLargeTaskFromMessage(input);
  const hasSpec = specMarkdownPaths.length > 0;
  const greenfield = actClass === "greenfield_build";
  // A spec document on a sparse tree is a build-from-spec brief by structure.
  const largeTask = fromMessage || (sparseLike && hasSpec);

  return {
    largeTask,
    greenfield,
    specMarkdownPaths,
    occupancy,
    actClass,
    servingClass,
    qualityPassRequested,
    untilDonePinned,
    researchOnly,
    webIntent,
    runGoal,
    runGoalSource,
    ...(deliverableFamily ? { deliverableFamily } : {}),
    ...(input.embedTexts ? { semanticViews: true } : {})
  };
}

export function formatSpecMarkdownHarnessMessage(
  specPaths: string[],
  strictness?: HarnessContextStrictness
): string {
  if (specPaths.length === 0) return "";
  const primary = specPaths[0]!;
  const bootstrapLine = formatScaffoldBootstrapGuidance(strictness ?? { bootstrapRecovery: "off" });
  return [
    "## SPEC DOCUMENT (harness)",
    `Primary spec: \`${primary}\`${specPaths.length > 1 ? ` (+ ${specPaths.length - 1} more)` : ""}.`,
    "Read it once with `workspace_read`, then implement.",
    bootstrapLine,
    "Use `update_todo_list` with merge=true to track milestones; Mokun projects progress onto the durable workplan."
  ].join("\n");
}
