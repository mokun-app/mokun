/**
 * The single entry point for "where is this symbol defined, and who uses it".
 *
 * Two resolvers can answer, and the order is not a preference — it follows from
 * how each one fails:
 *
 * - **SCIP** is a precomputed binding index. It is either present and complete
 *   for the commit it was built from, or absent. Its failure mode is staleness,
 *   which is measurable and can be reported to the model.
 * - **A language server** is authoritative on the live working tree, but during
 *   project load it answers a references request with the declaration alone —
 *   indistinguishable from "nothing calls this". `lsp/navigation.ts` pays a
 *   settle backoff to detect that, costing seconds per lookup.
 *
 * So SCIP goes first when it exists: no cold-start window, no backoff, and a
 * miss falls through to the server rather than being reported as an empty
 * result. Neither resolver is allowed to return "no references" from a state
 * that merely means "not ready" — that is the answer that makes an agent delete
 * live code.
 */

import { stat } from "node:fs/promises";
import path from "node:path";

import { findSymbolSites, MAX_NAVIGATION_HITS } from "../lsp/navigation.js";
import { findScipSymbolSites } from "../scip/scip-index.js";

export interface ResolvedSymbolSite {
  path: string;
  line: number;
  column: number;
}

export interface ResolvedSymbolSites {
  symbol: string;
  source: "scip" | "lsp";
  /** File the position was seeded from (LSP); the definition file for SCIP. */
  seedPath: string;
  definitions: ResolvedSymbolSite[];
  references: ResolvedSymbolSite[];
  definitionCount: number;
  referenceCount: number;
  truncated: boolean;
  /** False only when a language server answered before it finished loading. */
  complete: boolean;
  /** SCIP build time — lets the caller say how old the answer is. */
  indexedAt?: number;
  /** SCIP answered although a file it cites changed after the index was built. */
  staleFiles?: string[];
}

/**
 * Files the SCIP answer cites (and the file the caller named) that changed
 * after the index was built — the answer may no longer match them.
 */
async function filesChangedSince(
  workspaceRoot: string,
  relPaths: readonly string[],
  indexedAt: number
): Promise<string[]> {
  const changed: string[] = [];
  for (const rel of [...new Set(relPaths)].slice(0, 64)) {
    try {
      const info = await stat(path.resolve(workspaceRoot, rel));
      if (info.mtimeMs > indexedAt) changed.push(rel);
    } catch {
      changed.push(rel); // deleted or moved since the index — stale by definition
    }
  }
  return changed;
}

export async function resolveSymbolSites(options: {
  workspaceRoot: string;
  symbol: string;
  preferredRelPath?: string | undefined;
  /** Escape hatch for callers that need live working-tree truth. */
  preferLanguageServer?: boolean;
}): Promise<ResolvedSymbolSites | null> {
  if (!options.preferLanguageServer) {
    const scip = await findScipSymbolSites({
      workspaceRoot: options.workspaceRoot,
      symbol: options.symbol,
      preferredRelPath: options.preferredRelPath
    });
    if (scip) {
      const cited = [
        ...scip.definitions.map((site) => site.path),
        ...scip.references.map((site) => site.path),
        ...(options.preferredRelPath ? [options.preferredRelPath] : [])
      ];
      const staleFiles =
        scip.indexedAt !== undefined
          ? await filesChangedSince(options.workspaceRoot, cited, scip.indexedAt)
          : [];
      if (staleFiles.length > 0) {
        // The working tree moved past the index for files this answer cites:
        // the live language server is authoritative there when it can answer.
        const live = await resolveFromLanguageServer(options);
        if (live) return live;
      }
      const definitions = scip.definitions.slice(0, MAX_NAVIGATION_HITS);
      const references = scip.references.slice(0, MAX_NAVIGATION_HITS);
      return {
        symbol: scip.symbol,
        source: "scip",
        seedPath: definitions[0]?.path ?? references[0]?.path ?? "",
        definitions,
        references,
        definitionCount: scip.definitions.length,
        referenceCount: scip.references.length,
        truncated:
          scip.definitions.length > definitions.length ||
          scip.references.length > references.length,
        complete: true,
        indexedAt: scip.indexedAt,
        ...(staleFiles.length > 0 ? { staleFiles: staleFiles.slice(0, 8) } : {})
      };
    }
  }

  return resolveFromLanguageServer(options);
}

async function resolveFromLanguageServer(options: {
  workspaceRoot: string;
  symbol: string;
  preferredRelPath?: string | undefined;
}): Promise<ResolvedSymbolSites | null> {
  const lsp = await findSymbolSites({
    workspaceRoot: options.workspaceRoot,
    symbol: options.symbol,
    preferredRelPath: options.preferredRelPath
  });
  if (!lsp) return null;

  return {
    symbol: lsp.symbol,
    source: "lsp",
    seedPath: lsp.seedPath,
    definitions: lsp.definitions,
    references: lsp.references,
    definitionCount: lsp.definitionCount,
    referenceCount: lsp.referenceCount,
    truncated: lsp.truncated,
    complete: lsp.serverWarm
  };
}
