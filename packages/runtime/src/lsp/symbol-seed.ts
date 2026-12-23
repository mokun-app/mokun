/**
 * Shared "symbol name → LSP cursor position" resolution.
 *
 * Every LSP position request (definition, references, rename) needs a concrete
 * file plus line/column, but the model only ever knows a symbol NAME. Resolving
 * that is the same three steps every time — pick a seed occurrence from the
 * tree-sitter symbol index, start the language server that owns the file, and
 * `didOpen` the document — so it lives here once instead of in each caller.
 *
 * The `didOpen` is not optional: servers answer `textDocument/definition` and
 * `textDocument/references` unreliably (rust-analyzer, pyright) or not at all
 * for documents they were never sent.
 */

import path from "node:path";

import { getIndexedSymbolsWhenScanned } from "../symbols/symbol-index.js";
import type { SymbolLocation } from "../symbols/types.js";
import type { LspClient } from "./client.js";
import { getLspClientForFile } from "./server-session.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { readDecodedText } from "../tools/workspace-write/text-file-codec.js";

/**
 * Occurrences scanned when a preferred file narrows the seed. The index is
 * iterated in insertion order, so the first entry is stable — callers that
 * pass no preference get the same seed a `limit: 1` lookup would return.
 */
const SEED_CANDIDATE_LIMIT = 50; // @provenance cap

export interface LspSymbolSeed {
  client: LspClient;
  absPath: string;
  /** Workspace-relative path of the file the position points into. */
  relPath: string;
  /** 1-based — the LSP client's position API converts to 0-based itself. */
  line: number;
  column: number;
}

/**
 * Prefer an occurrence in the file the caller named. Falls back to the first
 * candidate rather than failing: the caller reports the resolved path back, so
 * a mismatch is visible instead of silently answering about another file.
 */
function pickSeed(
  candidates: SymbolLocation[],
  workspaceRoot: string,
  preferredRelPath: string | undefined
): SymbolLocation | undefined {
  if (candidates.length === 0) return undefined;
  if (!preferredRelPath) return candidates[0];
  const normalized = path.normalize(preferredRelPath);
  const match = candidates.find(
    (candidate) => path.relative(workspaceRoot, candidate.path) === normalized
  );
  return match ?? candidates[0];
}

export async function resolveLspSymbolSeed(args: {
  workspaceRoot: string;
  symbol: string;
  /** Narrow the seed to this workspace-relative file when the symbol occurs in it. */
  preferredRelPath?: string | undefined;
  timeoutMs: number;
}): Promise<LspSymbolSeed | null> {
  const { workspaceRoot, symbol, preferredRelPath, timeoutMs } = args;

  const seed =
    pickSeed(
      await getIndexedSymbolsWhenScanned(workspaceRoot, symbol, "definition", SEED_CANDIDATE_LIMIT),
      workspaceRoot,
      preferredRelPath
    ) ??
    pickSeed(
      await getIndexedSymbolsWhenScanned(workspaceRoot, symbol, undefined, SEED_CANDIDATE_LIMIT),
      workspaceRoot,
      preferredRelPath
    );
  if (!seed) return null;

  const relPath = path.relative(workspaceRoot, seed.path);
  const client = getLspClientForFile(workspaceRoot, relPath);
  if (!client) return null;

  const absPath = path.resolve(workspaceRoot, relPath);
  let content: string;
  try {
    content = await readDecodedText(absPath);
  } catch (error) {
    // The index entry outlived the file: the symbol is no longer there.
    noteSuppressedError("symbol-seed.resolveLspSymbolSeed.read", error, "probe");
    return null;
  }
  try {
    await client.openDocument(absPath, content, timeoutMs);
  } catch (error) {
    noteSuppressedError("symbol-seed.resolveLspSymbolSeed", error, "probe");
    // A detected server that cannot start (typescript-language-server with no
    // TypeScript to load, a crashing binary) is no server: callers report
    // "no language server" instead of failing the whole tool call.
    return null;
  }

  return {
    client,
    absPath,
    relPath,
    line: seed.startLine + 1,
    column: seed.startColumn + 1
  };
}
