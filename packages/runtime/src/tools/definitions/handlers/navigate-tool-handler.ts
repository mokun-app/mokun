/**
 * `workspace_navigate` — the code-mode navigation frontdoor. Each mode runs the
 * existing handler through `runFrontdoorDelegate`, so a malformed call comes
 * back in the frontdoor's vocabulary ("workspace_navigate mode=symbol …").
 */

import { analyzeSourceDiagnostics } from "../../../diagnostics/post-edit-diagnostics.js";
import { describeSymbolType } from "../../../lsp/navigation.js";
import { runFrontdoorDelegate } from "../../frontdoor-delegation.js";
import { validateSandbox } from "../../workspace-write/guards.js";
import { NAVIGATE_MODES, NAVIGATE_VIA_ARG, resolveNavigateCall } from "../../tool-selectors.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

export async function handleNavigateTool(
  name: string,
  args: Record<string, unknown>,
  runLegacy: (legacyName: string, forwarded: Record<string, unknown>) => Promise<string>,
  workspaceRoot?: string
): Promise<string | null> {
  if (name !== "workspace_navigate") return null;
  const call = resolveNavigateCall(args);
  if (!call) {
    return JSON.stringify({
      success: false,
      error: `workspace_navigate requires mode ${NAVIGATE_MODES.join("|")}`
    });
  }
  if (call.mode === "diagnostics") return fileDiagnostics(args, workspaceRoot);
  if (call.mode === "type") return symbolType(args, workspaceRoot);
  const forwarded = { ...args };
  delete forwarded.mode;
  delete forwarded.action;
  forwarded[NAVIGATE_VIA_ARG] = true;
  return runFrontdoorDelegate(call.handler, () => runLegacy(call.handler, forwarded));
}

function sandboxError(workspaceRoot: string, rel: string): string | null {
  try {
    validateSandbox(workspaceRoot, rel);
    return null;
  } catch (error) {
    return JSON.stringify({
      success: false,
      error: unknownErrorMessage(error, "path is outside the workspace")
    });
  }
}

function positiveLine(value: unknown): number | undefined {
  const line = typeof value === "string" ? Number.parseInt(value, 10) : value;
  return typeof line === "number" && Number.isInteger(line) && line > 0 ? line : undefined;
}

const SYMBOL_TYPE_FAILURES = {
  no_server:
    "No language server covers this file type, so there is no type information. Read the definition with workspace_navigate mode=symbol.",
  symbol_not_found:
    "Symbol not found in the index. For a local or parameter pass path and the line it appears on.",
  file_not_found: "That file does not exist — check path.",
  symbol_not_on_line: "That identifier does not occur on the given line — check path and line."
} as const;

/** mode=type — the language server's type / signature / docs for a symbol (hover). */
async function symbolType(
  args: Record<string, unknown>,
  workspaceRoot: string | undefined
): Promise<string> {
  const symbol = typeof args.symbol === "string" ? args.symbol.trim() : "";
  const rel = typeof args.path === "string" ? args.path.trim() : "";
  if (!symbol || !workspaceRoot) {
    return JSON.stringify({
      success: false,
      error: "workspace_navigate mode=type requires symbol (plus path and line for a local)"
    });
  }
  if (rel) {
    const refused = sandboxError(workspaceRoot, rel);
    if (refused) return refused;
  }
  const line = positiveLine(args.line);
  const lookup = await describeSymbolType({
    workspaceRoot,
    symbol,
    ...(rel ? { relPath: rel } : {}),
    ...(line !== undefined ? { line } : {})
  });
  if (!lookup.ok) {
    return JSON.stringify({ success: false, error: SYMBOL_TYPE_FAILURES[lookup.reason] });
  }
  const { result } = lookup;
  return JSON.stringify({
    success: true,
    symbol: result.symbol,
    location: `${result.path}:${result.line}:${result.column}`,
    type: result.hover || "(the language server returned no type information for this position)",
    ...(result.truncated ? { truncated: true } : {})
  });
}

/** mode=diagnostics — the post-edit checks on demand, for one file. */
async function fileDiagnostics(
  args: Record<string, unknown>,
  workspaceRoot: string | undefined
): Promise<string> {
  const rel = typeof args.path === "string" ? args.path.trim() : "";
  if (!rel || !workspaceRoot) {
    return JSON.stringify({
      success: false,
      error: "workspace_navigate mode=diagnostics requires path"
    });
  }
  const refused = sandboxError(workspaceRoot, rel);
  if (refused) return refused;
  const result = await analyzeSourceDiagnostics(workspaceRoot, rel);
  return JSON.stringify({
    success: true,
    path: rel,
    errors: result.errorCount,
    warnings: result.warningCount,
    report: result.report ?? "(no diagnostics — clean, or no checker for this file type)"
  });
}
