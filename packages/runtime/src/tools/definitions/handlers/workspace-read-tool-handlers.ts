import { resolveWorkspaceReadSeek } from "../../workspace/workspace-read-seek-policy.js";
import {
  asStringArray,
  coerceOptionalBoolean,
  pickStringArg
} from "../../../utils/tool-arg-utils.js";
import type { SkillPathLookup } from "../../../utils/skill-grant-roots.js";
import type { ImageAttachment } from "../../../image/types.js";
import type { ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import type { WorkspaceGrant } from "../../sandbox-roots.js";
import { resolveDocumentReadTarget } from "./workspace-document-read.js";
import { resolveIncludeAnchors } from "../../workspace-write/edit-guidance.js";
import { handleSymbolWriteTool } from "./symbol-write-tool-handlers.js";
import { runFrontdoorDelegate } from "../../frontdoor-delegation.js";
import { handleWorkspaceDiscoveryTool } from "./workspace-discovery-tool-handlers.js";
import { mapReadPath } from "./workspace-read-paths.js";
import {
  capReadResult,
  readCharLimit,
  WORKSPACE_READ_MAX_PATHS
} from "../../workspace-read/result-cap.js";
import { missingTargetError } from "../../tool-arg-targets.js";
import {
  parseUnitIndexArgs,
  readDepsForPath,
  readFailed,
  readWorkspacePathContent,
  resolveAttachedReadPath
} from "./workspace-read-content.js";
import {
  readFanout,
  readReducedViews,
  readSkeletonSections,
  readSymbolSection
} from "./workspace-read-views.js";

export { coerceSymbolReplacements } from "./symbol-write-tool-handlers.js";
export { isExtractableDocumentPath } from "./workspace-document-read.js";
export { mapReadPath } from "./workspace-read-paths.js";

const WORKSPACE_READ_TOOL_NAMES = new Set([
  "workspace_pwd",
  "workspace_ls",
  "workspace_read",
  "workspace_reduce",
  "workspace_read_skeleton",
  "workspace_read_symbol",
  "workspace_replace_symbol",
  "workspace_rename_symbol",
  "workspace_glob",
  "workspace_search"
]);

export interface WorkspaceReadToolDeps {
  workspaceRoot: string;
  readOnlyRoots?: string[];
  /** Session working folder — extra readable sandbox root (chat Cowork). */
  workingFolder?: string | null;
  /** Canonical grant list (wins over the legacy folder pair) — includes the project library. */
  grants?: readonly WorkspaceGrant[];
  /** Chat deliverable scope — the symbol writers resolve their target with it. */
  deliverableScope?: ChatDeliverableScope | null;
  sessionId?: string;
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  /** The live turn takes no image input: an image read says so instead of attaching. */
  visionAvailable?: false;
  /** Readable skill packages (active + opened) — enables skill-relative path reads. */
  readableSkillPaths?: SkillPathLookup[];
  getLatestAttachmentDocumentPath?: () => string | null;
  getLatestAttachmentImagePath?: () => string | null;
  /** Model edit profile — defaults workspace_read anchors for hashline. */
  preferredEditFormat?: import("../../workspace-write/edit-guidance.js").PreferredEditFormat;
  /**
   * Executor write-plane hook: checkpoint each file a scope-resolved writer
   * (rename across directories) is about to edit. Throws to refuse the file.
   */
  beforeWrite?: (relPath: string) => void;
  /** Documents this read touched — the folder indexer prioritizes them. */
  noteDocumentsTouched?: (absPaths: string[]) => void;
  /** Offered meaning-based search over the folder index (named when an exact-word search finds nothing). */
  meaningSearchTool?: string;
}

/** `workspace_reduce`: a reduced view of one path. */
async function readWorkspaceReduce(
  args: Record<string, unknown>,
  deps: WorkspaceReadToolDeps
): Promise<string> {
  const target = typeof args.path === "string" ? args.path : "";
  if (!mapReadPath(target, deps.workingFolder, deps.workspaceRoot)) {
    return readFailed("workspace_reduce requires path");
  }
  const mode =
    args.mode === "skeleton" || args.mode === "excerpt" || args.mode === "auto"
      ? args.mode
      : "auto";
  const maxChars = typeof args.max_chars === "number" ? args.max_chars : undefined;
  return readReducedViews([target], mode, maxChars, deps);
}

/** The one path a read targets: `path` / `ref`, a single `paths` entry, or the latest attachment. */
function resolveReadLogicalPath(
  deps: WorkspaceReadToolDeps,
  explicitPath: string | undefined,
  multiPaths: string[]
): { logicalPath: string; attachmentFallbackPath?: string } | { failed: string } {
  const pathIsDirectoryDot = explicitPath === "." || explicitPath === "./";
  if (
    multiPaths.length === 1 &&
    explicitPath &&
    !pathIsDirectoryDot &&
    explicitPath !== multiPaths[0]
  ) {
    return {
      failed: readFailed(`Conflicting path (${explicitPath}) and paths (${multiPaths[0]}).`)
    };
  }
  let logicalPath =
    multiPaths.length >= 1 && pathIsDirectoryDot
      ? multiPaths.length === 1
        ? multiPaths[0]!
        : ""
      : (explicitPath ?? multiPaths[0] ?? "");
  let attachmentFallbackPath: string | undefined;
  if (!logicalPath && multiPaths.length === 0) {
    logicalPath = resolveAttachedReadPath(deps, deps.workspaceRoot) ?? "";
    // Disclose the silent fallback: a wrong-file read must be visible.
    if (logicalPath) attachmentFallbackPath = logicalPath;
  }
  if (!logicalPath && multiPaths.length === 0) {
    return { failed: readFailed(missingTargetError("workspace_read")) };
  }
  return { logicalPath, ...(attachmentFallbackPath ? { attachmentFallbackPath } : {}) };
}

/** Seek policy: anchor alone → indentation; anchor+limit → slice (honor limit). */
function buildReadOptions(
  args: Record<string, unknown>,
  includeAnchors: boolean,
  anchorTaskId: string | undefined
) {
  const seek = resolveWorkspaceReadSeek(args);
  return {
    ...(seek.offset !== undefined ? { offset: seek.offset } : {}),
    ...(typeof args.limit === "number" ? { limit: args.limit } : {}),
    ...(seek.mode ? { mode: seek.mode } : {}),
    ...(includeAnchors ? { includeAnchors: true, anchorTaskId } : {}),
    ...(seek.useIndentation
      ? {
          indentation: {
            anchorLine: args.anchor_line as number,
            includeHeader: args.include_header === true
          }
        }
      : {})
  };
}

/** `workspace_read`: resolve the target(s) and the view, then read. */
async function readWorkspaceFile(
  args: Record<string, unknown>,
  deps: WorkspaceReadToolDeps
): Promise<string> {
  const { workspaceRoot, sessionId } = deps;
  const explicitAnchors = coerceOptionalBoolean(args.include_anchors);
  const multiPaths = asStringArray(args.paths, WORKSPACE_READ_MAX_PATHS);
  // `ref`: "Lizenzen.xlsx#Kosten!A14:F14", "Bericht.pdf#p=4", or a bare
  // anchor next to `path`. A `path` carrying `#anchor` is split the same way.
  const refTarget = resolveDocumentReadTarget({
    ...(pickStringArg(args, ["path"]) !== undefined
      ? { path: pickStringArg(args, ["path"])! }
      : {}),
    ref: args.ref
  });
  const target = resolveReadLogicalPath(deps, refTarget.path, multiPaths);
  if ("failed" in target) return target.failed;
  const { logicalPath, attachmentFallbackPath } = target;
  const view = typeof args.view === "string" ? args.view.trim().toLowerCase() : "full";
  if (view !== "full" && view !== "excerpt" && view !== "skeleton" && view !== "reduce") {
    return readFailed(`Unknown view "${view}": use full, excerpt, skeleton or reduce.`);
  }
  if (view === "skeleton") {
    const skeletonPaths = multiPaths.length > 0 ? multiPaths : [logicalPath];
    return runFrontdoorDelegate("workspace_read_skeleton", () =>
      readSkeletonSections(
        {
          paths: skeletonPaths,
          ...(args.include_anchors !== undefined ? { include_anchors: args.include_anchors } : {})
        },
        deps
      )
    );
  }
  if (view === "excerpt" || view === "reduce") {
    const maxChars = typeof args.max_chars === "number" ? args.max_chars : undefined;
    return readReducedViews(
      multiPaths.length > 0 ? multiPaths : [logicalPath],
      view === "excerpt" ? "excerpt" : "auto",
      maxChars,
      deps
    );
  }
  // Explicit true/false wins. Hashline profiles default anchors on when omitted.
  const includeAnchors = resolveIncludeAnchors(explicitAnchors, deps.preferredEditFormat);
  const anchorTaskId = sessionId;
  const readOptions = buildReadOptions(args, includeAnchors, anchorTaskId);
  // Multi-path fan-out: reading 3-5 related files in ONE turn instead of
  // serial turns is the biggest file-side latency win for local models.
  if (multiPaths.length > 1) {
    const anchors = includeAnchors
      ? { includeAnchors: true, anchorTaskId }
      : { includeAnchors: false };
    return readFanout(multiPaths, args, deps, { ...readOptions, ...anchors });
  }

  const filePath = mapReadPath(logicalPath, deps.workingFolder, workspaceRoot);
  const unitIndexes = parseUnitIndexArgs(args);
  const includeVision = args.include_vision === true;
  const archiveEntry = typeof args.archive_entry === "string" ? args.archive_entry.trim() : "";
  const content = await readWorkspacePathContent(
    logicalPath,
    filePath,
    readDepsForPath(deps),
    readOptions,
    {
      ...(refTarget.anchor ? { anchor: refTarget.anchor } : {}),
      ...(unitIndexes ? { unitIndexes } : {}),
      ...(includeVision ? { includeVision: true } : {}),
      ...(archiveEntry ? { archiveEntry } : {})
    }
  );
  const capped = capReadResult(content, readCharLimit(args.max_chars));
  return attachmentFallbackPath
    ? `[no path argument given — reading the latest attached file: ${attachmentFallbackPath}]\n${capped}`
    : capped;
}

/** Dispatch workspace read/search tools. Returns null when `name` is not handled here. */
export async function handleWorkspaceReadTool(
  name: string,
  args: Record<string, unknown>,
  deps: WorkspaceReadToolDeps
): Promise<string | null> {
  if (!WORKSPACE_READ_TOOL_NAMES.has(name)) return null;

  if (name === "workspace_pwd") return deps.workingFolder || deps.workspaceRoot;
  if (name === "workspace_ls" || name === "workspace_glob" || name === "workspace_search") {
    return handleWorkspaceDiscoveryTool(name, args, deps);
  }
  if (name === "workspace_reduce") return readWorkspaceReduce(args, deps);
  if (name === "workspace_read") return readWorkspaceFile(args, deps);
  if (name === "workspace_read_skeleton") return readSkeletonSections(args, deps);
  if (name === "workspace_read_symbol") return readSymbolSection(args, deps);

  if (name === "workspace_replace_symbol" || name === "workspace_rename_symbol") {
    return handleSymbolWriteTool(name, args, deps);
  }

  return null;
}
