/**
 * Discovery tools: `workspace_ls`, `workspace_glob`, `workspace_search`.
 * Listings take optional metadata/sort/filter/paging (workspace-listing.ts);
 * search covers text files (ripgrep) and document content (document plane,
 * hits carry refs). Split out of workspace-read-tool-handlers.ts.
 */

import { stat } from "node:fs/promises";
import path from "node:path";

import { attachDualChannelTrailer } from "../../../agent/airlock/dual-channel.js";
import {
  phrase,
  renderBasePhrase
} from "../../../agent/presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import {
  countSearchMatchLines,
  searchErrorLine
} from "../../../agent/presentation/result-evidence.js";
import {
  formatDetailedListingEnvelope,
  formatErrorEnvelope,
  formatListingEnvelope
} from "../../tool-result/tool-result-envelope.js";
import { withToolResultChrome } from "../../tool-result/tool-result-outcome.js";
import { rebaseGlobsToScope, rgGlob, rgSearch, type RgGlobResult } from "../../ripgrep.js";
import { buildDefinitionHints, withDefinitionHints } from "../../search-definition-hints.js";
import { documentSource } from "../../document/citation-source.js";
import {
  formatDocumentSearchSection,
  SEARCHABLE_DOCUMENT_GLOB,
  searchDocuments
} from "../../workspace/workspace-document-search.js";
import {
  applyListingQuery,
  describeDirectory,
  describePaths,
  type DescribedEntry,
  parseListingArgs,
  toListingEntry
} from "../../workspace/workspace-listing.js";
import { didYouMeanHint } from "../../workspace-read/utils.js";
import { validateSandbox } from "../../workspace-write/guards.js";
import { getWorkspaceReader } from "../workspace-tools.js";
import { asStringArray } from "../../../utils/tool-arg-utils.js";
import { runFrontdoorDelegate } from "../../frontdoor-delegation.js";
import type { WorkspaceReadToolDeps } from "./workspace-read-tool-handlers.js";
import { resolveReadSandboxRoots } from "./sandbox-roots.js";
import { documentDisplayPath, isInsideGrant, mapReadPath } from "./workspace-read-paths.js";
import {
  isMissingPathError,
  noteSuppressedError,
  unknownErrorMessage
} from "../../../utils/unknown-error.js";

import { truncateWithin } from "../../../utils/text-utils.js";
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

/** @provenance cap Most matches a plain `pattern` call returns. */
const PLAIN_MATCH_CAP = 500;
/** @provenance cap Most matches read for a paged (`offset`) pattern listing. */
const LISTING_MATCH_CAP = 5000;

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

/** `workspace_glob`: file paths by pattern, cut and failures reported. */
async function globTool(
  args: DiscoveryArgs,
  deps: WorkspaceReadToolDeps,
  workspaceRoot: string,
  extraRoots: string[]
): Promise<string> {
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
        ...(page.nextOffset !== undefined ? { nextOffset: page.nextOffset } : {})
      }
    );
  }
  const logical = [...new Set(matches.map((match) => `${prefix}${match.replace(/\\/g, "/")}`))];
  return [logical.join("\n"), ...globGapNotes(globbed, matches.length)].join("\n");
}

/** `workspace_search`: text files through ripgrep, documents through the document plane. */
async function searchTool(
  args: DiscoveryArgs,
  deps: WorkspaceReadToolDeps,
  workspaceRoot: string,
  extraRoots: string[]
): Promise<string> {
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query) throw new Error("workspace_search requires query");
  const logicalScope = typeof args.path === "string" ? args.path : ".";
  const scope = mapReadPath(logicalScope, deps.workingFolder, workspaceRoot);
  const searchRoot = validateSandbox(workspaceRoot, scope, extraRoots);
  const rootExists = await stat(searchRoot).then(
    () => true,
    () => false
  );
  if (!rootExists) {
    return withToolResultChrome("failure", `(search error: path does not exist: ${logicalScope})`);
  }
  const maxMatches =
    typeof args.max_matches === "number" ? Math.max(1, Math.min(200, args.max_matches)) : 60;
  const mode = args.output_mode;
  // Business folders keep build/ dist/ coverage/ — only code roots skip them.
  const ignoreProfile = isInsideGrant(searchRoot, deps) ? "folder" : "code";
  const include = asStringArray(args.include, 20);
  const exclude = asStringArray(args.exclude, 20);
  const bases = globBases(deps, workspaceRoot);
  const documentGlobs = (globs: string[]) => rebaseGlobsToScope(globs, searchRoot, bases);
  const textOutput = await rgSearch(searchRoot, query, {
    maxMatches,
    ignoreProfile,
    // Documents are searched through the document plane below — never as raw bytes here.
    ownedElsewhere: [SEARCHABLE_DOCUMENT_GLOB],
    ...(mode === "files" || mode === "count" || mode === "content" ? { mode } : {}),
    ...(args.regex === true ? { regex: true } : {}),
    ...(args.case_sensitive === true ? { caseSensitive: true } : {}),
    ...(typeof args.context_lines === "number"
      ? { contextLines: Math.max(0, Math.min(10, args.context_lines)) }
      : {}),
    globBases: bases,
    ...(include.length > 0 ? { include } : {}),
    ...(exclude.length > 0 ? { exclude } : {})
  });
  // A failed search is its own result: the document plane would only repeat
  // the failure, and hints or the "no exact match" note would dress it as an
  // empty one.
  const failure = searchErrorLine(textOutput);
  // Office/PDF content is invisible to ripgrep: search the document plane too.
  const textMatches = countSearchMatchLines(textOutput) ?? 0;
  const documentResult =
    failure || mode === "count" || textMatches >= maxMatches
      ? null
      : await searchDocuments(searchRoot, {
          query,
          maxMatches: maxMatches - textMatches,
          ignoreProfile,
          ...(args.regex === true ? { regex: true } : {}),
          ...(args.case_sensitive === true ? { caseSensitive: true } : {}),
          ...(include.length > 0 ? { include: documentGlobs(include) } : {}),
          ...(exclude.length > 0 ? { exclude: documentGlobs(exclude) } : {}),
          displayPath: (abs) => documentDisplayPath(abs, deps)
        });
  const documentSection = documentResult ? formatDocumentSearchSection(documentResult) : "";
  const documentsToShow = (documentResult?.hits.length ?? 0) + (documentResult?.skipped ?? 0) > 0;
  const searchOutput = !documentSection
    ? textOutput
    : textOutput === "(no matches)" && documentsToShow
      ? documentSection
      : `${textOutput}\n\n${documentSection}`;

  // Symbol queries get their definition sites lifted above the call sites —
  // a grep alone buries them under every reference.
  const hinted =
    args.regex !== true && !failure
      ? withDefinitionHints(searchOutput, buildDefinitionHints(workspaceRoot, query))
      : searchOutput;
  return finishSearchResult({
    hinted,
    failure,
    query,
    maxMatches,
    ...(include.length + exclude.length > 0
      ? { globNote: globNote("include/exclude", [...include, ...exclude.map((g) => `!${g}`)]) }
      : {}),
    meaningSearchHint:
      deps.meaningSearchTool && isInsideGrant(searchRoot, deps)
        ? meaningSearchCallShape(deps.meaningSearchTool)
        : undefined,
    ...(documentResult?.sources.length
      ? {
          sources: documentResult.sources.map((hit) =>
            documentSource(hit.absPath, hit.anchor, hit.text)
          )
        }
      : {})
  });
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
  if (name === "workspace_glob") return globTool(args, deps, workspaceRoot, extraRoots);
  if (name === "workspace_search") return searchTool(args, deps, workspaceRoot, extraRoots);

  throw new Error(`Unsupported discovery tool: ${String(name)}`);
}

/** Directories a glob may be relative to besides the scope itself. */
function globBases(deps: WorkspaceReadToolDeps, workspaceRoot: string): string[] {
  return [workspaceRoot, ...(deps.workingFolder ? [deps.workingFolder] : [])];
}

function globNote(label: string, globs: string[]): string {
  return `[no match for ${label} ${globs.join(", ")} — globs are relative to path or to the workspace root]`;
}

function byNameThenPath(a: string, b: string): number {
  return path.basename(a).localeCompare(path.basename(b)) || a.localeCompare(b);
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
  if (globbed.incomplete) notes.push(`[search incomplete: ${globbed.incomplete}]`);
  return notes;
}

interface SearchResultParts {
  hinted: string;
  /** The error line when the text search itself failed. */
  failure: string | undefined;
  query: string;
  maxMatches: number;
  /** Call shape of the meaning search offered for an empty result in a granted folder. */
  meaningSearchHint: string | undefined;
  sources?: ReturnType<typeof documentSource>[];
  /** Names the globs of an empty result, so an over-narrow filter is not mistaken for absence. */
  globNote?: string;
}

/** The GUI summary line and the catalog phrase behind it. */
function summaryChannel(summary: DisplayPhrase): {
  displaySummary: string;
  displayPhrase: DisplayPhrase;
} {
  return { displaySummary: renderBasePhrase(summary), displayPhrase: summary };
}

/**
 * Model body + GUI summary of a workspace_search. The index search bridges
 * topics and languages, so an empty result points at it. Hits are counted
 * BEFORE any harness note is appended: a note is guidance, never a hit.
 */
function finishSearchResult(parts: SearchResultParts): string {
  const { hinted, failure, query, maxMatches } = parts;
  const shownQuery = truncateWithin(query, 48);
  const sources = parts.sources ? { sources: parts.sources } : {};
  if (failure) {
    return attachDualChannelTrailer(withToolResultChrome("failure", hinted), {
      ...summaryChannel(phrase("result.search.failed", { query: shownQuery })),
      displayActions: [failure],
      ...sources
    });
  }
  const matchCount = countSearchMatchLines(hinted) ?? 0;
  const meaningNote =
    parts.meaningSearchHint && matchCount === 0
      ? `\n[No exact match — the words may not appear literally. For a topic, synonyms or another language (a German question over English files) use ${parts.meaningSearchHint}.]`
      : "";
  const globNote = parts.globNote && matchCount === 0 ? `\n${parts.globNote}` : "";
  const body = `${hinted}${meaningNote}${globNote}`;
  const actionLines =
    matchCount === 0
      ? ["(no matches)"]
      : hinted
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line.length > 0 && line !== "(no matches)")
          .slice(0, 8);
  const matchHint =
    matchCount === 0
      ? phrase("result.search.no_matches")
      : matchCount >= maxMatches
        ? phrase("result.search.at_least", { count: matchCount })
        : phrase("result.search.hits", { count: matchCount });
  // Dual-channel template: short GUI summary + expand actions; the model
  // still receives the full search body without the trailer.
  return attachDualChannelTrailer(body, {
    ...summaryChannel(phrase("result.search.summary", { hint: matchHint, query: shownQuery })),
    displayActions: actionLines,
    ...sources
  });
}

/** `workspace_navigate mode=knowledge` → its call shape; a plain tool takes `{"query": …}`. */
export function meaningSearchCallShape(mention: string): string {
  const frontdoor = /^(\S+) mode=(\S+)$/.exec(mention);
  return frontdoor
    ? `${frontdoor[1]} {"mode": "${frontdoor[2]}", "query": …}`
    : `${mention} {"query": …}`;
}
