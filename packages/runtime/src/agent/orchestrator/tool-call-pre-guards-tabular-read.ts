/**
 * Tabular data file read-airlock — a bulk `workspace_read` of a dataset file
 * redirects to `run_analysis` instead of executing.
 *
 * Class of waste: the model hunts data files under `uploads/` (project-level
 * across sessions) and pages them with `workspace_read` (tens of thousands of
 * chars per call) before any analysis runs. The
 * reader caps at 800 lines / 50 KB and invites continuation — for a record
 * table, every window is rows the model will compute over anyway, so inlining
 * them is pure context burn. Prompt reminders alone lose to that prior;
 * redirecting the call closes the class the same way the shell airlock does.
 *
 * Shape decides WHAT is a table (`looksLikeTabularDataFile`, mirroring
 * run_analysis's loader and disclosure.ts `looksLikeTabularDataset`); measured
 * size against the live window decides whether a whole read is BULK
 * (`tabular-bulk-read.ts`). A small table reads like any file — an editor
 * of cells must see them. A bulk read is redirected once per path with the
 * table's shape, then fails open (AGENTS.md "default is act"). Targeted reads
 * (ref/anchor_line/limit/pages) stay allowed after the authoritative
 * attachment has been analyzed.
 */

import pathModule from "node:path";
import {
  hasAttachmentAnalysisPass,
  normalizeAttachmentEvidencePath
} from "../attachment-evidence-policy.js";
import { currentToolContextBudget } from "../../tools/tool-call-context.js";
import type { GuardExecutionState } from "./tool-call-pre-guards-types.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import type { RunControlOptions } from "./run-controls.js";
import type { PolicyRefusal } from "../steering-render.js";
import {
  buildTabularReadRefusal,
  looksLikeTabularDataFile,
  measureTabularRead,
  resolveTabularBulkReadTokens,
  resolveTabularPreviewTokens,
  spendBulkReadRedirect
} from "./tabular-bulk-read.js";
import { parseToolArgumentsStrict } from "../../tools/tool-arg-normalize.js";

type JsonArgs = Record<string, unknown>;

function parseArgs(argumentsJson: string): JsonArgs | null {
  const parsed = parseToolArgumentsStrict(argumentsJson);
  return parsed.ok ? parsed.args : null;
}

function normalizeWorkspacePath(value: string, workspaceRoot: string): string {
  const normalized = normalizeAttachmentEvidencePath(value);
  if (!pathModule.isAbsolute(normalized)) return normalized;
  return normalizeAttachmentEvidencePath(pathModule.relative(workspaceRoot, normalized));
}

function readPathsFromArgs(args: JsonArgs, workspaceRoot: string): string[] {
  const paths: string[] = [];
  for (const key of ["path", "file"] as const) {
    if (typeof args[key] === "string" && args[key].trim()) {
      paths.push(normalizeWorkspacePath(args[key], workspaceRoot));
    }
  }
  if (Array.isArray(args.paths)) {
    for (const value of args.paths) {
      if (typeof value === "string" && value.trim()) {
        paths.push(normalizeWorkspacePath(value, workspaceRoot));
      }
    }
  }
  return [...new Set(paths)];
}

/** A read of one window (a document `ref`, a line window, chosen units) — never a bulk dump. */
function isTargetedWorkspaceRead(args: JsonArgs): boolean {
  return (
    (typeof args.ref === "string" && args.ref.trim().length > 0) ||
    typeof args.anchor_line === "number" ||
    typeof args.limit === "number" ||
    typeof args.pages === "string" ||
    Array.isArray(args.pages) ||
    typeof args.sheets === "string" ||
    Array.isArray(args.sheets) ||
    Array.isArray(args.slides)
  );
}

function pendingAttachmentPaths(state: GuardExecutionState): string[] {
  const { loopCtx } = state.options;
  return loopCtx.attachmentAnalysisPaths
    .map((value) => normalizeAttachmentEvidencePath(value))
    .filter(
      (value, index, all) =>
        value &&
        all.indexOf(value) === index &&
        !hasAttachmentAnalysisPass({
          ledger: loopCtx.evidenceLedger,
          path: value,
          epoch: state.options.traceSubmitId ?? "attachment-submit"
        })
    );
}

function currentAttachmentPaths(state: GuardExecutionState): Set<string> {
  return new Set(
    state.options.loopCtx.attachmentAnalysisPaths.map((value) =>
      normalizeWorkspacePath(value, state.options.workspaceRoot)
    )
  );
}

function absoluteReadPath(filePath: string, workspaceRoot: string): string {
  return pathModule.isAbsolute(filePath) ? filePath : pathModule.join(workspaceRoot, filePath);
}

function isTabularPath(filePath: string, workspaceRoot: string): boolean {
  return looksLikeTabularDataFile(absoluteReadPath(filePath, workspaceRoot));
}

function attachmentFirstRedirectRefusal(paths: string[]): PolicyRefusal {
  const listed = paths.map((path) => `\`${path}\``).join(", ");
  return {
    code: "tabular_read_redirect",
    body:
      `The current tabular attachment is authoritative: ${listed}. ` +
      "Do not list or glob uploads/ and do not inspect another session's file. Call `run_analysis` now " +
      `with file= or path= set to one of the exact current paths${paths.length === 1 ? " (or omit it for the single current attachment)" : ""}.`
  };
}

function authoritativeAttachmentRedirectRefusal(
  targets: readonly { path: string; analysisReady?: boolean }[]
): PolicyRefusal {
  const listed = targets.map((target) => `\`${target.path}\``).join(", ");
  const consumers = [
    ...(targets.some((target) => target.analysisReady === true) ? ["run_analysis for tables"] : []),
    ...(targets.some((target) => target.analysisReady !== true)
      ? ["workspace_read on the exact path for documents"]
      : [])
  ].join("; ");
  return {
    code: "attachment_authoritative_target",
    body:
      `The current attachment path is already known: ${listed}. ` +
      `Do not rediscover uploads or substitute another session's file. Use ${consumers}.`
  };
}

/**
 * Resolve a deferred tabular redirect from the same attachment evidence that
 * gates the read airlock. The predicate is shared by both redirect emitters so
 * a successful run_analysis cannot leave a stale one-shot dominant control.
 */
export function tabularReadRedirectResolutionPredicate(
  loopCtx: Pick<LoopTurnContext, "attachmentAnalysisPaths" | "evidenceLedger">,
  epoch: string
): NonNullable<RunControlOptions["isResolved"]> {
  return () =>
    loopCtx.attachmentAnalysisPaths.every((path) =>
      hasAttachmentAnalysisPass({
        ledger: loopCtx.evidenceLedger,
        path,
        epoch
      })
    );
}

/**
 * Emitted inline, not via `state.commit`: this step BLOCKS the conflicting call,
 * and the spine contract lets a blocking guard speak inline — its control is
 * the reason that call was refused (`GuardExecutionState.commit`).
 */
function addAttachmentFirstRecovery(state: GuardExecutionState, paths: string[]): void {
  const { loopCtx } = state.options;
  state.options.sink.addStructuredControl?.(
    "tabular-read-redirect",
    {
      kind: "advisory",
      summary: `The exact current tabular attachment path is already known: ${paths.map((path) => `\`${path}\``).join(", ")}.`,
      requiredNextAction: "call run_analysis with the exact current attachment path",
      allowedToolFamilies: ["run_analysis"],
      forbiddenPatterns: [
        "workspace_ls",
        "workspace_glob",
        "workspace_read of uploads from another session"
      ],
      exitCondition: "run_analysis returns a successful result for each current tabular attachment"
    },
    {
      oneShot: true,
      family: "recovery",
      isResolved: tabularReadRedirectResolutionPredicate(
        loopCtx,
        state.options.traceSubmitId ?? "attachment-submit"
      )
    }
  );
}

const ATTACHMENT_DISCOVERY_TOOLS = new Set([
  "workspace_glob",
  "workspace_ls",
  "workspace_search",
  "workspace_search_structural",
  "workspace_find_references",
  "workspace_navigate"
]);

const FILE_HUNT_TOOLS = new Set(["workspace_glob", "workspace_ls"]);

export function isAttachmentDiscoveryToolName(name: string): boolean {
  return ATTACHMENT_DISCOVERY_TOOLS.has(name);
}

const UPLOADS_SEGMENT = /(?:^|[\\/])uploads(?:[\\/]|$)/;

/**
 * Whether a discovery call aims at `uploads/` — the project-level attachment
 * store spanning every session. A path FACT of the call, never the user's
 * wording: discovery elsewhere in the workspace stays allowed.
 */
function discoveryTargetsUploads(args: JsonArgs | null): boolean {
  if (!args) return false;
  return ["path", "dir", "directory", "pattern", "glob", "include"].some((key) => {
    const value = args[key];
    return typeof value === "string" && UPLOADS_SEGMENT.test(value.trim());
  });
}

function isUploadsPath(relPath: string): boolean {
  return UPLOADS_SEGMENT.test(relPath);
}

/**
 * Whether a discovery call's SCOPE reaches `uploads/`: it names uploads, or it
 * runs workspace-wide (no directory, or a root-recursive `**` pattern). While a
 * tabular attachment awaits its first analysis the exact path is already known,
 * so a workspace-wide file hunt is the waste class; a scoped one
 * elsewhere (`data/**`, `docs/*.md`) stays allowed.
 */
function discoveryScopeCoversUploads(args: JsonArgs | null): boolean {
  if (!args) return true;
  if (discoveryTargetsUploads(args)) return true;
  const dir = ["path", "dir", "directory"]
    .map((key) => args[key])
    .find((value): value is string => typeof value === "string" && value.trim().length > 0);
  if (dir && !["", ".", "./", "/"].includes(dir.trim())) return false;
  const pattern = ["pattern", "glob", "include"]
    .map((key) => args[key])
    .find((value): value is string => typeof value === "string" && value.trim().length > 0);
  return pattern === undefined || pattern.trim().startsWith("**");
}

function conflictsWithPendingAttachment(
  tc: { function: { name: string; arguments: string } },
  workspaceRoot: string,
  currentPaths: Set<string>
): boolean {
  if (ATTACHMENT_DISCOVERY_TOOLS.has(tc.function.name)) {
    const args = parseArgs(tc.function.arguments);
    // File hunting (glob/ls) is the waste class; a content search is only
    // redirected when it explicitly aims at uploads/.
    return FILE_HUNT_TOOLS.has(tc.function.name)
      ? discoveryScopeCoversUploads(args)
      : discoveryTargetsUploads(args);
  }
  if (tc.function.name !== "workspace_read") return false;
  const args = parseArgs(tc.function.arguments);
  if (!args || !isTargetedWorkspaceRead(args)) return true;
  const paths = readPathsFromArgs(args, workspaceRoot);
  return (
    paths.length === 0 ||
    paths.some((candidate) => {
      const normalized = normalizeWorkspacePath(candidate, workspaceRoot);
      return currentPaths.has(normalized) || isTabularPath(candidate, workspaceRoot);
    })
  );
}

/**
 * A read whose every path is a current attachment or a table outside another
 * session's uploads, and measures small: it runs before the attachment is
 * analyzed too, so the model can see the delimiter and the columns. An
 * unmeasurable path (missing, unreadable, a folder) does not count as small.
 */
async function readsOnlySmallTables(
  paths: string[],
  at: { workspaceRoot: string; currentPaths: Set<string> },
  limitTokens: number,
  previewTokens: number
): Promise<boolean> {
  const { workspaceRoot, currentPaths } = at;
  if (paths.length === 0) return false;
  for (const candidate of paths) {
    const current = currentPaths.has(candidate);
    if (!current && (isUploadsPath(candidate) || !isTabularPath(candidate, workspaceRoot))) {
      return false;
    }
    const size = await measureTabularRead(
      absoluteReadPath(candidate, workspaceRoot),
      limitTokens,
      previewTokens
    );
    if (!size || size.bulk) return false;
  }
  return true;
}

type RegularCall = GuardExecutionState["regularCalls"][number];

/** The calls this guard removed from the batch, and the one way to remove one. */
interface RedirectBlocker {
  blockedIds: Set<string>;
  block: (tc: RegularCall, refusal: PolicyRefusal) => void;
}

function createRedirectBlocker(
  state: GuardExecutionState,
  pendingPaths: string[]
): RedirectBlocker {
  const blockedIds = new Set<string>();
  let recoveryAdded = false;
  const block = (tc: RegularCall, refusal: PolicyRefusal): void => {
    if (blockedIds.has(tc.id)) return;
    // Route through the policy plane: the block becomes a guard-layer
    // policy_decision (guard id, footer, metrics) like every other guard,
    // and applyPolicyGuard emits the tool call/result/message on the
    // blocking action. The registry row is universal: a bulk table dump or
    // foreign-upload read fails closed in every mode and serving class —
    // exactly what the local emit path did, now visible to telemetry.
    if (
      !state.guard(tc, refusal, {
        guardId: "tabular_read_redirect",
        subject: tc.function.name,
        // Verifiable by construction: the redirect hands the model the
        // executor-owned route (run_analysis / targeted reads) as the remedy.
        remedy: {
          description: "read the table through run_analysis or a targeted window instead",
          verifiable: () => true
        }
      })
    ) {
      return;
    }
    blockedIds.add(tc.id);
    if (!recoveryAdded && pendingPaths.length > 0) {
      addAttachmentFirstRecovery(state, pendingPaths);
      recoveryAdded = true;
    }
  };
  return { blockedIds, block };
}

/** Discovery aimed at `uploads/` and reads of another session's upload, against this submit's attachments. */
function redirectForeignUploads(
  state: GuardExecutionState,
  blocker: RedirectBlocker,
  authoritativeTargets: LoopTurnContext["attachmentEvidenceTargets"]
): void {
  const { workspaceRoot } = state.options;
  const allCurrentPaths = new Set(
    authoritativeTargets.map((target) => normalizeWorkspacePath(target.path, workspaceRoot))
  );
  for (const tc of state.regularCalls) {
    if (blocker.blockedIds.has(tc.id)) continue;
    const args = parseArgs(tc.function.arguments);
    if (ATTACHMENT_DISCOVERY_TOOLS.has(tc.function.name)) {
      if (discoveryTargetsUploads(args)) {
        blocker.block(tc, authoritativeAttachmentRedirectRefusal(authoritativeTargets));
      }
      continue;
    }
    if (tc.function.name !== "workspace_read") continue;
    const paths = args ? readPathsFromArgs(args, workspaceRoot) : [];
    const readsForeignUpload = paths.some(
      (candidate) => isUploadsPath(candidate) && !allCurrentPaths.has(candidate)
    );
    if (readsForeignUpload) {
      blocker.block(tc, authoritativeAttachmentRedirectRefusal(authoritativeTargets));
    }
  }
}

interface BulkReadLimits {
  limitTokens: number;
  previewTokens: number;
}

/** While a tabular attachment awaits its first analysis: bulk reads and file hunts go to `run_analysis`. */
async function redirectPendingAttachmentCalls(
  state: GuardExecutionState,
  blocker: RedirectBlocker,
  pendingPaths: string[],
  currentPaths: Set<string>,
  limits: BulkReadLimits
): Promise<void> {
  const { workspaceRoot } = state.options;
  const pendingPathSet = new Set(pendingPaths);
  for (const tc of state.regularCalls) {
    if (blocker.blockedIds.has(tc.id)) continue;
    const args = parseArgs(tc.function.arguments);
    const explicitPaths = args ? readPathsFromArgs(args, workspaceRoot) : [];
    const exactCurrentAnalysis =
      tc.function.name === "run_analysis" &&
      args !== null &&
      (explicitPaths.length > 0
        ? explicitPaths.every((path) => currentPaths.has(path)) &&
          explicitPaths.some((path) => pendingPathSet.has(path))
        : pendingPaths.length === 1);
    if (exactCurrentAnalysis) continue;
    if (
      tc.function.name === "workspace_read" &&
      (await readsOnlySmallTables(
        explicitPaths,
        { workspaceRoot, currentPaths },
        limits.limitTokens,
        limits.previewTokens
      ))
    )
      continue;
    if (!conflictsWithPendingAttachment(tc, workspaceRoot, currentPaths)) continue;
    blocker.block(tc, attachmentFirstRedirectRefusal(pendingPaths));
  }
}

/**
 * The bulk-read airlock stays active after attachment routing: a whole read
 * of a dataset (any table, or the analyzed attachment) is redirected when
 * its measured size is bulk for the live window; targeted reads stay valid.
 */
async function redirectBulkReads(
  state: GuardExecutionState,
  blocker: RedirectBlocker,
  currentPaths: Set<string>,
  limits: BulkReadLimits
): Promise<void> {
  const { workspaceRoot } = state.options;
  const { limitTokens, previewTokens } = limits;
  for (const tc of state.regularCalls) {
    if (tc.function.name !== "workspace_read" || blocker.blockedIds.has(tc.id)) continue;
    const args = parseArgs(tc.function.arguments);
    if (!args || isTargetedWorkspaceRead(args)) continue;
    const tablePaths = readPathsFromArgs(args, workspaceRoot).filter(
      (path) => currentPaths.has(path) || isTabularPath(path, workspaceRoot)
    );
    for (const tablePath of tablePaths) {
      const size = await measureTabularRead(
        absoluteReadPath(tablePath, workspaceRoot),
        limitTokens,
        previewTokens
      );
      // Unmeasurable (missing, unreadable) or small: the read runs and speaks for itself.
      if (!size?.bulk || !spendBulkReadRedirect(state, tablePath)) continue;
      blocker.block(tc, buildTabularReadRefusal(tablePath, size, limitTokens));
      break;
    }
  }
}

/**
 * Pre-guard step: this submit's attachments are authoritative facts. Discovery
 * aimed at `uploads/` and reads of another session's upload are redirected;
 * while a tabular attachment is still unanalyzed, bulk reads of it go to
 * `run_analysis` (a read that measures small runs). Decided from call arguments and attachment facts only —
 * discovery and reads elsewhere in the workspace stay allowed. After that, a
 * whole read of any table is redirected only when its measured size is bulk
 * for the live window, with the table's shape, under a finite budget.
 */
export async function tabularReadRedirectStep(state: GuardExecutionState): Promise<void> {
  const { loopCtx } = state.options;
  if (loopCtx.responseMode !== "chat") return;

  const pendingPaths = pendingAttachmentPaths(state);
  const currentPaths = currentAttachmentPaths(state);
  const blocker = createRedirectBlocker(state, pendingPaths);

  const authoritativeTargets = loopCtx.attachmentEvidenceTargets;
  if (authoritativeTargets.length > 0) redirectForeignUploads(state, blocker, authoritativeTargets);

  const contextBudget = currentToolContextBudget();
  const limits = {
    limitTokens: resolveTabularBulkReadTokens(contextBudget),
    previewTokens: resolveTabularPreviewTokens(contextBudget)
  };
  if (pendingPaths.length > 0) {
    await redirectPendingAttachmentCalls(state, blocker, pendingPaths, currentPaths, limits);
  }
  await redirectBulkReads(state, blocker, currentPaths, limits);

  if (blocker.blockedIds.size > 0) {
    state.regularCalls = state.regularCalls.filter((tc) => !blocker.blockedIds.has(tc.id));
  }
}
