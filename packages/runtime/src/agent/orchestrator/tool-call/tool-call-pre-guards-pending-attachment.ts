import pathModule from "node:path";
import { normalizeAttachmentEvidencePath } from "../../attachment-evidence-policy.js";
import type { GuardExecutionState } from "./tool-call-pre-guards-types.js";
import { readTargetPaths } from "../../turn/tool-call/tool-call-parsing.js";
import type { PolicyRefusal } from "../../policy/steering-render.js";
import { looksLikeTabularDataFile, measureTabularRead } from "../tabular-bulk-read.js";
import { parseToolArgumentsStrict } from "../../dialect/tool-arg-normalize.js";

export type JsonArgs = Record<string, unknown>;

export function parseArgs(argumentsJson: string): JsonArgs | null {
  const parsed = parseToolArgumentsStrict(argumentsJson);
  return parsed.ok ? parsed.args : null;
}

export function normalizeWorkspacePath(value: string, workspaceRoot: string): string {
  const normalized = normalizeAttachmentEvidencePath(value);
  if (!pathModule.isAbsolute(normalized)) return normalized;
  return normalizeAttachmentEvidencePath(pathModule.relative(workspaceRoot, normalized));
}

export function readPaths(
  tc: { function: { name: string; arguments: string } },
  workspaceRoot: string
): string[] {
  return readTargetPaths(tc.function.name, tc.function.arguments).map((value) =>
    normalizeWorkspacePath(value, workspaceRoot)
  );
}

export function absoluteReadPath(filePath: string, workspaceRoot: string): string {
  return pathModule.isAbsolute(filePath) ? filePath : pathModule.join(workspaceRoot, filePath);
}

export function isTabularPath(filePath: string, workspaceRoot: string): boolean {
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

export const ATTACHMENT_DISCOVERY_TOOLS = new Set([
  "workspace_glob",
  "workspace_ls",
  "workspace_search",
  "workspace_search_structural",
  "workspace_find_references",
  "workspace_navigate"
]);

const FILE_HUNT_TOOLS = new Set(["workspace_glob", "workspace_ls"]);

const UPLOADS_SEGMENT = /(?:^|[\\/])uploads(?:[\\/]|$)/;

/**
 * Whether a discovery call aims at `uploads/` — the project-level attachment
 * store spanning every session. A path FACT of the call, never the user's
 * wording: discovery elsewhere in the workspace stays allowed.
 */
export function discoveryTargetsUploads(args: JsonArgs | null): boolean {
  if (!args) return false;
  return ["path", "dir", "directory", "pattern", "glob", "include"].some((key) => {
    const value = args[key];
    return typeof value === "string" && UPLOADS_SEGMENT.test(value.trim());
  });
}

export function isUploadsPath(relPath: string): boolean {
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
  if (!parseArgs(tc.function.arguments)) return true;
  const paths = readPaths(tc, workspaceRoot);
  return paths.length === 0 || paths.some((candidate) => currentPaths.has(candidate));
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

export type RegularCall = GuardExecutionState["regularCalls"][number];

/** The calls this guard removed from the batch, and the one way to remove one. */
export interface RedirectBlocker {
  blockedIds: Set<string>;
  block: (tc: RegularCall, refusal: PolicyRefusal) => void;
}

export interface BulkReadLimits {
  limitTokens: number;
  previewTokens: number;
}

/** While a tabular attachment awaits its first analysis: bulk reads and file hunts go to `run_analysis`. */
export async function redirectPendingAttachmentCalls(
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
    const explicitPaths = readPaths(tc, workspaceRoot);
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
