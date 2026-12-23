import path from "node:path";

import {
  commitFileRewrites,
  type FileRewriteOutcome,
  type SymbolEditHooks,
  type SymbolEditResult
} from "../symbols/symbol-edit.js";
import { LSP_REQUEST_PRIOR_MS } from "./jsonrpc-stdio.js";
import { detectLineEnding, withLineEnding } from "../tools/workspace-write/text-file-codec.js";
import { resolveLspSymbolSeed } from "./symbol-seed.js";
import type { LspTextEdit } from "./types.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

function groupEditsByFile(edits: LspTextEdit[]): Map<string, LspTextEdit[]> {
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
 * Validate every target first, then apply all files as one transaction — an
 * LSP rename either lands everywhere or nowhere (rolled back from pre-images).
 */
async function applyLspTextEdits(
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
              `${relPath} changed since the language server read it, so the rename positions no longer fit. Nothing was changed; run the rename again.`
            );
          }
          return applyEditsToContent(before, fileEdits);
        },
        successMessage: `LSP rename applied ${fileEdits.length} edit(s) in ${relPath}.`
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
    for (const scope of scopePaths) validatePath(scope);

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

    const scopedAbsPaths = new Set(
      scopePaths.map((scope) => path.resolve(workspaceRoot, validatePath(scope)))
    );
    const scopedEdits = renamed.edits.filter((edit) => {
      const abs = path.resolve(edit.filePath);
      return [...scopedAbsPaths].some((scope) => abs === scope || abs.startsWith(scope + path.sep));
    });
    if (scopedEdits.length === 0) {
      return refusedRename(
        seed.relPath,
        "The language server's rename only touches files outside the given paths. Nothing was changed."
      );
    }

    const outcome = await applyLspTextEdits(
      workspaceRoot,
      scopedEdits,
      renamed.answeredTexts,
      validatePath,
      hooks
    );
    // A failed apply (clean or not) is reported as is: the name-based rename
    // would rewrite the same identifiers the server's binding analysis left out.
    if (!outcome.ok) return { results: outcome.results, occurrenceCount: 0, method: "lsp" };
    return { results: outcome.results, occurrenceCount: scopedEdits.length, method: "lsp" };
  } catch (error) {
    noteSuppressedError("rename.applySymbolRenameWithLsp", error, "best-effort");
    // Once a server owns the symbol, an error is its answer, not "no server".
    return seededFrom === null
      ? null
      : refusedRename(seededFrom, `The LSP rename failed: ${unknownErrorMessage(error)}`);
  }
}
