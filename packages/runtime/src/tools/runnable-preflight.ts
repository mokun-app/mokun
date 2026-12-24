import { existsSync } from "node:fs";
import path from "node:path";
import { describeUnavailable } from "../platform/run-user-command.js";
import { venvCreators, venvExecutable } from "../platform/venv-paths.js";
import { runCommandDetailed, tailOutput } from "./stack-bootstrap/run-command.js";
import { resolveNodeBin } from "./project-test-resolve.js";
import { pythonCompileRuns } from "./python-compile-targets.js";
import { opClass } from "../utils/learned-deadline.js";
import { truncateTrimmed } from "../utils/text-utils.js";

/**
 * Deadline until a preflight check has latency samples on this machine.
 * @provenance prior
 */
const PREFLIGHT_TIMEOUT_MS = 120_000;
/**
 * Cap: what a hung compile check may cost one post-write pass.
 * @provenance cap
 */
const PREFLIGHT_CEILING_MS = 300_000;

export type WorkspaceManifestKind = "cargo" | "go" | "python" | "swift" | "node";

export interface RunnablePreflightResult {
  check: string;
  success: boolean;
  skipped?: boolean;
  skipReason?: string;
  /** Skipped because it could not run, as against not applying or being deferred. */
  unavailable?: boolean;
  /** A finding reported for the model to judge; it does not fail the preflight. */
  note?: boolean;
  summary: string;
  output?: string;
}

const OUTPUT_MAX_CHARS = 1_200;
/** Detect a single primary manifest for lightweight compile checks. */
export function detectWorkspaceManifest(workspaceRoot: string): WorkspaceManifestKind | null {
  if (existsSync(path.join(workspaceRoot, "Cargo.toml"))) return "cargo";
  if (existsSync(path.join(workspaceRoot, "go.mod"))) return "go";
  if (existsSync(path.join(workspaceRoot, "Package.swift"))) return "swift";
  if (
    existsSync(path.join(workspaceRoot, venvExecutable(".venv", "python"))) ||
    existsSync(path.join(workspaceRoot, "pyproject.toml")) ||
    existsSync(path.join(workspaceRoot, "requirements.txt"))
  ) {
    return "python";
  }
  if (existsSync(path.join(workspaceRoot, "package.json"))) return "node";
  return null;
}

async function runPreflight(
  check: string,
  command: string,
  args: string[],
  workspaceRoot: string,
  priorMs = PREFLIGHT_TIMEOUT_MS,
  extraReadOnlyPaths: string[] = []
): Promise<RunnablePreflightResult> {
  // `check` is one of this file's fixed check names.
  const outcome = await runCommandDetailed(
    command,
    args,
    workspaceRoot,
    { key: opClass("preflight", check), priorMs, ceilingMs: PREFLIGHT_CEILING_MS },
    extraReadOnlyPaths
  );
  const result = outcome.result;
  if (!result) {
    const reason = describeUnavailable(command, outcome);
    return {
      check,
      success: true,
      skipped: true,
      skipReason: reason,
      unavailable: true,
      summary: `${check} skipped (${reason}).`
    };
  }
  const output = truncateTrimmed(tailOutput(result.stdout, result.stderr), OUTPUT_MAX_CHARS);
  return {
    check,
    success: result.code === 0,
    summary: result.code === 0 ? `${check} passed.` : `${check} failed.`,
    output
  };
}

/** A failed run over files the program does not reach: kept as a note. */
function asNote(result: RunnablePreflightResult): RunnablePreflightResult {
  if (result.success) return result;
  return {
    ...result,
    success: true,
    note: true,
    summary: `${result.check}: template files (tags where Python expects code) do not compile.`
  };
}

/** The project's own compiler (hoisted ones included); `npx` would fetch a foreign package. */
async function typescriptPreflight(
  workspaceRoot: string,
  tsconfig: string
): Promise<RunnablePreflightResult> {
  const check = "typescript-check";
  const tsc = resolveNodeBin(workspaceRoot, "tsc");
  if (!tsc) {
    const reason = "TypeScript is not installed in node_modules";
    return {
      check,
      success: true,
      skipped: true,
      skipReason: reason,
      unavailable: true,
      summary: `${check} skipped (${reason}).`
    };
  }
  // A hoisted `node_modules` sits above the project, which the sandbox must be told.
  return runPreflight(check, tsc, ["--noEmit", "-p", tsconfig], workspaceRoot, 90_000, [
    path.dirname(path.dirname(tsc))
  ]);
}

export interface RunnablePreflightOptions {
  workspaceRoot: string;
  /** When true, include heavier checks (swift build). Default false for post_write. */
  deep?: boolean;
}

/** Lightweight compile/check commands for post-save verification (cargo check, go vet, etc.). */
export async function runStackRunnablePreflight(
  options: RunnablePreflightOptions
): Promise<RunnablePreflightResult[]> {
  const manifest = detectWorkspaceManifest(options.workspaceRoot);
  if (!manifest) return [];

  switch (manifest) {
    case "cargo":
      return [await runPreflight("cargo-check", "cargo", ["check"], options.workspaceRoot)];
    case "go":
      return [await runPreflight("go-vet", "go", ["vet", "./..."], options.workspaceRoot, 90_000)];
    case "python": {
      const venvPython = venvExecutable(".venv", "python");
      const python = existsSync(path.join(options.workspaceRoot, venvPython))
        ? venvPython
        : venvCreators()[0]!.command;
      const results: RunnablePreflightResult[] = [];
      for (const run of await pythonCompileRuns(options.workspaceRoot)) {
        const result = await runPreflight(
          run.check,
          python,
          run.args,
          options.workspaceRoot,
          60_000
        );
        results.push(run.check === "python-compile" ? result : asNote(result));
      }
      return results;
    }
    case "node": {
      const tsconfig = ["tsconfig.json", "tsconfig.app.json"].find((rel) =>
        existsSync(path.join(options.workspaceRoot, rel))
      );
      if (!tsconfig) {
        return [
          {
            check: "typescript-preflight",
            success: true,
            skipped: true,
            skipReason: "no tsconfig",
            summary: "TypeScript preflight skipped (no tsconfig)."
          }
        ];
      }
      return [await typescriptPreflight(options.workspaceRoot, tsconfig)];
    }
    case "swift":
      if (!options.deep) {
        return [
          {
            check: "swift-preflight",
            success: true,
            skipped: true,
            skipReason: "deferred to milestone verify",
            summary: "Swift build deferred until milestone/final verify."
          }
        ];
      }
      return [await runPreflight("swift-build", "swift", ["build"], options.workspaceRoot)];
    default:
      return [];
  }
}

export function formatRunnablePreflightReport(results: RunnablePreflightResult[]): string {
  if (results.length === 0) {
    return JSON.stringify({
      success: true,
      summary: "No runnable preflight applicable for this workspace."
    });
  }
  const findings = results
    .filter((r) => !r.skipped && !r.success)
    .map((r) => ({
      severity: "error",
      message: r.summary,
      ...(r.output ? { detail: r.output } : {})
    }));
  const success = results.every((r) => r.skipped || r.success);
  // Nothing ran because nothing could: not a failure, and not a pass either.
  const notRun = results.every((r) => r.skipped) && results.some((r) => r.unavailable);
  return JSON.stringify(
    {
      success,
      ...(notRun ? { partial: true } : {}),
      ...(results.some((r) => r.note)
        ? {
            notes: results
              .filter((r) => r.note)
              .map((r) => ({ message: r.summary, ...(r.output ? { detail: r.output } : {}) }))
          }
        : {}),
      summary: success
        ? notRun
          ? `Runnable preflight did not run: ${results.map((r) => r.skipReason).join("; ")}.`
          : "Runnable preflight passed."
        : `Runnable preflight failed: ${results
            .filter((r) => !r.skipped && !r.success)
            .map((r) => r.check)
            .join(", ")}`,
      findings,
      checks: results.map((r) => ({
        check: r.check,
        success: r.success,
        skipped: r.skipped ?? false,
        summary: r.summary
      }))
    },
    null,
    2
  );
}

export async function workspaceRunnablePreflight(
  workspaceRoot: string,
  deep = false
): Promise<string> {
  const results = await runStackRunnablePreflight({ workspaceRoot, deep });
  return formatRunnablePreflightReport(results);
}
