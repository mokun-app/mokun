/**
 * Post-edit diagnostics — fast, file-local checks that run automatically
 * after every workspace write and feed errors straight back into the tool
 * result. Local models frequently fail to *choose* to run a typecheck; this
 * closes the loop deterministically (harness does the checking, the model
 * does the fixing).
 *
 * Checks are deliberately file-scoped and bounded (<~100ms typical):
 *  - .json            → JSON.parse
 *  - .ts/.tsx/...     → TypeScript transpile diagnostics (syntax-level),
 *                       using the runtime's bundled typescript
 *  - .js/.mjs/.cjs    → `node --check`
 *  - .py              → ast.parse syntax check with the first Python on PATH
 *                       (`python3`, on Windows also `python`)
 * Anything else: no check. Failures of the checker itself are silent —
 * diagnostics must never break a write result.
 */

import { sourceLanguageForExtension } from "../symbols/source-languages.js";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

import { hostSpawnCwd } from "../platform/host-spawn-cwd.js";
import { findServerForExtension } from "../lsp/detect.js";
import { supplementWithLspDiagnostics } from "../lsp/post-edit.js";
import { openHarnessOwnedDir } from "../utils/harness-fs.js";
import { opClass, startLearnedDeadline } from "../utils/learned-deadline.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";
import { diagnosticTempPath } from "./diagnostic-temp-path.js";
import { truncate } from "../utils/text-utils.js";
import { countLspSeverities, mergeDiagnosticReports } from "./lsp-report-merge.js";
import { checkTypeScriptSyntax } from "./typescript-syntax-check.js";

const MAX_FILE_BYTES = 1024 * 1024; // @provenance cap
const MAX_OUTPUT_CHARS = 1_200;
// @provenance prior starting deadline of the learned spawn deadline (`startLearnedDeadline` priorMs)
const SPAWN_TIMEOUT_MS = 4_000;
/**
 * Cap: a syntax checker runs after every write; a hung one may hold the edit result this long.
 * @provenance cap
 */
const SYNTAX_CHECK_CEILING_MS = 15_000;

export interface PostEditDiagnosticResult {
  report: string | null;
  /** `error` severity only — syntax failures plus LSP errors. Warnings never count. */
  errorCount: number;
  /** The parse-level share of `errorCount` — the only breakage an edit is rolled back for. */
  syntaxErrorCount: number;
  /** LSP warnings / hints / information — reported, never gated on. */
  warningCount: number;
  fingerprint: string;
  /**
   * True when no language server applies to the file, or the server answered
   * for exactly this text. False: a server applies but did not answer in time —
   * the counts then carry no LSP errors and must not be compared (rollback).
   */
  lspFresh: boolean;
}

const EMPTY_DIAGNOSTICS: PostEditDiagnosticResult = {
  report: null,
  errorCount: 0,
  syntaxErrorCount: 0,
  warningCount: 0,
  fingerprint: "",
  lspFresh: true
};

/** argv[1] is the file to parse, argv[2] the path to report it as; a syntax error prints one compiler-style entry. */
const PYTHON_SYNTAX_CHECK = [
  "import ast, sys",
  "with open(sys.argv[1], 'rb') as f:",
  "    source = f.read()",
  "try:",
  "    ast.parse(source, sys.argv[2])",
  "except SyntaxError as error:",
  "    sys.stderr.write(f'{sys.argv[2]}:{error.lineno}:{error.offset}: SyntaxError: {error.msg}\\n')",
  "    if error.text:",
  "        sys.stderr.write('    ' + error.text.rstrip() + '\\n')",
  "    sys.exit(1)"
].join("\n");

/**
 * Exit status of a Windows command that is not there: cmd's "not recognized"
 * and the App Execution Alias placeholders (`python3.exe` in WindowsApps,
 * which offers the Store instead of running Python).
 * @provenance external
 */
const WINDOWS_COMMAND_NOT_FOUND_EXIT = 9009;

/** Whether a checker's exit status means the command is not there (a placeholder, not the tool). */
export function isCommandNotFoundExit(code: number | null, platform: NodeJS.Platform): boolean {
  return platform === "win32" && code === WINDOWS_COMMAND_NOT_FOUND_EXIT;
}

/** The Python interpreters tried in order; a Windows install names its interpreter `python`. */
const PYTHON_CHECKERS: readonly string[] =
  process.platform === "win32" ? ["python3", "python"] : ["python3"];

/**
 * `check` names the checker (`node-check`, `python-ast`) and keys its learned deadline.
 * null: the checker is unavailable (missing, or a placeholder that is not the tool).
 */
function runCommand(check: string, command: string, commandArgs: string[]): Promise<string | null> {
  const run = startLearnedDeadline({
    key: opClass("syntax-check", check),
    priorMs: SPAWN_TIMEOUT_MS,
    ceilingMs: SYNTAX_CHECK_CEILING_MS
  });
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: string | null, ended: "ok" | "timeout" | "error" = "error"): void => {
      if (!settled) {
        settled = true;
        run.settle(ended);
        resolve(value);
      }
    };
    try {
      const child = spawn(command, commandArgs, {
        cwd: hostSpawnCwd(),
        stdio: ["ignore", "ignore", "pipe"]
      });
      let stderr = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        finish(null, "timeout");
      }, run.deadline.ms);
      child.stderr?.on("data", (chunk: Buffer) => {
        if (stderr.length < 8_000) stderr += chunk.toString();
      });
      child.on("error", () => {
        clearTimeout(timer);
        finish(null); // checker unavailable — not the model's problem
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (isCommandNotFoundExit(code, process.platform)) {
          finish(null, "ok");
          return;
        }
        finish(code === 0 ? "" : stderr.trim() || `checker exited with code ${code}`, "ok");
      });
    } catch {
      finish(null);
    }
  });
}

async function checkJavaScript(
  workspaceRoot: string,
  absPath: string,
  content: string | undefined,
  resolvedText: string
): Promise<SyntaxCheck> {
  let report: string | null = null;
  if (typeof content === "string") {
    const fs = await import("node:fs/promises");
    const tmpPath = diagnosticTempPath(workspaceRoot, absPath);
    await openHarnessOwnedDir(workspaceRoot, ".mokun/tmp");
    try {
      await fs.writeFile(tmpPath, resolvedText, { encoding: "utf8", flag: "wx" });
      report = await runCommand("node-check", process.execPath, ["--check", tmpPath]);
    } finally {
      await fs.unlink(tmpPath).catch((error: unknown) => {
        noteSuppressedError("post-edit-diagnostics.analyzeSourceDiagnostics", error, "best-effort");
        return undefined;
      });
    }
  } else {
    report = await runCommand("node-check", process.execPath, ["--check", absPath]);
  }
  if (report === "") report = null;
  return { report, syntaxErrorCount: report ? 1 : 0 };
}

/** null: the text could not be handed to an interpreter. */
async function checkPython(
  workspaceRoot: string,
  absPath: string,
  content: string | undefined,
  resolvedText: string
): Promise<SyntaxCheck | null> {
  let report: string | null = null;
  const checkPath =
    typeof content === "string"
      ? await writeTempPythonCheck(workspaceRoot, absPath, resolvedText)
      : absPath;
  if (!checkPath) return null;
  // The report names the model's own file and line, not the checker's
  // traceback through a temp copy the model never saw.
  for (const interpreter of PYTHON_CHECKERS) {
    report = await runCommand("python-ast", interpreter, [
      "-I",
      "-c",
      PYTHON_SYNTAX_CHECK,
      checkPath,
      path.relative(workspaceRoot, absPath) || path.basename(absPath)
    ]);
    if (report !== null) break;
  }
  if (typeof content === "string") {
    const fs = await import("node:fs/promises");
    await fs.unlink(checkPath).catch((error: unknown) => {
      noteSuppressedError("post-edit-diagnostics.analyzeSourceDiagnostics-2", error, "best-effort");
      return undefined;
    });
  }
  if (report === "") report = null;
  return { report, syntaxErrorCount: report ? 1 : 0 };
}

interface SyntaxCheck {
  report: string | null;
  syntaxErrorCount: number;
}

/** null: nothing could check the text, which is not the same as finding it clean. */
async function checkSyntax(
  workspaceRoot: string,
  absPath: string,
  content: string | undefined,
  resolvedText: string
): Promise<SyntaxCheck | null> {
  const ext = path.extname(absPath).toLowerCase();
  const languageId = sourceLanguageForExtension(ext)?.languageId;
  if (ext === ".json") {
    try {
      JSON.parse(resolvedText);
    } catch (err) {
      return { report: unknownErrorMessage(err, "invalid JSON"), syntaxErrorCount: 1 };
    }
  } else if (languageId === "typescript" || languageId === "typescriptreact") {
    return checkTypeScriptSyntax(ext, resolvedText);
  } else if (languageId === "javascript") {
    return checkJavaScript(workspaceRoot, absPath, content, resolvedText);
  } else if (languageId === "python") {
    return checkPython(workspaceRoot, absPath, content, resolvedText);
  }
  return { report: null, syntaxErrorCount: 0 };
}

/** The text to check; null for a missing, unreadable or oversized file. */
async function readCheckableText(absPath: string, content?: string): Promise<string | null> {
  let resolvedText: string;
  if (typeof content === "string") {
    resolvedText = content;
  } else {
    if (!existsSync(absPath)) return null;
    if (statSync(absPath).size > MAX_FILE_BYTES) return null;
    try {
      const fs = await import("node:fs/promises");
      resolvedText = await fs.readFile(absPath, "utf8");
    } catch (error) {
      noteSuppressedError("post-edit-diagnostics.readEditedFile", error, "probe");
      return null;
    }
  }
  return Buffer.byteLength(resolvedText, "utf8") > MAX_FILE_BYTES ? null : resolvedText;
}

/**
 * Run the fastest applicable check for source text (in-memory or on disk).
 */
export async function analyzeSourceDiagnostics(
  workspaceRoot: string,
  filePath: string,
  content?: string
): Promise<PostEditDiagnosticResult> {
  try {
    const absPath = path.resolve(workspaceRoot, filePath);
    const resolvedText = await readCheckableText(absPath, content);
    if (resolvedText === null) return EMPTY_DIAGNOSTICS;
    const syntax = await checkSyntax(workspaceRoot, absPath, content, resolvedText);
    if (!syntax) return EMPTY_DIAGNOSTICS;
    const { report, syntaxErrorCount } = syntax;

    const lsp = await supplementWithLspDiagnostics(
      workspaceRoot,
      filePath,
      resolvedText,
      SPAWN_TIMEOUT_MS
    );
    const lspFresh = lsp === null || lsp.fresh;
    const lspReport = lsp?.report ?? null;
    const merged = mergeDiagnosticReports(report, lspReport);
    if (!merged) return { ...EMPTY_DIAGNOSTICS, lspFresh };
    const lspCounts = countLspSeverities(lspReport);
    const trimmed = truncate(merged, MAX_OUTPUT_CHARS, "");
    return finalizeDiagnosticResult(trimmed, {
      errorCount: syntaxErrorCount + lspCounts.errors,
      syntaxErrorCount,
      warningCount: lspCounts.other,
      lspFresh
    });
  } catch (error) {
    // A checker that crashed is not a clean file, but it must not fail the write either.
    noteSuppressedError("post-edit-diagnostics.analyze", error, "best-effort");
    return EMPTY_DIAGNOSTICS;
  }
}

async function writeTempPythonCheck(
  workspaceRoot: string,
  absPath: string,
  content: string
): Promise<string | null> {
  try {
    const fs = await import("node:fs/promises");
    const tmpPath = diagnosticTempPath(workspaceRoot, absPath);
    await openHarnessOwnedDir(workspaceRoot, ".mokun/tmp");
    await fs.writeFile(tmpPath, content, { encoding: "utf8", flag: "wx" });
    return tmpPath;
  } catch (error) {
    noteSuppressedError("post-edit-diagnostics.writeTempPythonCheck", error, "best-effort");
    return null;
  }
}

function finalizeDiagnosticResult(
  report: string,
  counts: {
    errorCount: number;
    syntaxErrorCount: number;
    warningCount: number;
    lspFresh: boolean;
  }
): PostEditDiagnosticResult {
  const lines = report
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const fingerprint = createHash("sha256")
    .update(lines.map((line) => line.replace(/line\s+\d+/gi, "line N")).join("\n"))
    .digest("hex")
    .slice(0, 16);
  return {
    report,
    errorCount: counts.errorCount,
    syntaxErrorCount: counts.syntaxErrorCount,
    warningCount: counts.warningCount,
    fingerprint,
    lspFresh: counts.lspFresh
  };
}

/**
 * Run the fastest applicable check for a just-written file.
 * Returns a short error report, or null when clean / not checkable.
 */
export async function runPostEditDiagnostics(
  workspaceRoot: string,
  filePath: string,
  content?: string
): Promise<string | null> {
  const result = await analyzeSourceDiagnostics(workspaceRoot, filePath, content);
  return result.report;
}

/** Languages `analyzeSourceDiagnostics` checks without a language server. */
const BUILTIN_SYNTAX_CHECKED: ReadonlySet<string> = new Set([
  "typescript",
  "typescriptreact",
  "javascript",
  "python"
]);

/** Extensions runPostEditDiagnostics can actually check. */
export function isDiagnosable(filePath: string, workspaceRoot?: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  const languageId = sourceLanguageForExtension(ext)?.languageId;
  if (ext === ".json" || (languageId && BUILTIN_SYNTAX_CHECKED.has(languageId))) return true;
  // Any language with an installed language server (gopls, rust-analyzer,
  // sourcekit-lsp, …) gets post-edit diagnostics too.
  return (
    workspaceRoot !== undefined && ext !== "" && findServerForExtension(workspaceRoot, ext) !== null
  );
}
