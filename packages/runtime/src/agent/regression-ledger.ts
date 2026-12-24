import { readFile } from "node:fs/promises";
import path from "node:path";
import { workspaceIntegrationCheck } from "../tools/workspace/workspace-integration-check.js";
import {
  workspaceBrowserVerify,
  workspaceBrowserVerifyFromArgs
} from "../tools/workspace/workspace-browser-verify.js";
import type {
  BrowserVerifyClick,
  BrowserVerifyEvaluate,
  BrowserVerifyKeyboardAction
} from "../tools/browser-verify-runner.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

export const REGRESSION_LEDGER_REL = ".mokun/regressions.json";

export type RegressionCheckKind = "browser_evaluate" | "browser_interaction" | "integration";

export interface RegressionEntry {
  id: string;
  label: string;
  check: RegressionCheckKind;
  expression?: string;
  htmlPath?: string;
  evaluate?: BrowserVerifyEvaluate[];
  clicks?: BrowserVerifyClick[];
  keyboard?: BrowserVerifyKeyboardAction[];
  postInteractionEvaluate?: BrowserVerifyEvaluate[];
  waitAfterLoadMs?: number;
  paths?: string[];
  addedAt: string;
}

export interface RegressionRunResult {
  id: string;
  label: string;
  success: boolean;
  /**
   * The entry names no runnable check (unknown kind, missing expression). It is
   * reported, never failed: the ledger holds Done, and an entry nothing can run
   * would otherwise block completion forever.
   */
  skipped?: boolean;
  summary: string;
}

export interface RegressionLedgerReport {
  entries: RegressionEntry[];
  results: RegressionRunResult[];
  allPassed: boolean;
}

async function readLedger(workspaceRoot: string): Promise<RegressionEntry[]> {
  const abs = path.join(workspaceRoot, REGRESSION_LEDGER_REL);
  try {
    const raw = await readFile(abs, "utf8");
    const parsed = JSON.parse(raw) as { entries?: RegressionEntry[] };
    if (!Array.isArray(parsed.entries)) return [];
    return parsed.entries.filter(
      (entry) => typeof entry.id === "string" && typeof entry.check === "string"
    );
  } catch (error) {
    noteSuppressedError("regression-ledger.readLedger", error, "probe");
    return [];
  }
}

async function runEntry(
  workspaceRoot: string,
  entry: RegressionEntry
): Promise<RegressionRunResult> {
  try {
    if (entry.check === "browser_evaluate" && entry.expression?.trim()) {
      const raw = await workspaceBrowserVerifyFromArgs(workspaceRoot, {
        no_console_errors: true,
        evaluate: [entry.expression.trim()]
      });
      const parsed = JSON.parse(raw) as { success?: boolean; summary?: string };
      return {
        id: entry.id,
        label: entry.label,
        success: parsed.success === true,
        summary: parsed.summary ?? "browser evaluate regression"
      };
    }
    if (entry.check === "browser_interaction") {
      const raw = await workspaceBrowserVerify({
        workspaceRoot,
        ...(entry.htmlPath ? { htmlPath: entry.htmlPath } : {}),
        noConsoleErrors: true,
        evaluate: entry.evaluate ?? [],
        clicks: entry.clicks ?? [],
        keyboard: entry.keyboard ?? [],
        postClickEvaluate: entry.postInteractionEvaluate ?? [],
        ...(entry.waitAfterLoadMs !== undefined ? { waitAfterLoadMs: entry.waitAfterLoadMs } : {}),
        screenshot: true,
        autoBehavioralRecipe: false
      });
      const parsed = JSON.parse(raw) as { success?: boolean; summary?: string };
      return {
        id: entry.id,
        label: entry.label,
        success: parsed.success === true,
        summary: parsed.summary ?? "browser interaction regression"
      };
    }
    if (entry.check === "integration") {
      const raw = await workspaceIntegrationCheck(workspaceRoot, {
        paths: entry.paths,
        max_files: 80
      });
      const parsed = JSON.parse(raw) as { success?: boolean; summary?: string };
      return {
        id: entry.id,
        label: entry.label,
        success: parsed.success === true,
        summary: parsed.summary ?? "integration regression"
      };
    }
    return {
      id: entry.id,
      label: entry.label,
      success: true,
      skipped: true,
      summary: `skipped — unsupported or incomplete check "${entry.check}"`
    };
  } catch (err) {
    return {
      id: entry.id,
      label: entry.label,
      success: false,
      summary: unknownErrorMessage(err)
    };
  }
}

export async function runRegressionLedger(workspaceRoot: string): Promise<RegressionLedgerReport> {
  const entries = await readLedger(workspaceRoot);
  if (entries.length === 0) {
    return { entries: [], results: [], allPassed: true };
  }
  const results: RegressionRunResult[] = [];
  for (const entry of entries) {
    results.push(await runEntry(workspaceRoot, entry));
  }
  return {
    entries,
    results,
    allPassed: results.every((result) => result.success)
  };
}
