import { existsSync } from "node:fs";
import path from "node:path";
import { describeUnavailable } from "../platform/run-user-command.js";
import { venvCreators, venvExecutable } from "../platform/venv-paths.js";
import { runCommandDetailed, tailOutput } from "./stack-bootstrap/run-command.js";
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
  priorMs = PREFLIGHT_TIMEOUT_MS
): Promise<RunnablePreflightResult> {
  // `check` is one of this file's fixed check names.
  const outcome = await runCommandDetailed(command, args, workspaceRoot, {
    key: opClass("preflight", check),
    priorMs,
    ceilingMs: PREFLIGHT_CEILING_MS
  });
  const result = outcome.result;
  if (!result) {
    const reason = describeUnavailable(command, outcome);
    return {
      check,
      success: true,
      skipped: true,
      skipReason: reason,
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
      // Warnings are not compile failures, and a fresh tree (no .pyc cache) prints
      // them all: without `-W ignore` they push the errors out of the capped
      // excerpt, so a baseline tree and the workspace stop being comparable.
      const args = ["-W", "ignore", "-m", "compileall", "-q", "src", "app", "lib", "tests"];
      return [await runPreflight("python-compile", python, args, options.workspaceRoot, 60_000)];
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
      const localTsc = path.join(options.workspaceRoot, "node_modules", ".bin", "tsc");
      const command = existsSync(localTsc) ? localTsc : "npx";
      const args = existsSync(localTsc)
        ? ["--noEmit", "-p", tsconfig]
        : ["tsc", "--noEmit", "-p", tsconfig];
      return [await runPreflight("typescript-check", command, args, options.workspaceRoot, 90_000)];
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
  return JSON.stringify(
    {
      success,
      summary: success
        ? "Runnable preflight passed."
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
