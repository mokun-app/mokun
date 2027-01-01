/**
 * Legacy JavaScript engine for run_analysis — fallback plane for environments
 * without the bundled python runtime (dev checkouts, CI, non-macOS).
 *
 * The model writes a small JS program; we run it in a separate Node process
 * with the permission model enabled, plus hard timeout and memory caps, over
 * the same parsed data payload the Python engine receives.
 *
 * Source lint is only a fast diagnostic. The actual boundary is the child
 * process permission model, which denies filesystem, network, process and
 * worker capabilities even after a VM reflection/constructor escape.
 */

import { spawn } from "node:child_process";
import type { AnalysisTable } from "./run-analysis-tables.js";
import { hostSpawnCwd } from "../../platform/host-spawn-cwd.js";
import { childInput } from "../../utils/child-input.js";

export interface JsEngineResult {
  ok: boolean;
  result?: unknown;
  logs?: string[];
  error?: string;
}

/**
 * Compute budget of model-authored code (not an external latency): fixed, so a runaway loop cannot buy itself a longer deadline.
 * @provenance cap
 */
export const ANALYSIS_TIMEOUT_MS = 10_000;
const MAX_LOGS = 50; // @provenance cap

/** Patterns that signal the code is trying to leave the sandbox. */
const FORBIDDEN_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\brequire\s*\(/, label: "require()" },
  { re: /\bimport\s*\(/, label: "import()" },
  { re: /^\s*import\s/m, label: "import statements" },
  { re: /\bprocess\s*[.[]/, label: "process access" },
  { re: /\b(?:globalThis|global|eval|Function)\b/, label: "ambient runtime access" },
  { re: /\b(?:fetch|WebSocket|XMLHttpRequest)\s*\(/, label: "network access" },
  { re: /child_process|worker_threads|node:fs|node:net|node:http/, label: "node module access" }
];

// Runs in a Node permission-model child: even a VM constructor escape remains
// inside a process with filesystem, network, child-process and worker access
// denied by the runtime rather than by source-text matching alone.
const CHILD_SOURCE = `
const vm = require("node:vm");
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => { input += chunk; });
process.stdin.on("end", () => {
  const logs = [];
  const fakeConsole = {
    log: (...a) => logs.push(a.map(x => typeof x === "object" ? JSON.stringify(x) : String(x)).join(" ")),
    warn: (...a) => fakeConsole.log(...a),
    error: (...a) => fakeConsole.log(...a),
    info: (...a) => fakeConsole.log(...a)
  };
  try {
    const payload = JSON.parse(input || "{}");
    const sandbox = Object.create(null);
    // texts: input name -> decoded text; fileText is the only text, or all
    // texts joined under "## name" headings (joinAnalysisTexts, mirrored).
    const texts = payload.texts && typeof payload.texts === "object" ? payload.texts : {};
    const textEntries = Object.entries(texts);
    const fileText = typeof payload.fileText === "string"
      ? payload.fileText
      : textEntries.length === 0 ? null
      : textEntries.length === 1 ? textEntries[0][1]
      : textEntries.map(([name, text]) => "## " + name + "\\n" + text).join("\\n\\n");
    sandbox.rows = payload.rows;
    sandbox.columns = payload.columns;
    sandbox.fileText = fileText;
    sandbox.texts = texts;
    // Named frames (dfs[name] = records) and their per-row source refs.
    const tables = Array.isArray(payload.tables) ? payload.tables : [];
    const dfs = Object.fromEntries(tables.map(t => [t.name, t.rows.map(r => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])))]));
    const refs = Object.fromEntries(tables.map(t => [t.name, t.refs]));
    sandbox.dfs = dfs;
    sandbox.refs = refs;
    sandbox.console = fakeConsole;
    const context = vm.createContext(sandbox, { name: "mokun-analysis" });
    const fn = vm.runInContext("(function(rows, columns, fileText, dfs, refs, texts, console) {\\n" + payload.code + "\\n})", context);
    const result = fn(payload.rows, payload.columns, fileText, dfs, refs, texts, fakeConsole);
    // Print-only programs answer with what they logged (mirrors the Python harness).
    const answer = result === undefined ? (logs.length ? logs.join("\\n") : null) : result;
    process.stdout.write(JSON.stringify({ ok: true, result: answer, logs }));
  } catch (err) {
    process.stdout.write(JSON.stringify({ ok: false, error: String(err && err.message || err), logs }));
  }
});
`;

export interface JsEngineOptions {
  code: string;
  dataPayload: {
    rows: Array<Record<string, unknown>> | null;
    columns: string[] | null;
    /** Input name → decoded text (`texts`); `fileText` is derived from it. */
    texts?: Record<string, string>;
    /** Direct-caller override of the derived `fileText`. */
    fileText?: string | null;
    tables?: AnalysisTable[];
  };
  timeoutMs?: number;
}

/** The child's one JSON envelope as the engine result. */
function parseChildEnvelope(stdout: string): JsEngineResult {
  try {
    const msg = JSON.parse(stdout) as {
      ok: boolean;
      result?: unknown;
      error?: string;
      logs?: string[];
    };
    return msg.ok
      ? { ok: true, result: msg.result, logs: (msg.logs ?? []).slice(0, MAX_LOGS) }
      : {
          ok: false,
          error: `Analysis code threw: ${msg.error ?? "unknown error"}`,
          logs: (msg.logs ?? []).slice(0, MAX_LOGS)
        };
  } catch {
    return { ok: false, error: "Analysis sandbox returned an invalid result envelope." };
  }
}

/** Run model-authored JavaScript in the worker sandbox (fallback engine). */
export function runJsEngine(options: JsEngineOptions): Promise<JsEngineResult> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--permission", "--max-old-space-size=256", "-e", CHILD_SOURCE],
      {
        cwd: hostSpawnCwd(),
        env: {}
      }
    );

    let settled = false;
    const finish = (result: JsEngineResult) => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      resolve(result);
    };

    const timeoutMs = options.timeoutMs ?? ANALYSIS_TIMEOUT_MS;
    const killTimer = setTimeout(() => {
      finish({
        ok: false,
        error: `Analysis timed out after ${timeoutMs / 1000}s. Simplify the computation or sample the data.`
      });
    }, timeoutMs);

    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      if (stdout.length > 8 * 1024 * 1024) {
        finish({ ok: false, error: "Analysis output exceeded the sandbox limit." });
      }
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
      if (stderr.length > 256 * 1024) {
        finish({ ok: false, error: "Analysis diagnostics exceeded the sandbox limit." });
      }
    });

    child.on("error", (err) => {
      clearTimeout(killTimer);
      finish({ ok: false, error: `Analysis sandbox failed: ${err.message}` });
    });

    child.on("close", (code) => {
      clearTimeout(killTimer);
      if (settled) return;
      if (code !== 0) {
        finish({
          ok: false,
          error: `Analysis sandbox exited unexpectedly (code ${code}): ${stderr.trim() || "no diagnostics"}`
        });
        return;
      }
      finish(parseChildEnvelope(stdout));
    });

    childInput(child, "run-analysis-js").end(
      JSON.stringify({
        code: options.code,
        rows: options.dataPayload.rows,
        columns: options.dataPayload.columns,
        fileText: options.dataPayload.fileText ?? null,
        texts: options.dataPayload.texts ?? {},
        tables: options.dataPayload.tables ?? []
      })
    );
  });
}

/** Static JS sandbox lint shared by the dispatcher for fast rejection. */
export function lintJsAnalysisCode(code: string): string | null {
  for (const { re, label } of FORBIDDEN_PATTERNS) {
    if (re.test(code)) {
      return (
        `Analysis code must be self-contained JavaScript — ${label} is not available in the sandbox. ` +
        "Use plain JS over the provided rows/columns/dfs/fileText, or texts[name] for the text of each input."
      );
    }
  }
  return null;
}
