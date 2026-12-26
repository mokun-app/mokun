/** `workspace_search`: text files through ripgrep and documents through the document plane, shaped into one result. */

import { stat } from "node:fs/promises";
import { attachDualChannelTrailer } from "../../../agent/airlock/dual-channel.js";
import { phrase, renderBasePhrase } from "../../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import {
  countSearchMatchLines,
  searchErrorLine
} from "../../../agent/presentation/result-evidence.js";
import { withToolResultChrome } from "../../tool-result/tool-result-outcome.js";
import { rebaseGlobsToScope, rgSearch } from "../../ripgrep.js";
import { buildDefinitionHints, withDefinitionHints } from "../../search-definition-hints.js";
import { documentSource } from "../../document/citation-source.js";
import {
  formatDocumentSearchSection,
  searchDocuments
} from "../../workspace/workspace-document-search.js";
import { SEARCHABLE_DOCUMENT_GLOB } from "../../workspace/workspace-document-listing.js";
import { validateSandbox } from "../../../workspace/guards.js";
import { asStringArray } from "../../../utils/tool-arg-utils.js";
import type { WorkspaceReadToolDeps } from "./workspace-read-tool-handlers.js";
import { documentDisplayPath, isInsideGrant, mapReadPath } from "./workspace-read-paths.js";
import { truncateWithin } from "../../../utils/text-utils.js";
import { globBases, globNote } from "./workspace-glob-tool-handler.js";
import { resolveReadSandboxRoots } from "../../sandbox-roots.js";

/** The text files under the scope through ripgrep; documents belong to the document plane. */
function searchTextFiles(
  args: Record<string, unknown>,
  input: {
    query: string;
    searchRoot: string;
    maxMatches: number;
    ignoreProfile: "folder" | "code";
    include: string[];
    exclude: string[];
    bases: string[];
  }
) {
  const { query, searchRoot, maxMatches, ignoreProfile, include, exclude, bases } = input;
  const mode = args.output_mode;
  return rgSearch(searchRoot, query, {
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
}

/** What an empty result may point at: the globs that narrowed it and the meaning search. */
function emptyResultNotes(
  deps: WorkspaceReadToolDeps,
  searchRoot: string,
  include: string[],
  exclude: string[]
): Pick<SearchResultParts, "globNote" | "meaningSearchHint"> {
  return {
    ...(include.length + exclude.length > 0
      ? { globNote: globNote("include/exclude", [...include, ...exclude.map((g) => `!${g}`)]) }
      : {}),
    meaningSearchHint:
      deps.meaningSearchTool && isInsideGrant(searchRoot, deps)
        ? meaningSearchCallShape(deps.meaningSearchTool)
        : undefined
  };
}

/** The same search over Office and PDF content, with the call's globs rebased onto the scope. */
function searchDocumentPlane(
  args: Record<string, unknown>,
  deps: WorkspaceReadToolDeps,
  input: {
    query: string;
    searchRoot: string;
    maxMatches: number;
    ignoreProfile: "folder" | "code";
    include: string[];
    exclude: string[];
    bases: string[];
  }
) {
  const { query, searchRoot, maxMatches, ignoreProfile, include, exclude, bases } = input;
  const documentGlobs = (globs: string[]) => rebaseGlobsToScope(globs, searchRoot, bases);
  return searchDocuments(searchRoot, {
    query,
    maxMatches,
    ignoreProfile,
    ...(args.regex === true ? { regex: true } : {}),
    ...(args.case_sensitive === true ? { caseSensitive: true } : {}),
    ...(include.length > 0 ? { include: documentGlobs(include) } : {}),
    ...(exclude.length > 0 ? { exclude: documentGlobs(exclude) } : {}),
    displayPath: (abs) => documentDisplayPath(abs, deps)
  });
}

function pathExists(absPath: string): Promise<boolean> {
  return stat(absPath).then(
    () => true,
    () => false
  );
}

/** `workspace_search`: text files through ripgrep, documents through the document plane. */
export async function searchTool(
  args: Record<string, unknown>,
  deps: WorkspaceReadToolDeps,
  workspaceRoot: string
): Promise<string> {
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query) throw new Error("workspace_search requires query");
  const logicalScope = typeof args.path === "string" ? args.path : ".";
  const scope = mapReadPath(logicalScope, deps.workingFolder, workspaceRoot);
  const searchRoot = validateSandbox(workspaceRoot, scope, resolveReadSandboxRoots(deps));
  if (!(await pathExists(searchRoot))) {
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
  const textOutput = await searchTextFiles(args, {
    query,
    searchRoot,
    maxMatches,
    ignoreProfile,
    include,
    exclude,
    bases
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
      : await searchDocumentPlane(args, deps, {
          query,
          searchRoot,
          maxMatches: maxMatches - textMatches,
          ignoreProfile,
          include,
          exclude,
          bases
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
    ...emptyResultNotes(deps, searchRoot, include, exclude),
    ...(documentResult?.sources.length
      ? {
          sources: documentResult.sources.map((hit) =>
            documentSource(hit.absPath, hit.anchor, hit.text)
          )
        }
      : {})
  });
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
