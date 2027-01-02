/** `workspace_glob`: file paths by pattern, and the notes a cut or failed glob carries. */

import path from "node:path";
import { formatDetailedListingEnvelope } from "../../tool-result/tool-result-envelope.js";
import { rgGlob, type RgGlobResult } from "../../ripgrep.js";
import {
  applyListingQuery,
  describePaths,
  parseListingArgs,
  toListingEntry
} from "../../workspace/workspace-listing.js";
import { validateSandbox } from "../../../workspace/guards.js";
import type { WorkspaceReadToolDeps } from "./workspace-read-tool-handlers.js";
import { resolveReadSandboxRoots } from "../../sandbox-roots.js";
import { isInsideGrant, mapReadPath } from "./workspace-read-paths.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

/** @provenance cap Most matches a plain `pattern` call returns. */
const PLAIN_MATCH_CAP = 500;

/** @provenance cap Most matches read for a paged (`offset`) pattern listing. */
const LISTING_MATCH_CAP = 5000;

/** `workspace_glob`: file paths by pattern, cut and failures reported. */
export async function globTool(
  args: Record<string, unknown>,
  deps: WorkspaceReadToolDeps,
  workspaceRoot: string
): Promise<string> {
  const extraRoots = resolveReadSandboxRoots(deps);
  const pattern = typeof args.pattern === "string" ? args.pattern : "*";
  // `limit` alone is the match cap; only another listing option (details, sort,
  // kind, offset, …) switches to the paged listing, where `limit` is the page size.
  const listingQuery = parseListingArgs({ ...args, limit: undefined })
    ? parseListingArgs(args)
    : null;
  // `max_matches` is the glob tool's own name for the cap, kept as an alias.
  const requestedCap = listingQuery
    ? args.max_matches
    : typeof args.limit === "number"
      ? args.limit
      : args.max_matches;
  const maxMatches =
    typeof requestedCap === "number"
      ? Math.max(
          1,
          Math.min(listingQuery ? LISTING_MATCH_CAP : PLAIN_MATCH_CAP, Math.floor(requestedCap))
        )
      : listingQuery
        ? LISTING_MATCH_CAP
        : 120;
  const logicalScope = typeof args.path === "string" && args.path.trim() ? args.path : null;
  let globRoot = deps.workingFolder || workspaceRoot;
  if (logicalScope) {
    try {
      globRoot = validateSandbox(
        workspaceRoot,
        mapReadPath(logicalScope, deps.workingFolder, workspaceRoot),
        extraRoots
      );
    } catch (error) {
      return `Error: ${unknownErrorMessage(error)}`;
    }
  }
  // ripgrep's order is arbitrary: read up to the listing cap, order by name (the
  // order `offset` pages in), then cut, so the shown matches are the first page.
  const globbed = await rgGlob(globRoot, pattern, LISTING_MATCH_CAP, {
    ignoreProfile: isInsideGrant(globRoot, deps) ? "folder" : "code",
    globBases: globBases(deps, workspaceRoot)
  });
  const matches = listingQuery
    ? globbed.files
    : [...globbed.files].sort(byNameThenPath).slice(0, maxMatches);
  if (matches.length === 0) {
    if (globbed.incomplete) return `(search error: ${globbed.incomplete})`;
    return logicalScope ? `(no matches)\n${globNote("pattern", [pattern])}` : "(no matches)";
  }
  const prefix = logicalScope ? `${logicalScope.replace(/\/$/, "")}/` : "";
  if (listingQuery) {
    const page = applyListingQuery(await describePaths(globRoot, matches), listingQuery);
    return formatDetailedListingEnvelope(
      logicalScope ?? ".",
      page.entries.map((entry) =>
        toListingEntry(entry, `${prefix}${entry.relPath}`, listingQuery.details !== false)
      ),
      {
        totalEntries: page.total,
        truncated: page.truncated || globbed.total > matches.length || !!globbed.incomplete,
        ...(page.nextOffset !== undefined ? { nextOffset: page.nextOffset } : {}),
        ...(globbed.ignored ? { note: ignoredNote(globbed.ignored) } : {})
      }
    );
  }
  const logical = [...new Set(matches.map((match) => `${prefix}${match.replace(/\\/g, "/")}`))];
  return [logical.join("\n"), ...globGapNotes(globbed, matches.length)].join("\n");
}

/** Directories a glob may be relative to besides the scope itself. */
export function globBases(deps: WorkspaceReadToolDeps, workspaceRoot: string): string[] {
  return [workspaceRoot, ...(deps.workingFolder ? [deps.workingFolder] : [])];
}

export function globNote(label: string, globs: string[]): string {
  return `[no match for ${label} ${globs.join(", ")} — globs are relative to path or to the workspace root]`;
}

function byNameThenPath(a: string, b: string): number {
  return path.basename(a).localeCompare(path.basename(b)) || a.localeCompare(b);
}

function ignoredNote(count: number): string {
  return `${count} ${count === 1 ? "file" : "files"} ignored by git left out — give their folder as path, or their name as pattern, to list them`;
}

/** Bracketed notes (never counted as hits) for a glob that was cut or did not finish. */
function globGapNotes(globbed: RgGlobResult, shown: number): string[] {
  const notes: string[] = [];
  if (globbed.total > shown) {
    const total = `${globbed.total}${globbed.incomplete ? "+" : ""}`;
    const raise = shown < PLAIN_MATCH_CAP ? `raise limit (max ${PLAIN_MATCH_CAP}), or ` : "";
    const next =
      globbed.total > LISTING_MATCH_CAP
        ? `narrow the pattern or path (more than ${LISTING_MATCH_CAP} files)`
        : `${raise}page on in the same name order with offset=${shown}`;
    notes.push(`[showing the first ${shown} of ${total} files by name — ${next}]`);
  }
  if (globbed.ignored) notes.push(`[${ignoredNote(globbed.ignored)}]`);
  if (globbed.incomplete) notes.push(`[search incomplete: ${globbed.incomplete}]`);
  return notes;
}
