/**
 * Discovery tools: `workspace_ls`, `workspace_glob`, `workspace_search`.
 * Listings take optional metadata/sort/filter/paging (workspace-listing.ts);
 * search covers text files (ripgrep) and document content (document plane,
 * hits carry refs). Split out of workspace-read-tool-handlers.ts.
 * Glob and search have their own modules beside this one.
 */

import { stat } from "node:fs/promises";
import path from "node:path";
import {
  formatDetailedListingEnvelope,
  formatErrorEnvelope,
  formatListingEnvelope
} from "../../tool-result/tool-result-envelope.js";
import {
  applyListingQuery,
  describeDirectory,
  describePaths,
  type DescribedEntry,
  parseListingArgs,
  toListingEntry
} from "../../workspace/workspace-listing.js";
import { didYouMeanHint } from "../../workspace-read/utils.js";
import { validateSandbox } from "../../../workspace/guards.js";
import { getWorkspaceReader } from "../../workspace/workspace-tools.js";
import { runFrontdoorDelegate } from "../../frontdoor-delegation.js";
import type { WorkspaceReadToolDeps } from "./workspace-read-tool-handlers.js";
import { resolveReadSandboxRoots } from "../../sandbox-roots.js";
import { mapReadPath } from "./workspace-read-paths.js";
import {
  isMissingPathError,
  noteSuppressedError,
  unknownErrorMessage
} from "../../../utils/unknown-error.js";
import { globTool } from "./workspace-glob-tool-handler.js";
import { searchTool } from "./workspace-search-tool-handler.js";
/** The described entry when a listing path names a file, else null (folders, missing paths). */
async function describeListedFile(
  dirPath: string,
  workspaceRoot: string,
  extraRoots: string[]
): Promise<DescribedEntry | null> {
  try {
    const abs = validateSandbox(workspaceRoot, dirPath, extraRoots);
    if (!(await stat(abs)).isFile()) return null;
    const [entry] = await describePaths(path.dirname(abs), [path.basename(abs)]);
    return entry ?? null;
  } catch (error) {
    noteSuppressedError("workspace-ls.describeListedFile", error, "probe");
    return null;
  }
}

type DiscoveryArgs = Record<string, unknown>;

/** `workspace_ls`: one folder (or file), plain or with metadata / sort / filter / paging. */
async function listTool(
  args: DiscoveryArgs,
  deps: WorkspaceReadToolDeps,
  workspaceRoot: string,
  extraRoots: string[]
): Promise<string> {
  const logicalDir = typeof args.path === "string" ? args.path : ".";
  const dirPath = mapReadPath(logicalDir, deps.workingFolder, workspaceRoot);
  // `ls file` lists that file, as a shell does — never "Cannot read binary file".
  const fileEntry = await describeListedFile(dirPath, workspaceRoot, extraRoots);
  if (fileEntry) {
    return formatDetailedListingEnvelope(
      path.posix.dirname(logicalDir.replace(/\\/g, "/")) || ".",
      [toListingEntry(fileEntry, logicalDir, true)],
      {
        totalEntries: 1,
        truncated: false,
        note: `${logicalDir} is a file, not a folder — read it with workspace_read path="${logicalDir}".`
      }
    );
  }
  const listingQuery = parseListingArgs(args);
  if (listingQuery) {
    // Metadata / sort / filter / paging — only when asked (code-mode default unchanged).
    try {
      const absDir = validateSandbox(workspaceRoot, dirPath, extraRoots);
      const page = applyListingQuery(await describeDirectory(absDir), listingQuery);
      const displayDir = logicalDir;
      return formatDetailedListingEnvelope(
        displayDir,
        page.entries.map((entry) =>
          toListingEntry(
            entry,
            displayDir === "." || displayDir === ""
              ? entry.name
              : `${displayDir.replace(/\/$/, "")}/${entry.name}`,
            listingQuery.details !== false
          )
        ),
        {
          totalEntries: page.total,
          truncated: page.truncated,
          ...(page.nextOffset !== undefined ? { nextOffset: page.nextOffset } : {})
        }
      );
    } catch (error) {
      // A missing folder falls through: the plain read below names it and suggests near matches.
      if (!isMissingPathError(error)) {
        return formatErrorEnvelope("error", logicalDir, unknownErrorMessage(error));
      }
    }
  }
  const result = await getWorkspaceReader(workspaceRoot, extraRoots).execute(dirPath, {
    limit: 1000
  });
  if (result.success && "entries" in result) {
    const displayPath = result.path;
    return formatListingEnvelope(displayPath, result.entries, {
      totalEntries: result.totalEntries,
      truncated: result.truncated
    });
  }
  return formatErrorEnvelope(
    "error",
    logicalDir,
    result.success === false
      ? `${result.error}${didYouMeanHint(result.suggestions)}`
      : "Not a directory"
  );
}

export async function handleWorkspaceDiscoveryTool(
  name: "workspace_ls" | "workspace_glob" | "workspace_search",
  args: Record<string, unknown>,
  deps: WorkspaceReadToolDeps
): Promise<string> {
  const { workspaceRoot } = deps;
  const extraRoots = resolveReadSandboxRoots(deps);
  // `workspace_ls pattern=…` is the glob frontdoor; `workspace_glob` stays the handler.
  if (name === "workspace_ls" && typeof args.pattern === "string" && args.pattern.trim()) {
    return runFrontdoorDelegate("workspace_glob", () =>
      handleWorkspaceDiscoveryTool("workspace_glob", args, deps)
    );
  }
  if (name === "workspace_ls") return listTool(args, deps, workspaceRoot, extraRoots);
  if (name === "workspace_glob") return globTool(args, deps, workspaceRoot);
  if (name === "workspace_search") return searchTool(args, deps, workspaceRoot);

  throw new Error(`Unsupported discovery tool: ${String(name)}`);
}
