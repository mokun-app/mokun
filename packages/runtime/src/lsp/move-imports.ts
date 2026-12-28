/**
 * Import paths that must follow a moved file or folder. The language server is
 * asked before the move; its edits are written first and the move comes after,
 * so a move that fails can put the old texts back.
 */

import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import type { LspTextEdit } from "../contracts/lsp-types.js";
import type { SymbolEditHooks } from "../symbols/symbol-edit.js";
import { SOURCE_TEXT_EXTENSIONS } from "../symbols/source-languages.js";
import { readDecodedText } from "../utils/text-file-codec.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { findWorkspaceFiles } from "../workspace/workspace-scan-utils.js";
import type { LspClient } from "./client.js";
import { LSP_REQUEST_PRIOR_MS } from "./jsonrpc-stdio.js";
import { applyLspTextEdits, groupEditsByFile } from "./rename.js";
import { getLspClientForFile } from "./server-session.js";

export interface MoveRequest {
  workspaceRoot: string;
  fromAbs: string;
  toAbs: string;
  timeoutMs?: number;
}

export interface MoveImports {
  /** Workspace-relative files whose imports name an old path; the moved ones under their old path. */
  files: string[];
  /** Why the list may be short: no server answers moves, or one failed to. */
  unavailable?: string;
  edits: LspTextEdit[];
  answeredTexts: ReadonlyMap<string, string>;
  clients: LspClient[];
}

/** One moved file per language: a server loads the project of a file it was sent. */
async function representativeFiles(workspaceRoot: string, fromAbs: string): Promise<string[]> {
  if (!(await stat(fromAbs)).isDirectory()) return [fromAbs];
  const folder = `${path.relative(workspaceRoot, fromAbs).split(path.sep).join("/")}/`;
  const seen = new Set<string>();
  const found = await findWorkspaceFiles({
    workspaceRoot,
    limit: SOURCE_TEXT_EXTENSIONS.size,
    filePattern: /\.[^.]+$/,
    accept: (rel) => {
      const ext = path.extname(rel).slice(1).toLowerCase();
      if (!rel.startsWith(folder) || !SOURCE_TEXT_EXTENSIONS.has(ext) || seen.has(ext)) {
        return false;
      }
      seen.add(ext);
      return true;
    }
  });
  return found.map((rel) => path.resolve(workspaceRoot, rel));
}

/** Asks every server that owns a moved file; the first one to edit a file decides that file. */
export async function findMoveImports(request: MoveRequest): Promise<MoveImports> {
  const { workspaceRoot, fromAbs, toAbs, timeoutMs = LSP_REQUEST_PRIOR_MS } = request;
  const byFile = new Map<string, LspTextEdit[]>();
  const answeredTexts = new Map<string, string>();
  const clients = new Set<LspClient>();
  const problems: string[] = [];
  let answered = 0;
  for (const file of await representativeFiles(workspaceRoot, fromAbs)) {
    const client = getLspClientForFile(workspaceRoot, path.relative(workspaceRoot, file));
    if (!client || clients.has(client)) continue;
    clients.add(client);
    try {
      await client.openDocument(file, await readDecodedText(file), timeoutMs);
      const answer = await client.editsForMove(fromAbs, toAbs, timeoutMs);
      if (!answer) continue;
      answered += 1;
      for (const [filePath, edits] of groupEditsByFile(answer.edits)) {
        if (byFile.has(filePath)) continue;
        byFile.set(filePath, edits);
        const text = answer.answeredTexts.get(filePath);
        if (text !== undefined) answeredTexts.set(filePath, text);
      }
    } catch (error) {
      noteSuppressedError("move-imports.findMoveImports", error, "probe");
      problems.push(unknownErrorMessage(error));
    }
  }
  const unavailable =
    problems.length > 0
      ? `the language server did not answer: ${problems.join("; ")}`
      : answered === 0
        ? "no installed language server updates imports for these files"
        : undefined;
  return {
    files: [...byFile.keys()].map((filePath) => path.relative(workspaceRoot, filePath)).sort(),
    ...(unavailable ? { unavailable } : {}),
    edits: [...byFile.values()].flat(),
    answeredTexts,
    clients: [...clients]
  };
}

/** Writes the new paths into every file or none; the result puts the old texts back. */
export async function applyMoveImports(
  workspaceRoot: string,
  imports: MoveImports,
  validatePath: (relPath: string) => string,
  hooks: SymbolEditHooks
): Promise<() => Promise<void>> {
  const before = await Promise.all(
    imports.files.map(async (rel) => {
      const absPath = path.resolve(workspaceRoot, rel);
      return { absPath, bytes: await readFile(absPath) };
    })
  );
  const outcome = await applyLspTextEdits(
    workspaceRoot,
    imports.edits,
    imports.answeredTexts,
    validatePath,
    hooks
  );
  if (!outcome.ok) {
    throw new Error([...new Set(outcome.results.map((result) => result.message))].join("\n"));
  }
  return async () => {
    for (const { absPath, bytes } of before) await writeFile(absPath, bytes);
  };
}

/** Tells the servers the files are at their new place, so later answers name it. */
export async function announceMove(
  imports: MoveImports,
  fromAbs: string,
  toAbs: string
): Promise<void> {
  for (const client of imports.clients) await client.announceMove(fromAbs, toAbs);
}
