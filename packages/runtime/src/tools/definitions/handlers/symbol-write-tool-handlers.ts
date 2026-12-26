/**
 * Symbol writers — workspace_replace_symbol / workspace_rename_symbol.
 *
 * Both edit files, so they validate against WRITE roots only (never the
 * read-only reference roots). Rename's `paths` are scopes: the edited set is
 * resolved from occurrences, each file is checkpointed through the executor
 * write-plane hook before the all-or-nothing apply, and the real edited files
 * are reported as `writtenPaths` for the post-write plane.
 */

import { applySymbolRenameWithLsp } from "../../../lsp/rename.js";
import {
  applySymbolRename,
  applySymbolReplacements,
  type SymbolReplacement
} from "../../../symbols/index.js";
import { canonicalizePathBearingArgs } from "../../../agent/dialect/tool-arg-normalize.js";
import { attachWrittenPaths } from "../../write-result-contract.js";
import { validateWriteTarget } from "../../../workspace/guards.js";
import { resolveWriteTarget } from "../../artifact/write-target.js";
import type { ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import { notifyWorkspaceAgentEdit } from "../../workspace/workspace-tools.js";
import { resolveWriteSandboxRoots, type WorkspaceGrant } from "../../sandbox-roots.js";
import { asStringArray, coerceJsonArray, pickStringArg } from "../../../utils/tool-arg-utils.js";

export interface SymbolWriteToolDeps {
  workspaceRoot: string;
  /** Session whose read state records these edits as its own. */
  sessionId?: string;
  readOnlyRoots?: string[];
  workingFolder?: string | null;
  /** Canonical grant list (wins over the legacy folder pair) — includes the project library. */
  grants?: readonly WorkspaceGrant[];
  /** Chat deliverable scope — part of the shared physical target resolution. */
  deliverableScope?: ChatDeliverableScope | null;
  /** Executor write-plane hook: checkpoint one file before it is edited; throws to refuse. */
  beforeWrite?: (relPath: string) => void;
}

/** An entry of replacements[] that could not be read as {path, symbol, text}. */
export interface InvalidSymbolReplacement {
  index: number;
  message: string;
}

/**
 * Models often pass a flat `{path, symbol, text}` instead of `replacements[]`,
 * or JSON-stringify the array. Normalize once here (airlock may also coerce).
 * Entries that cannot be read come back as `invalid` - they are reported next
 * to the ones that apply, never dropped.
 */
export function coerceSymbolReplacements(args: Record<string, unknown>): {
  replacements: SymbolReplacement[];
  invalid: InvalidSymbolReplacement[];
} {
  const hasReplacementsKey = args.replacements !== undefined && args.replacements !== null;
  const replacements: SymbolReplacement[] = [];
  const invalid: InvalidSymbolReplacement[] = [];
  coerceJsonArray(args.replacements).forEach((raw, index) => {
    const entry = normalizeSymbolReplacement(raw);
    if (entry) replacements.push(entry);
    else
      invalid.push({
        index,
        message: `replacements[${index}] needs path, symbol and text - it was not applied.`
      });
  });
  if (replacements.length > 0 || invalid.length > 0) return { replacements, invalid };
  // Explicit empty/malformed replacements[] — do not invent a flat call.
  if (hasReplacementsKey) return { replacements, invalid };

  const flat = normalizeSymbolReplacement(args);
  return { replacements: flat ? [flat] : [], invalid };
}

function normalizeSymbolReplacement(raw: unknown): SymbolReplacement | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const pathValue = pickStringArg(row, ["path", "file"]);
  const symbol = pickStringArg(row, ["symbol", "name"]);
  const text =
    pickStringArg(row, ["text", "new_text", "newText", "body", "content", "replacement"]) ??
    (typeof row.text === "string" ? row.text : undefined);
  if (!pathValue || !symbol || text === undefined) return null;
  const type = pickStringArg(row, ["type", "kind"]);
  return {
    path: pathValue,
    symbol,
    text,
    ...(type ? { type } : {})
  };
}

type ValidateTarget = (rel: string) => ReturnType<typeof validateWriteTarget>;

/** `workspace_replace_symbol`: whole bodies replaced by name; unreadable entries are reported too. */
async function replaceSymbols(
  args: Record<string, unknown>,
  deps: SymbolWriteToolDeps,
  validate: ValidateTarget
): Promise<string> {
  const { workspaceRoot } = deps;
  // Same physical target the executor write plane checkpointed (write-target.ts).
  const targetContext = {
    workspaceRoot,
    workingFolder: deps.workingFolder ?? null,
    ...(deps.grants ? { grants: deps.grants } : {}),
    deliverableScope: deps.deliverableScope ?? null
  };
  const coerced = coerceSymbolReplacements(args);
  const replacements = coerced.replacements.map((replacement) => ({
    ...replacement,
    path: resolveWriteTarget(replacement.path, targetContext, "edit").path
  }));
  if (replacements.length === 0 && coerced.invalid.length === 0) {
    return (
      "Error: workspace_replace_symbol requires replacements[] " +
      "with {path, symbol, text}, or a single flat {path, symbol, text} call."
    );
  }
  const results = [
    ...coerced.invalid.map((entry) => ({
      path: `replacements[${entry.index}]`,
      success: false,
      message: entry.message
    })),
    ...(await applySymbolReplacements(workspaceRoot, replacements, validate))
  ];
  for (const r of results) {
    if (r.success) notifyWorkspaceAgentEdit(workspaceRoot, r.path, deps.sessionId ?? "");
  }
  const allOk = results.every((r) => r.success);
  return JSON.stringify({ success: allOk, results });
}

/** `workspace_rename_symbol`: the language server's rename, the syntax tree's without one. */
async function renameSymbol(
  args: Record<string, unknown>,
  deps: SymbolWriteToolDeps,
  validate: ValidateTarget
): Promise<string> {
  const { workspaceRoot } = deps;
  const existingSymbol =
    typeof args.existing_symbol === "string" ? args.existing_symbol.trim() : "";
  const newSymbol = typeof args.new_symbol === "string" ? args.new_symbol.trim() : "";
  const scopePaths = asStringArray(args.paths, 32);
  if (!existingSymbol || !newSymbol || scopePaths.length === 0) {
    return "Error: workspace_rename_symbol requires existing_symbol, new_symbol, and paths";
  }
  const beforeWrite = deps.beforeWrite ?? (() => {});
  const lspRename = await applySymbolRenameWithLsp(
    workspaceRoot,
    existingSymbol,
    newSymbol,
    scopePaths,
    validate,
    { beforeWrite }
  );
  const renameMethod = lspRename?.method ?? "tree-sitter";
  const { results, occurrenceCount } =
    lspRename ??
    (await applySymbolRename(workspaceRoot, existingSymbol, newSymbol, scopePaths, validate, {
      beforeWrite
    }));
  for (const r of results) {
    if (r.success || r.written) {
      notifyWorkspaceAgentEdit(workspaceRoot, r.path, deps.sessionId ?? "");
    }
  }
  const allOk = results.length > 0 && results.every((r) => r.success);
  // A failed rollback leaves files rewritten: evidence and verification must see
  // what is on disk, not what the call hoped for.
  const writtenPaths = results.filter((r) => r.success || r.written).map((r) => r.path);
  return JSON.stringify(
    attachWrittenPaths(
      {
        success: allOk,
        occurrenceCount,
        renameMethod,
        message: allOk
          ? `Renamed '${existingSymbol}' to '${newSymbol}' (${occurrenceCount} occurrences) via ${renameMethod}.`
          : results.map((r) => r.message).join("\n"),
        results
      },
      writtenPaths,
      allOk ? undefined : "rename_not_applied"
    )
  );
}

export async function handleSymbolWriteTool(
  name: "workspace_replace_symbol" | "workspace_rename_symbol",
  rawArgs: Record<string, unknown>,
  deps: SymbolWriteToolDeps
): Promise<string> {
  const { workspaceRoot } = deps;
  const args = canonicalizePathBearingArgs(name, rawArgs);
  const writeRoots = resolveWriteSandboxRoots(deps);
  const validate = (rel: string) => validateWriteTarget(workspaceRoot, rel, writeRoots);

  if (name === "workspace_replace_symbol") return replaceSymbols(args, deps, validate);
  return renameSymbol(args, deps, validate);
}
