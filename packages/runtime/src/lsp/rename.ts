import path from "node:path";

import {
  commitFileRewrites,
  type FileRewriteOutcome,
  type SymbolEditHooks,
  type SymbolEditResult
} from "../symbols/symbol-edit.js";
import { refreshSymbolIndex } from "../symbols/symbol-index.js";
import { LSP_REQUEST_PRIOR_MS } from "./jsonrpc-stdio.js";
import { detectLineEnding, withLineEnding } from "../utils/text-file-codec.js";
import { resolveLspSymbolSeed } from "./symbol-seed.js";
import type { LspTextEdit } from "../contracts/lsp-types.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

/** @provenance cap */
const LISTED_OUTSIDE_FILES = 20;

export function groupEditsByFile(edits: LspTextEdit[]): Map<string, LspTextEdit[]> {
  const grouped = new Map<string, LspTextEdit[]>();
  for (const edit of edits) {
    const absPath = path.resolve(edit.filePath);
    if (!grouped.has(absPath)) grouped.set(absPath, []);
    grouped.get(absPath)!.push(edit);
  }
  return grouped;
}

export function applyEditsToContent(content: string, edits: LspTextEdit[]): string {
  const eol = detectLineEnding(content);
  const lines = content.split(/\r?\n/);
  const sorted = [...edits].sort((a, b) => {
    if (b.startLine !== a.startLine) return b.startLine - a.startLine;
    return b.startColumn - a.startColumn;
  });

  for (const edit of sorted) {
    const startLineIdx = edit.startLine - 1;
    const endLineIdx = edit.endLine - 1;
    const startLine = lines[startLineIdx] ?? "";
    const endLine = lines[endLineIdx] ?? "";
    const newText = withLineEnding(edit.newText, eol);

    if (startLineIdx === endLineIdx) {
      lines[startLineIdx] =
        startLine.slice(0, edit.startColumn - 1) + newText + endLine.slice(edit.endColumn - 1);
      continue;
    }

    const prefix = startLine.slice(0, edit.startColumn - 1) + newText;
    const suffix = endLine.slice(edit.endColumn - 1);
    lines.splice(startLineIdx, endLineIdx - startLineIdx + 1, prefix + suffix);
  }

  return lines.join(eol);
}

/**
 * Validate every target first, then apply all files as one transaction — the
 * edits of one server answer land everywhere or nowhere (rolled back from pre-images).
 */
export async function applyLspTextEdits(
  workspaceRoot: string,
  edits: LspTextEdit[],
  answeredTexts: ReadonlyMap<string, string>,
  validatePath: (relPath: string) => string,
  hooks: SymbolEditHooks
): Promise<FileRewriteOutcome> {
  const grouped = [...groupEditsByFile(edits)];
  const rejected: SymbolEditResult[] = [];
  for (const [absPath] of grouped) {
    const relPath = path.relative(workspaceRoot, absPath);
    try {
      validatePath(relPath);
    } catch (err) {
      rejected.push({
        path: relPath,
        success: false,
        message: unknownErrorMessage(err, "path outside workspace")
      });
    }
  }
  if (rejected.length > 0) return { ok: false, dirty: false, results: rejected };
  return commitFileRewrites(
    workspaceRoot,
    grouped.map(([absPath, fileEdits]) => {
      const relPath = path.relative(workspaceRoot, absPath);
      return {
        relPath,
        absPath,
        rewrite: (before: string) => {
          if (before !== answeredTexts.get(absPath)) {
            throw new Error(
              `${relPath} changed since the language server read it, so its edit positions no longer fit. Nothing was changed; run the call again.`
            );
          }
          return applyEditsToContent(before, fileEdits);
        },
        successMessage: `Applied ${fileEdits.length} edit(s) from the language server in ${relPath}.`
      };
    }),
    hooks
  );
}

/** A refusal stops the rename: the name-based fallback would rewrite same-named identifiers of other bindings. */
function refusedRename(
  relPath: string,
  message: string
): { results: SymbolEditResult[]; occurrenceCount: number; method: "lsp" } {
  return {
    results: [{ path: relPath, success: false, message }],
    occurrenceCount: 0,
    method: "lsp"
  };
}

/**
 * A rename is applied whole or not at all, so an edit outside the given paths
 * refuses it: dropping that edit would leave the project half-renamed.
 */
function outsideScopeMessage(
  workspaceRoot: string,
  edits: readonly LspTextEdit[],
  scopes: readonly string[]
): string | null {
  const outside = [...groupEditsByFile([...edits]).keys()].filter(
    (abs) => !scopes.some((scope) => abs === scope || abs.startsWith(scope + path.sep))
  );
  if (outside.length === 0) return null;
  const listed = outside
    .slice(0, LISTED_OUTSIDE_FILES)
    .map((abs) => path.relative(workspaceRoot, abs))
    .join(", ");
  const rest = outside.length - LISTED_OUTSIDE_FILES;
  return `The rename also changes ${outside.length} file(s) outside the given paths: ${listed}${rest > 0 ? `, and ${rest} more` : ""}. Nothing was changed; add them to paths and run the rename again.`;
}

/**
 * `null` only when no language server (or no symbol to seed one from) exists,
 * the one case where the tree-sitter rename may take over.
 */
export async function applySymbolRenameWithLsp(
  workspaceRoot: string,
  existingSymbol: string,
  newSymbol: string,
  scopePaths: string[],
  validatePath: (relPath: string) => string,
  hooks: SymbolEditHooks = {},
  timeoutMs = LSP_REQUEST_PRIOR_MS
): Promise<{ results: SymbolEditResult[]; occurrenceCount: number; method: "lsp" } | null> {
  let seededFrom: string | null = null;
  try {
    const scopes = scopePaths.map((scope) => path.resolve(workspaceRoot, validatePath(scope)));
    // The seed below, and the name-based rename after a `null`, both read the index.
    await refreshSymbolIndex(workspaceRoot, scopes);

    const seed = await resolveLspSymbolSeed({
      workspaceRoot,
      symbol: existingSymbol,
      timeoutMs
    });
    if (!seed) return null;
    seededFrom = seed.relPath;

    const renamed = await seed.client.rename(
      seed.absPath,
      seed.line,
      seed.column,
      newSymbol,
      timeoutMs
    );
    if (renamed.status === "refused") return refusedRename(seed.relPath, renamed.message);

    const outside = outsideScopeMessage(workspaceRoot, renamed.edits, scopes);
    if (outside) return refusedRename(seed.relPath, outside);

    const outcome = await applyLspTextEdits(
      workspaceRoot,
      renamed.edits,
      renamed.answeredTexts,
      validatePath,
      hooks
    );
    // A failed apply (clean or not) is reported as is: the name-based rename
    // would rewrite the same identifiers the server's binding analysis left out.
    if (!outcome.ok) return { results: outcome.results, occurrenceCount: 0, method: "lsp" };
    return { results: outcome.results, occurrenceCount: renamed.edits.length, method: "lsp" };
  } catch (error) {
    noteSuppressedError("rename.applySymbolRenameWithLsp", error, "best-effort");
    // Once a server owns the symbol, an error is its answer, not "no server".
    return seededFrom === null
      ? null
      : refusedRename(seededFrom, `The LSP rename failed: ${unknownErrorMessage(error)}`);
  }
}
