/**
 * LSP navigation — definition and reference sites for a named symbol.
 *
 * The model addresses symbols by NAME, never by cursor offset, so this layer
 * takes `symbol` (+ optionally the file it appears in) and leaves the
 * position resolution to `symbol-seed.ts`, which `rename.ts` shares.
 *
 * Why this exists next to `workspace_search`: grep matches text, a language
 * server matches BINDINGS. Same-named methods on different classes, re-exports,
 * shadowed locals, and call sites that never spell the symbol literally are
 * exactly the cases where a grep-driven edit misses a caller or rewrites the
 * wrong one.
 */

import path from "node:path";

import { splitQualifiedSymbol } from "../symbols/qualified-symbol.js";
import { LSP_REQUEST_PRIOR_MS } from "./jsonrpc-stdio.js";
import { getLspClientForFile } from "./server-session.js";
import { resolveLspSymbolSeed, type LspSymbolSeed } from "./symbol-seed.js";
import type { LspLocation } from "../contracts/lsp-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { escapeRegExp } from "../utils/literal-string.js";
import { truncate } from "../utils/text-utils.js";
import { readDecodedText } from "../utils/text-file-codec.js";

/**
 * Backoff for a server that is still loading the project.
 *
 * Measured against typescript-language-server on this repo: the first
 * `textDocument/references` after `didOpen` answers in ~220 ms with ONLY the
 * declaration, and the complete 13-location answer arrives a few seconds later.
 * A single-shot request therefore reports "nothing calls this" for a symbol
 * with live callers — the one wrong answer that makes an agent delete working
 * code. The server counts as warm once it reports no work in progress and two
 * answers in a row agree; these delays are what a still-loading server costs.
 */
const SETTLE_BACKOFF_MS = [600, 1_200, 2_400] as const;

/**
 * Location cap. A reference list is one line per hit and the model only needs
 * enough to plan an edit — an unbounded list on a popular helper would crowd
 * out the file contents it has to read next. Totals are reported separately so
 * truncation is visible rather than silent.
 * @provenance cap
 */
export const MAX_NAVIGATION_HITS = 60;

export interface SymbolSiteHit {
  /** Workspace-relative path. */
  path: string;
  line: number;
  column: number;
}

export interface SymbolSitesResult {
  symbol: string;
  /** File the position was seeded from — may differ from a requested path. */
  seedPath: string;
  definitions: SymbolSiteHit[];
  references: SymbolSiteHit[];
  definitionCount: number;
  referenceCount: number;
  truncated: boolean;
  /**
   * False when the server still looked mid-project-load after the backoff.
   * The caller must then present the list as incomplete — an empty or
   * seed-file-only answer from a cold server is indistinguishable from a
   * genuinely unused symbol, and the two have opposite consequences.
   */
  serverWarm: boolean;
}

function toHits(workspaceRoot: string, locations: LspLocation[]): SymbolSiteHit[] {
  const seen = new Set<string>();
  const hits: SymbolSiteHit[] = [];
  for (const location of locations) {
    const rel = path.relative(workspaceRoot, location.filePath) || location.filePath;
    const key = `${rel}:${location.line}:${location.column}`;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({ path: rel, line: location.line, column: location.column });
  }
  return hits;
}

interface SiteAnswer {
  definitions: LspLocation[];
  references: LspLocation[];
}

function answerKey(answer: SiteAnswer): string {
  const keys = (locations: LspLocation[]): string =>
    locations
      .map((location) => `${location.filePath}:${location.line}:${location.column}`)
      .sort()
      .join("|");
  return `${keys(answer.definitions)}#${keys(answer.references)}`;
}

/**
 * Ask until the server's answer is stable. Warmth is judged from the server
 * alone — no work-done progress in flight and two consecutive answers equal, once
 * per run of the server (`settled`) —
 * never from another index: a text index legitimately lists more files than the
 * bindings a server returns for a common name.
 */
export async function settleSiteAnswers(
  ask: () => Promise<SiteAnswer>,
  server: { readonly isBusy: boolean; settled: boolean } = { isBusy: false, settled: false },
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
): Promise<SiteAnswer & { settled: boolean }> {
  let previous: string | null = null;
  for (let attempt = 0; ; attempt++) {
    const answer = await ask();
    // A server that proved stable once is trusted until it reports new work.
    if (attempt === 0 && server.settled && !server.isBusy) return { ...answer, settled: true };
    const key = answerKey(answer);
    if (key === previous && !server.isBusy) {
      server.settled = true;
      return { ...answer, settled: true };
    }
    previous = key;
    const backoff = SETTLE_BACKOFF_MS[attempt];
    if (backoff === undefined) return { ...answer, settled: false };
    await wait(backoff);
  }
}

/**
 * Resolve definition + reference sites. Returns `null` when no language server
 * owns the file or the symbol is not in the index — the caller decides what to
 * tell the model, so this layer never invents a "no results" answer that a
 * missing server produced.
 */
export async function findSymbolSites(args: {
  workspaceRoot: string;
  symbol: string;
  preferredRelPath?: string | undefined;
  timeoutMs?: number;
}): Promise<SymbolSitesResult | null> {
  const timeoutMs = args.timeoutMs ?? LSP_REQUEST_PRIOR_MS;
  const seed = await resolveLspSymbolSeed({
    workspaceRoot: args.workspaceRoot,
    symbol: args.symbol,
    preferredRelPath: args.preferredRelPath,
    timeoutMs
  });
  if (!seed) return null;

  const settled = await settleSiteAnswers(async () => {
    const [definitions, references] = await Promise.all([
      seed.client.getDefinition(seed.absPath, seed.line, seed.column, timeoutMs),
      seed.client.getReferences(seed.absPath, seed.line, seed.column, timeoutMs)
    ]);
    return { definitions, references };
  }, seed.client);
  const definitionLocations = settled.definitions;
  const referenceLocations = settled.references;
  const serverWarm = settled.settled;

  const definitions = toHits(args.workspaceRoot, definitionLocations);
  // `getReferences` asks with includeDeclaration, so the definition sites come
  // back in both lists. Listing them once keeps the result readable.
  const definitionKeys = new Set(definitions.map((hit) => `${hit.path}:${hit.line}:${hit.column}`));
  const references = toHits(args.workspaceRoot, referenceLocations).filter(
    (hit) => !definitionKeys.has(`${hit.path}:${hit.line}:${hit.column}`)
  );

  return {
    symbol: args.symbol,
    seedPath: seed.relPath,
    definitions: definitions.slice(0, MAX_NAVIGATION_HITS),
    references: references.slice(0, MAX_NAVIGATION_HITS),
    definitionCount: definitions.length,
    referenceCount: references.length,
    truncated: definitions.length > MAX_NAVIGATION_HITS || references.length > MAX_NAVIGATION_HITS,
    serverWarm
  };
}

/** Hover text cap — a signature plus its doc comment, not a whole module's docs. */
export const MAX_HOVER_CHARS = 2_000;

export interface SymbolTypeResult {
  symbol: string;
  /** Workspace-relative file the position points into. */
  path: string;
  line: number;
  column: number;
  /** The server's hover: type / signature, then documentation. Empty when it had none. */
  hover: string;
  truncated: boolean;
}

export type SymbolTypeLookup =
  | { ok: true; result: SymbolTypeResult }
  | {
      ok: false;
      reason: "no_server" | "symbol_not_found" | "symbol_not_on_line" | "file_not_found";
    };

/** 1-based column of `name` as a whole identifier on `lineText`, or undefined. */
export function identifierColumn(lineText: string, name: string): number | undefined {
  const match = new RegExp(
    `(?<![\\p{L}\\p{N}_$])${escapeRegExp(name)}(?![\\p{L}\\p{N}_$])`,
    "u"
  ).exec(lineText);
  return match ? match.index + 1 : undefined;
}

/**
 * Seed at an explicit `path:line` — locals, parameters and expressions are not
 * in the symbol index, so the model names the line it is looking at and the
 * identifier on it. Models are unreliable at columns; the column is found here.
 */
async function seedAtLine(args: {
  workspaceRoot: string;
  relPath: string;
  line: number;
  name: string;
  timeoutMs: number;
}): Promise<LspSymbolSeed | "no_server" | "file_not_found" | "symbol_not_on_line"> {
  const client = getLspClientForFile(args.workspaceRoot, args.relPath);
  if (!client) return "no_server";
  const absPath = path.resolve(args.workspaceRoot, args.relPath);
  let content: string;
  try {
    content = await readDecodedText(absPath);
  } catch (error) {
    noteSuppressedError("navigation.seedAtLine.read", error, "probe");
    return "file_not_found";
  }
  const lineText = content.split(/\r?\n/)[args.line - 1];
  const column = lineText === undefined ? undefined : identifierColumn(lineText, args.name);
  if (column === undefined) return "symbol_not_on_line";
  try {
    await client.openDocument(absPath, content, args.timeoutMs);
  } catch (error) {
    noteSuppressedError("navigation.seedAtLine", error, "probe");
    // A detected server that cannot start (e.g. no TypeScript to load) is no server.
    return "no_server";
  }
  return { client, absPath, relPath: args.relPath, line: args.line, column };
}

/**
 * The language server's type / signature / documentation for a symbol
 * (`textDocument/hover`). Addressed by NAME like {@link findSymbolSites}; with
 * `path` + `line` it resolves the identifier on that line instead, which also
 * reaches locals and parameters the symbol index never lists.
 */
export async function describeSymbolType(args: {
  workspaceRoot: string;
  symbol: string;
  relPath?: string | undefined;
  line?: number | undefined;
  timeoutMs?: number;
}): Promise<SymbolTypeLookup> {
  const timeoutMs = args.timeoutMs ?? LSP_REQUEST_PRIOR_MS;
  // `AuthService.login` → the identifier the cursor must sit on is `login`.
  const name = splitQualifiedSymbol(args.symbol).leaf;
  let seed: LspSymbolSeed | null;
  if (args.relPath && args.line !== undefined) {
    const atLine = await seedAtLine({
      workspaceRoot: args.workspaceRoot,
      relPath: args.relPath,
      line: args.line,
      name,
      timeoutMs
    });
    if (typeof atLine === "string") return { ok: false, reason: atLine };
    seed = atLine;
  } else {
    seed = await resolveLspSymbolSeed({
      workspaceRoot: args.workspaceRoot,
      symbol: args.symbol,
      preferredRelPath: args.relPath,
      timeoutMs
    });
    if (!seed) {
      const owner = args.relPath ? getLspClientForFile(args.workspaceRoot, args.relPath) : null;
      return { ok: false, reason: args.relPath && !owner ? "no_server" : "symbol_not_found" };
    }
  }
  const hover = await seed.client.getHover(seed.absPath, seed.line, seed.column, timeoutMs);
  return {
    ok: true,
    result: {
      symbol: args.symbol,
      path: seed.relPath,
      line: seed.line,
      column: seed.column,
      hover: truncate(hover, MAX_HOVER_CHARS, ""),
      truncated: hover.length > MAX_HOVER_CHARS
    }
  };
}
