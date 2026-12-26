/**
 * SCIP navigation index.
 *
 * A precomputed cross-file binding index, read straight off disk. It answers
 * the same question `workspace_find_references` asks a language server —
 * "where is this symbol defined, and who references it" — with one difference
 * that matters more than speed: **it is never cold**.
 *
 * A language server that is still loading the project answers a references
 * request with the declaration alone, which is indistinguishable from "nothing
 * calls this" — the one wrong answer that makes an agent delete live code
 * (see `lsp/navigation.ts`, which pays a settle backoff to work around it).
 * A SCIP index has no warm-up state: it is either present and complete for the
 * commit it was built from, or absent. Staleness is visible and reportable;
 * coldness is not.
 */

import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import {
  normalizeRange,
  parseScipIndex,
  SCIP_ROLE_DEFINITION,
  SCIP_ROLE_IMPORT,
  scipSymbolName,
  type ScipIndex
} from "./scip-proto.js";
import { splitQualifiedSymbol } from "../symbols/qualified-symbol.js";
import { escapeRegExp } from "../utils/literal-string.js";
import { LruMap } from "../utils/lru-map.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Where `scip_index_workspace` writes the index. */
export const SCIP_INDEX_RELATIVE_PATH = path.join(".mokun", "index.scip");

export interface ScipSite {
  /** Workspace-relative path. */
  path: string;
  /** 1-based, matching the LSP navigation contract. */
  line: number;
  column: number;
}

export interface ScipSymbolSites {
  symbol: string;
  definitions: ScipSite[];
  references: ScipSite[];
  /** Index build time, so a caller can tell the model how stale this is. */
  indexedAt: number;
}

interface LoadedScipIndex {
  /** Symbol name → SCIP symbol strings that end in it. */
  byName: Map<string, Set<string>>;
  /** SCIP symbol string → its occurrence sites. */
  sites: Map<string, { definitions: ScipSite[]; references: ScipSite[] }>;
  indexedAt: number;
  documentCount: number;
}

/**
 * Parsed indexes kept in memory (a multi-megabyte lookup each): the runtime's
 * project plus the session worktrees consulted since. A dropped root
 * re-parses its file at the next lookup.
 * @provenance cap
 */
export const MAX_RESIDENT_SCIP_INDEXES = 4;

const cache = new LruMap<string, { mtimeMs: number; index: LoadedScipIndex }>(
  MAX_RESIDENT_SCIP_INDEXES
);
/** The parse a cache miss started, so concurrent callers of one root share it. */
const loading = new Map<string, { mtimeMs: number; load: Promise<LoadedScipIndex | null> }>();

export function scipIndexPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, SCIP_INDEX_RELATIVE_PATH);
}

export async function isScipIndexAvailable(workspaceRoot: string): Promise<boolean> {
  try {
    return (await stat(scipIndexPath(workspaceRoot))).isFile();
  } catch (error) {
    noteSuppressedError("scip-index.isScipIndexAvailable", error, "probe");
    return false;
  }
}

/**
 * Load and index `index.scip`, memoized on the file's mtime.
 *
 * Re-parsing a multi-megabyte index per lookup would give back the latency the
 * whole approach exists to avoid, and the mtime key means a rebuild is picked
 * up without anyone having to invalidate anything.
 */
async function loadScipIndex(workspaceRoot: string): Promise<LoadedScipIndex | null> {
  const indexPath = scipIndexPath(workspaceRoot);
  let mtimeMs: number;
  try {
    mtimeMs = (await stat(indexPath)).mtimeMs;
  } catch {
    cache.delete(workspaceRoot);
    return null;
  }

  const cached = cache.get(workspaceRoot);
  if (cached && cached.mtimeMs === mtimeMs) return cached.index;

  const inFlight = loading.get(workspaceRoot);
  if (inFlight && inFlight.mtimeMs === mtimeMs) return inFlight.load;
  const load = parseAndCache(workspaceRoot, indexPath, mtimeMs).finally(() => {
    if (loading.get(workspaceRoot)?.load === load) loading.delete(workspaceRoot);
  });
  loading.set(workspaceRoot, { mtimeMs, load });
  return load;
}

async function parseAndCache(
  workspaceRoot: string,
  indexPath: string,
  mtimeMs: number
): Promise<LoadedScipIndex | null> {
  let parsed: ScipIndex;
  try {
    parsed = parseScipIndex(await readFile(indexPath));
  } catch {
    // A truncated or foreign-format index must degrade to "no SCIP", never
    // to a partial answer that reads like a complete one.
    cache.delete(workspaceRoot);
    return null;
  }

  const index = buildLookup(parsed, mtimeMs);
  cache.set(workspaceRoot, { mtimeMs, index });
  return index;
}

function buildLookup(parsed: ScipIndex, indexedAt: number): LoadedScipIndex {
  const byName = new Map<string, Set<string>>();
  const sites = new Map<string, { definitions: ScipSite[]; references: ScipSite[] }>();

  for (const doc of parsed.documents) {
    const relPath = doc.relativePath.replace(/\\/g, "/");
    for (const occurrence of doc.occurrences) {
      const symbol = occurrence.symbol;
      if (!symbol || symbol.startsWith("local ")) continue;

      const name = scipSymbolName(symbol);
      if (name) {
        let names = byName.get(name);
        if (!names) byName.set(name, (names = new Set()));
        names.add(symbol);
      }

      let entry = sites.get(symbol);
      if (!entry) sites.set(symbol, (entry = { definitions: [], references: [] }));

      const [startLine, startChar] = normalizeRange(occurrence.range);
      const site: ScipSite = { path: relPath, line: startLine + 1, column: startChar + 1 };
      // An import binding is a reference, not a second definition — counting it
      // as one would make every re-export look like a redeclaration.
      const isDefinition =
        (occurrence.symbolRoles & SCIP_ROLE_DEFINITION) !== 0 &&
        (occurrence.symbolRoles & SCIP_ROLE_IMPORT) === 0;
      (isDefinition ? entry.definitions : entry.references).push(site);
    }
  }

  return { byName, sites, indexedAt, documentCount: parsed.documents.length };
}

function symbolHasOwner(symbol: string, owner: string): boolean {
  const descriptors = symbol.slice(symbol.lastIndexOf("`") + 1);
  return new RegExp(`(?:^|[/#.])${escapeRegExp(owner)}[#./]`).test(descriptors);
}

function dedupe(sites: ScipSite[]): ScipSite[] {
  const seen = new Set<string>();
  const out: ScipSite[] = [];
  for (const site of sites) {
    const key = `${site.path}:${site.line}:${site.column}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(site);
  }
  return out;
}

/**
 * Resolve a symbol NAME to its definition and reference sites.
 *
 * The model addresses symbols by name, so a name that binds to several distinct
 * SCIP symbols (an overload, a same-named method on two classes) resolves to
 * all of them. `preferredRelPath` breaks the tie toward the file the model is
 * looking at, mirroring how `lsp/symbol-seed.ts` seeds a position.
 */
export async function findScipSymbolSites(options: {
  workspaceRoot: string;
  symbol: string;
  preferredRelPath?: string | undefined;
  maxHits?: number;
}): Promise<ScipSymbolSites | null> {
  const index = await loadScipIndex(options.workspaceRoot);
  if (!index) return null;

  const { leaf, owner } = splitQualifiedSymbol(options.symbol);
  const candidates = index.byName.get(leaf);
  if (!candidates || candidates.size === 0) return null;

  const preferred = options.preferredRelPath?.replace(/\\/g, "/");
  let selected = [...candidates];
  // A SCIP symbol string names its owner (`…/Owner#member().`), so a qualified
  // name narrows to that owner's member; no such member is no match.
  if (owner !== undefined) {
    selected = selected.filter((symbol) => symbolHasOwner(symbol, owner));
    if (selected.length === 0) return null;
  }
  if (preferred && selected.length > 1) {
    const inPreferred = selected.filter((symbol) =>
      index.sites.get(symbol)?.definitions.some((site) => site.path === preferred)
    );
    if (inPreferred.length > 0) selected = inPreferred;
  }

  const definitions: ScipSite[] = [];
  const references: ScipSite[] = [];
  for (const symbol of selected) {
    const entry = index.sites.get(symbol);
    if (!entry) continue;
    definitions.push(...entry.definitions);
    references.push(...entry.references);
  }

  if (definitions.length === 0 && references.length === 0) return null;
  return {
    symbol: options.symbol,
    definitions: dedupe(definitions),
    references: dedupe(references),
    indexedAt: index.indexedAt
  };
}

export async function scipIndexStatus(
  workspaceRoot: string
): Promise<{ available: boolean; indexedAt: number | null; documentCount: number }> {
  const index = await loadScipIndex(workspaceRoot);
  if (!index) return { available: false, indexedAt: null, documentCount: 0 };
  return { available: true, indexedAt: index.indexedAt, documentCount: index.documentCount };
}

/** Test seam — the mtime cache otherwise survives a rewritten fixture. */
export function clearScipIndexCache(): void {
  cache.clear();
  loading.clear();
}
