/**
 * workspace_find_references — language-server definition + reference sites.
 *
 * Read-only, so it declares no entry in `tool-effects.ts` and needs no
 * checkpoint. The value it adds over `workspace_search` is binding resolution:
 * grep cannot tell two same-named methods apart, a language server can.
 *
 * When no server owns the file the tool fails LOUDLY with the fallback named.
 * Returning an empty result would read as "this symbol has no callers" and is
 * the more expensive lie — the model would delete live code.
 */

import path from "node:path";
import { existsSync } from "node:fs";
import { isViaNavigateFrontdoor, navigationToolMention } from "../../tool-selectors.js";
import { astGrepSearch, formatAstGrepMatches } from "../../ast-grep.js";
import { resolveSymbolSites } from "../../../navigation/resolve-symbol-sites.js";
import { buildScipIndex } from "../../../scip/scip-indexer.js";
import { scipIndexStatus } from "../../../scip/scip-index.js";
import { asStringArray, pickStringArg } from "../../../utils/tool-arg-utils.js";
import {
  PATTERN_SHAPE_CODE,
  classifyStructuralPattern,
  formatStructuralPatternRejection
} from "../../structural-pattern-craft.js";
import {
  resolveWorkspaceToolAbsPath,
  toWorkspaceRelativePath
} from "../../../workspace/workspace-path-resolve.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

const LSP_NAV_TOOL_NAMES = new Set([
  "workspace_find_references",
  "workspace_search_structural",
  "scip_index_workspace"
]);

export interface LspNavToolDeps {
  workspaceRoot: string;
}

/** Structural (AST-pattern) search over the workspace. */
async function searchStructural(
  args: Record<string, unknown>,
  deps: LspNavToolDeps
): Promise<string> {
  const pattern = pickStringArg(args, ["pattern", "query"]);
  if (!pattern) {
    return JSON.stringify({
      success: false,
      error: "workspace_search_structural requires `pattern`"
    });
  }
  const craftKind = classifyStructuralPattern(pattern);
  if (craftKind !== "ok") {
    return JSON.stringify({
      success: false,
      error_code: PATTERN_SHAPE_CODE,
      pattern,
      error: formatStructuralPatternRejection(
        pattern,
        craftKind,
        navigationToolMention("structural", { viaFrontdoor: isViaNavigateFrontdoor(args) })
      ),
      fallback: `Use workspace_search for paths/literals, or ${navigationToolMention("knowledge", {
        viaFrontdoor: isViaNavigateFrontdoor(args)
      })} for concepts.`
    });
  }
  const relScope = pickStringArg(args, ["path"]);
  const searchRoot = relScope
    ? resolveWorkspaceToolAbsPath(relScope, deps.workspaceRoot)
    : deps.workspaceRoot;
  const include = asStringArray(args.include, 20);
  const maxResults =
    typeof args.maxResults === "number"
      ? Math.max(1, Math.min(200, Math.floor(args.maxResults)))
      : 60;

  const result = await astGrepSearch(searchRoot, pattern, {
    lang: pickStringArg(args, ["lang", "language"]),
    ...(include.length > 0 ? { include } : {}),
    maxMatches: maxResults
  });
  if (!result.ok) {
    return JSON.stringify({
      success: false,
      pattern,
      error: result.error,
      fallback: "Use workspace_search for a text search instead."
    });
  }
  if (result.matches.length === 0) {
    return JSON.stringify({
      success: true,
      pattern,
      match_count: 0,
      matches: "(no structural matches)",
      // An empty structural result usually means the pattern did not describe
      // the shape, not that the code is absent — say so rather than let it
      // read as proof.
      note: "No node matched this shape. Check the pattern parses as real code in this language, or fall back to workspace_search."
    });
  }
  return JSON.stringify({
    success: true,
    pattern,
    match_count: result.matches.length,
    ...(result.truncated ? { truncated: true } : {}),
    matches: formatAstGrepMatches(result.matches)
  });
}

/** Build or refresh the SCIP code index of the workspace. */
async function indexWorkspaceScip(
  args: Record<string, unknown>,
  deps: LspNavToolDeps
): Promise<string> {
  // The bundled indexer is scip-typescript: other languages would only waste
  // a long run and come back empty.
  if (
    !["tsconfig.json", "jsconfig.json", "package.json"].some((marker) =>
      existsSync(path.join(deps.workspaceRoot, marker))
    )
  ) {
    return JSON.stringify({
      success: false,
      error:
        "SCIP indexing supports TypeScript/JavaScript projects only (no tsconfig.json, jsconfig.json or package.json here).",
      fallback: "Reference lookups use the language server for this project."
    });
  }
  const result = await buildScipIndex({ workspaceRoot: deps.workspaceRoot });
  if (!result.success) {
    return JSON.stringify({
      success: false,
      error: result.error,
      ...(result.stderrTail ? { details: result.stderrTail } : {}),
      fallback:
        "Reference lookups still work through the language server; they are just slower on the first call."
    });
  }
  const status = await scipIndexStatus(deps.workspaceRoot);
  return JSON.stringify({
    success: true,
    indexed_files: status.documentCount,
    duration_ms: result.durationMs,
    note: "Reference lookups now answer from this index — no language-server warm-up."
  });
}

type SymbolSites = NonNullable<Awaited<ReturnType<typeof resolveSymbolSites>>>;

/** The sites as the model reads them, with whatever makes the list partial or dated said beside it. */
function symbolSitesResult(
  sites: SymbolSites,
  symbol: string,
  preferredRelPath: string | undefined
): string {
  return JSON.stringify({
    success: true,
    symbol: sites.symbol,
    source: sites.source,
    seed_path: sites.seedPath,
    definitions: sites.definitions,
    references: sites.references,
    definition_count: sites.definitionCount,
    reference_count: sites.referenceCount,
    ...(sites.truncated ? { truncated: true } : {}),
    // Each source has one way of being wrong, and both are invisible in the
    // result itself: a cold server under-reports, a SCIP index reports the
    // commit it was built from. Name whichever applies rather than let the
    // model act on a partial or dated list.
    ...(sites.complete
      ? {}
      : {
          complete: false,
          warning:
            "The language server was still loading the project, so this list is INCOMPLETE. Do not conclude the symbol is unused. Re-run this tool, or confirm with workspace_search, before deleting or changing a signature."
        }),
    ...(sites.source === "scip" && sites.indexedAt !== undefined
      ? {
          indexed_at: new Date(sites.indexedAt).toISOString(),
          ...(sites.staleFiles?.length
            ? {
                stale_files: sites.staleFiles,
                warning: `These files changed after the SCIP index was built and no language server could answer live: ${sites.staleFiles.join(", ")}. Lines there may have moved — read the file before editing.`
              }
            : isStale(sites.indexedAt)
              ? {
                  warning: `This answer comes from a SCIP index built ${describeAge(sites.indexedAt)} ago and does not include edits made since — read the file before editing if the code changed.`
                }
              : {})
        }
      : {}),
    ...(preferredRelPath && sites.seedPath !== preferredRelPath
      ? {
          note: `'${symbol}' was not indexed in ${preferredRelPath}; resolved from ${sites.seedPath} instead.`
        }
      : {})
  });
}

/** `workspace_find_references`: definition and reference sites of one symbol. */
async function findReferences(
  args: Record<string, unknown>,
  deps: LspNavToolDeps
): Promise<string> {
  // Local models reach for `name`/`identifier` and `file` about as often as the
  // documented keys; accepting the synonyms costs nothing and saves a retry.
  const symbol = pickStringArg(args, ["symbol", "name", "identifier"]);
  if (!symbol) {
    return JSON.stringify({
      success: false,
      error: "workspace_find_references requires `symbol`"
    });
  }
  const preferredRelPathRaw = pickStringArg(args, ["path"]);
  const preferredRelPath = preferredRelPathRaw
    ? toWorkspaceRelativePath(preferredRelPathRaw, deps.workspaceRoot)
    : undefined;

  let sites: Awaited<ReturnType<typeof resolveSymbolSites>>;
  try {
    sites = await resolveSymbolSites({
      workspaceRoot: deps.workspaceRoot,
      symbol,
      preferredRelPath
    });
  } catch (err) {
    return JSON.stringify({
      success: false,
      symbol,
      error: unknownErrorMessage(err, "symbol resolution failed"),
      fallback: "Use workspace_search for a textual search instead."
    });
  }

  if (!sites) {
    return JSON.stringify({
      success: false,
      symbol,
      error:
        "Neither the SCIP index nor a language server resolved this symbol — either none is installed for this file type, or the symbol is not indexed.",
      fallback: `Use workspace_search for a textual search, or ${navigationToolMention(
        "knowledge",
        {
          viaFrontdoor: isViaNavigateFrontdoor(args)
        }
      )} for a semantic one. Do NOT treat this as 'no references exist'.`
    });
  }

  return symbolSitesResult(sites, symbol, preferredRelPath);
}

export async function handleLspNavigationTool(
  name: string,
  args: Record<string, unknown>,
  deps: LspNavToolDeps
): Promise<string | null> {
  if (!LSP_NAV_TOOL_NAMES.has(name)) return null;

  if (name === "workspace_search_structural") return searchStructural(args, deps);

  if (name === "scip_index_workspace") return indexWorkspaceScip(args, deps);

  return findReferences(args, deps);
}

/** An index older than this predates enough editing to be worth flagging. */
const SCIP_STALE_AFTER_MS = 60 * 60 * 1000; // @provenance design

function isStale(indexedAt: number): boolean {
  return Date.now() - indexedAt > SCIP_STALE_AFTER_MS;
}

function describeAge(indexedAt: number): string {
  const hours = Math.floor((Date.now() - indexedAt) / (60 * 60 * 1000));
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
