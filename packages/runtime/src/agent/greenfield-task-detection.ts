import { resolveDeliverableFamily } from "./task-harness/task-harness-deliverable-view.js";
import { access, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";

import { latinEquivalentLength } from "../utils/text-segmentation.js";
import {
  findWorkspaceFiles,
  normalizeRelPath,
  REPO_CONTEXT_MAP_FILE_RE
} from "../tools/workspace/workspace-scan-utils.js";
import { isSelfHostedProviderUrl } from "../models/provider-url-utils.js";
import { isLocalProvider } from "../models/provider-types.js";
import { isCustomProviderId } from "../settings/global-provider-settings.js";
import type { ModelReliabilityTier } from "../models/model-runtime-profile.js";
import {
  filterPlannableMapPaths,
  isLikelyRealProjectPath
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
  ServingClass,
  TaskHarnessContext,
  UserActClass,
  WorkspaceOccupancy
} from "./task-harness/task-harness-types.js";
import { discoverMonorepoPackages } from "./project-map/monorepo-discovery.js";
import { PROJECT_ROOT_MANIFESTS } from "./project-map/stack-detection.js";
import {
  foldRunGoal,
  resolveOpenRunGoal,
  resolveResearchOnly,
  resolveSubmitWebIntent
} from "./task-harness/task-harness-submit-views.js";
import {
  readWorkspaceScanCache,
  resolveWorkspaceScanCacheKey,
  writeWorkspaceScanCache,
  type WorkspaceScanSnapshot
} from "./workspace-scan-cache.js";
import { DEFAULT_SCAN_IGNORED_DIRS } from "../tools/workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type {
  ServingClass,
  TaskHarnessContext,
  UserActClass,
  WorkspaceOccupancy
} from "./task-harness/task-harness-types.js";
export { defaultTaskHarnessContext } from "./task-harness/task-harness-types.js";

/** File paths mentioned in user text — one owner (slice planning imports it). */
export const MENTIONED_FILE_PATH_RE =
  /(?:^|[\s(`"'])([\w@./-]+\.(?:tsx|ts|jsx|mjs|cjs|json|yaml|yml|md|scss|css|html|svelte|vue|swift|py|rs|go|prisma|js))/gi;

const SPEC_MARKDOWN_BASENAMES =
  /^(?:design[_-]?document|spec(?:ification)?|requirements|blueprint|plan|readme)\.md$/i;
const MARKDOWN_FILE_RE = /\.md$/i;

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

export function isSpecMarkdownPath(relPath: string): boolean {
  const base = path.posix.basename(relPath.replace(/\\/g, "/"));
  return SPEC_MARKDOWN_BASENAMES.test(base) || base.toLowerCase().endsWith("-spec.md");
}

/**
 * A README describes the tree it sits in; it is a brief only where no code
 * speaks for the tree. The named spec / requirements / plan documents stay
 * specs on any tree.
 */
function specPathsForOccupancy(occupancy: WorkspaceOccupancy, paths: readonly string[]): string[] {
  if (occupancy !== "existing") return [...paths];
  return paths.filter((rel) => !/^readme\.md$/i.test(path.posix.basename(rel)));
}

export async function findSpecMarkdownFiles(workspaceRoot: string): Promise<string[]> {
  try {
    const markdownFiles = await findWorkspaceFiles({
      workspaceRoot,
      limit: 40,
      filePattern: MARKDOWN_FILE_RE
    });
    return markdownFiles.filter(isSpecMarkdownPath).sort();
  } catch (error) {
    noteSuppressedError("greenfield-task-detection.findSpecMarkdownFiles", error, "probe");
    return [];
  }
}

async function hasProjectManifest(workspaceRoot: string): Promise<boolean> {
  for (const manifest of PROJECT_ROOT_MANIFESTS) {
    try {
      await access(path.join(workspaceRoot, manifest), constants.F_OK);
      return true;
    } catch (error) {
      // missing this manifest
      noteSuppressedError("greenfield-task-detection.hasProjectManifest", error, "probe");
    }
  }
  return false;
}

const BOOTSTRAP_CODE_SAMPLE_LIMIT = 40; // @provenance cap
const BOOTSTRAP_SPEC_SAMPLE_LIMIT = 40; // @provenance cap
/** Minimum sampled code files before occupancy is `existing`. */
const MIN_CODE_FILES_FOR_EXISTING = 3;
const MONOREPO_PACKAGE_SAMPLE_LIMIT = 4; // @provenance cap

const DOC_ROOT_BASENAMES = new Set([
  "readme",
  "readme.md",
  "license",
  "license.md",
  "licence",
  "licence.md",
  "changelog",
  "changelog.md",
  "contributing",
  "contributing.md",
  "code_of_conduct.md",
  "authors",
  "authors.md",
  "copying",
  "notice"
]);

function isDocumentationOnlyRoot(visibleNames: string[]): boolean {
  if (visibleNames.length === 0) return false;
  return visibleNames.every((name) => DOC_ROOT_BASENAMES.has(name.toLowerCase()));
}

function resolveOccupancyFromCodeSample(input: {
  codeFileCount: number;
  visibleNames: string[];
}): WorkspaceOccupancy {
  if (input.codeFileCount >= MIN_CODE_FILES_FOR_EXISTING) return "existing";
  if (input.codeFileCount > 0) return "sparse";
  if (input.visibleNames.length === 0) return "empty";
  if (isDocumentationOnlyRoot(input.visibleNames)) return "empty";
  return "sparse";
}

/**
 * Submit-scoped occupancy fact for the ephemeral tail.
 * Not a tool-surface key and not a bootstrap `tool_choice`.
 */
export function formatOccupancyTailNotice(occupancy: WorkspaceOccupancy): string | undefined {
  if (occupancy === "existing") {
    return "[WORKSPACE OCCUPANCY] existing project: build on its structure, do not scaffold a new one.";
  }
  return undefined;
}

async function listVisibleRootEntries(workspaceRoot: string): Promise<string[]> {
  try {
    const entries = await readdir(workspaceRoot, { withFileTypes: true });
    return entries
      .filter((e) => !e.name.startsWith(".") && e.name !== "node_modules")
      .map((e) => e.name);
  } catch (error) {
    noteSuppressedError("greenfield-task-detection.listVisibleRootEntries", error, "probe");
    return [];
  }
}

async function sampleWorkspaceCodeAndSpec(
  workspaceRoot: string,
  limits: { codeLimit: number; specLimit: number }
): Promise<{ codeFiles: string[]; specPaths: Set<string> }> {
  const codeFiles: string[] = [];
  const specPaths = new Set<string>();
  const queue: Array<{ abs: string; rel: string }> = [{ abs: workspaceRoot, rel: "" }];
  const ignoredDirs = DEFAULT_SCAN_IGNORED_DIRS;

  while (
    queue.length > 0 &&
    (codeFiles.length < limits.codeLimit || specPaths.size < limits.specLimit)
  ) {
    const current = queue.shift()!;
    let entries;
    try {
      entries = await readdir(current.abs, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("greenfield-task-detection.sampleWorkspaceCodeAndSpec", error, "probe");
      continue;
    }

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".")) continue;
      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name;
      const abs = path.join(current.abs, entry.name);
      if (entry.isDirectory()) {
        if (!ignoredDirs.has(entry.name)) queue.push({ abs, rel });
        continue;
      }
      if (codeFiles.length < limits.codeLimit && REPO_CONTEXT_MAP_FILE_RE.test(entry.name)) {
        codeFiles.push(normalizeRelPath(rel));
      }
      if (specPaths.size < limits.specLimit && MARKDOWN_FILE_RE.test(entry.name)) {
        const normalized = normalizeRelPath(rel);
        if (isSpecMarkdownPath(normalized)) specPaths.add(normalized);
      }
      if (codeFiles.length >= limits.codeLimit && specPaths.size >= limits.specLimit) {
        break;
      }
    }
  }

  return { codeFiles, specPaths };
}

async function countMonorepoCodeSample(
  workspaceRoot: string,
  packages: Array<{ root: string }>
): Promise<number> {
  let codeCount = 0;
  for (const pkg of packages.slice(0, MONOREPO_PACKAGE_SAMPLE_LIMIT)) {
    const files = await findWorkspaceFiles({
      workspaceRoot: path.join(workspaceRoot, pkg.root),
      limit: MIN_CODE_FILES_FOR_EXISTING - codeCount,
      filePattern: REPO_CONTEXT_MAP_FILE_RE
    });
    codeCount += files.length;
    if (codeCount >= MIN_CODE_FILES_FOR_EXISTING) break;
  }
  return codeCount;
}

async function scanManifestWorkspaceSnapshot(
  workspaceRoot: string
): Promise<WorkspaceScanSnapshot> {
  const packages = await discoverMonorepoPackages(workspaceRoot);
  let codeFileCount = 0;
  let specPaths = new Set<string>();

  if (packages.length > 0) {
    codeFileCount = await countMonorepoCodeSample(workspaceRoot, packages);
    if (codeFileCount < MIN_CODE_FILES_FOR_EXISTING) {
      const rootSample = await sampleWorkspaceCodeAndSpec(workspaceRoot, {
        codeLimit: MIN_CODE_FILES_FOR_EXISTING - codeFileCount,
        specLimit: BOOTSTRAP_SPEC_SAMPLE_LIMIT
      });
      codeFileCount += rootSample.codeFiles.length;
      specPaths = rootSample.specPaths;
    }
  } else {
    const sample = await sampleWorkspaceCodeAndSpec(workspaceRoot, {
      codeLimit: BOOTSTRAP_CODE_SAMPLE_LIMIT,
      specLimit: BOOTSTRAP_SPEC_SAMPLE_LIMIT
    });
    codeFileCount = sample.codeFiles.length;
    specPaths = sample.specPaths;
  }

  const visibleNames = await listVisibleRootEntries(workspaceRoot);
  const occupancy = resolveOccupancyFromCodeSample({ codeFileCount, visibleNames });
  const specMarkdownPaths = specPathsForOccupancy(
    occupancy,
    specPaths.size > 0 ? [...specPaths].sort() : await findSpecMarkdownFiles(workspaceRoot)
  );

  return {
    occupancy,
    specMarkdownPaths,
    codeFileSampleCount:
      codeFileCount >= MIN_CODE_FILES_FOR_EXISTING ? MIN_CODE_FILES_FOR_EXISTING : codeFileCount
  };
}

/**
 * One submit-start workspace walk — occupancy, spec paths, and repo-map sample
 * count. Manifest repos sample package roots first (10k-file monorepos stay fast).
 */
export async function scanWorkspaceBootstrapSnapshot(
  workspaceRoot: string
): Promise<WorkspaceScanSnapshot> {
  if (await hasProjectManifest(workspaceRoot)) {
    return scanManifestWorkspaceSnapshot(workspaceRoot);
  }

  const sample = await sampleWorkspaceCodeAndSpec(workspaceRoot, {
    codeLimit: BOOTSTRAP_CODE_SAMPLE_LIMIT,
    specLimit: BOOTSTRAP_SPEC_SAMPLE_LIMIT
  });
  const visibleNames = await listVisibleRootEntries(workspaceRoot);
  const occupancy = resolveOccupancyFromCodeSample({
    codeFileCount: sample.codeFiles.length,
    visibleNames
  });

  return {
    occupancy,
    specMarkdownPaths: specPathsForOccupancy(occupancy, [...sample.specPaths].sort()),
    codeFileSampleCount:
      sample.codeFiles.length >= MIN_CODE_FILES_FOR_EXISTING
        ? MIN_CODE_FILES_FOR_EXISTING
        : sample.codeFiles.length
  };
}

export async function isSparseWorkspace(workspaceRoot: string): Promise<boolean> {
  const occupancy = await resolveWorkspaceOccupancy(workspaceRoot);
  return occupancy === "empty" || occupancy === "sparse";
}

/** Canonical occupancy — routes through `scanWorkspaceBootstrapSnapshot`. */
export async function resolveWorkspaceOccupancy(
  workspaceRoot: string
): Promise<WorkspaceOccupancy> {
  const snapshot = await scanWorkspaceBootstrapSnapshot(workspaceRoot);
  return snapshot.occupancy;
}

export function resolveServingClass(input: {
  providerUrl?: string;
  provider?: string;
  reliabilityTier?: ModelReliabilityTier;
}): ServingClass {
  const url = input.providerUrl?.trim() ?? "";
  const provider = input.provider?.trim();
  // Hosted registry identity is part of the live serving-class owner (URL +
  // provider), not a model-name fork. A leftover loopback `providerUrl` from a
  // previous local stack must not demote OpenRouter/OpenAI/….
  if (isHostedRegistryProvider(provider)) return "hosted";
  // Same predicate as the serving-model registry: a `custom` / OpenAI-compatible
  // endpoint on a LAN, tailnet or `.local` host is a self-hosted stack.
  const local = url.length === 0 || isSelfHostedProviderUrl(url);
  if (!local) return "hosted";
  if (input.reliabilityTier === "capable") return "local_capable";
  return "local_fragile";
}

/** Whether the live provider facts name a cloud endpoint rather than a self-hosted stack. */
export function isHostedServing(input: { providerUrl?: string; provider?: string }): boolean {
  return resolveServingClass(input) === "hosted";
}

/** Settings `provider` ids that are cloud APIs (`custom` and its `custom:<slot>` ids stay URL-owned). */
function isHostedRegistryProvider(provider?: string): boolean {
  const normalized = provider?.trim().toLowerCase();
  if (
    !normalized ||
    normalized === "custom" ||
    normalized === "openai-compatible" ||
    isCustomProviderId(normalized)
  ) {
    return false;
  }
  return !isLocalProvider(normalized);
}

/**
 * Live serving facts for {@link resolveServingClass}: hosted registry identity
 * and a non-loopback URL win over leftover localhost / generic gateway ids.
 */
export function resolveLiveProviderContext(input: {
  endpointUrl?: string | undefined;
  settingsBaseUrl?: string | undefined;
  gatewayIdentity?: string | undefined;
  settingsProvider?: string | undefined;
}): { providerUrl?: string; provider?: string } {
  const settingsProvider = input.settingsProvider?.trim();
  const gatewayIdentity = input.gatewayIdentity?.trim();
  const provider = isHostedRegistryProvider(settingsProvider)
    ? settingsProvider
    : gatewayIdentity && gatewayIdentity !== "openai-compatible"
      ? gatewayIdentity
      : settingsProvider || undefined;

  const urls = [input.endpointUrl, input.settingsBaseUrl]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));
  const hostedUrl = urls.find((url) => !isSelfHostedProviderUrl(url));
  const providerUrl = hostedUrl ?? urls[0];
  return {
    ...(providerUrl ? { providerUrl } : {}),
    ...(provider ? { provider } : {})
  };
}

/** The serving class of the endpoint a gateway talks to, from its live facts. */
export function resolveLiveServingClass(
  input: Parameters<typeof resolveLiveProviderContext>[0],
  reliabilityTier?: ModelReliabilityTier
): ServingClass {
  return resolveServingClass({
    ...resolveLiveProviderContext(input),
    ...(reliabilityTier ? { reliabilityTier } : {})
  });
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
