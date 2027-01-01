/**
 * The TypeScript check: `tsc --noEmit` through the project's own compiler.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { gitChangedFiles } from "../../workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { sizedCheckBounds } from "../check-size-deadline.js";
import {
  CHECK_CEILING_MS,
  SPAWN_TIMEOUT_MS,
  checkDeadline,
  runCommand,
  timedCheck,
  truncateOutput,
  unavailableCheck,
  type LintCheckResult
} from "./check-common.js";

const TYPESCRIPT_SOURCE = /\.[cm]?tsx?$/i;

/**
 * A solution tsconfig (`references`, no files of its own) gives a plain
 * `tsc --noEmit` nothing to check: it passes without reading a source file.
 * The compiler's own resolved config says so; only then is the build mode used.
 */
async function isSolutionConfig(
  localTsc: string,
  workspaceRoot: string,
  tsconfig: string,
  deadline: ReturnType<typeof checkDeadline>
): Promise<boolean> {
  if (!/"references"\s*:/.test(readFileSync(tsconfig, "utf8"))) return false;
  const shown = (await runCommand(localTsc, ["--showConfig"], workspaceRoot, deadline)).result;
  if (!shown || shown.code !== 0) return false;
  try {
    const config = JSON.parse(shown.stdout) as { files?: unknown[]; references?: unknown[] };
    return (config.references?.length ?? 0) > 0 && (config.files?.length ?? 0) === 0;
  } catch (error) {
    noteSuppressedError("typescript.typescript.isSolutionConfig", error, "probe");
    return false;
  }
}

/**
 * `paths`: the files being verified, else the changed ones git names. Without a tsconfig the check does not
 * apply when none of them is TypeScript; TypeScript left unchecked stays open.
 */
export async function runTypecheck(
  workspaceRoot: string,
  paths?: readonly string[]
): Promise<LintCheckResult> {
  return timedCheck("typecheck", async () => {
    const tsconfig = path.join(workspaceRoot, "tsconfig.json");
    if (!existsSync(tsconfig)) {
      const scope = paths ?? (await gitChangedFiles(workspaceRoot));
      const typescriptInScope =
        (paths === undefined && scope.length === 0) || scope.some((p) => TYPESCRIPT_SOURCE.test(p));
      return {
        check: "typecheck",
        success: true,
        skipped: true,
        skipReason: "no tsconfig.json",
        ...(typescriptInScope ? {} : { notApplicable: true }),
        output: "",
        durationMs: 0
      };
    }
    const localTsc = path.join(workspaceRoot, "node_modules", ".bin", "tsc");
    if (!existsSync(localTsc)) {
      return {
        check: "typecheck",
        success: true,
        skipped: true,
        skipReason: "typecheck unavailable: TypeScript is not installed in node_modules",
        output: "",
        durationMs: 0
      };
    }
    const size = await sizedCheckBounds(
      workspaceRoot,
      undefined,
      SPAWN_TIMEOUT_MS,
      CHECK_CEILING_MS
    );
    const deadline = checkDeadline("typecheck", size.priorMs, size.ceilingMs, size.sizeClass);
    const buildMode = await isSolutionConfig(localTsc, workspaceRoot, tsconfig, deadline);
    const outcome = await runCommand(
      localTsc,
      buildMode ? ["-b", "--noEmit", "--pretty", "false"] : ["--noEmit", "--pretty", "false"],
      workspaceRoot,
      deadline
    );
    const result = outcome.result;
    if (!result) return unavailableCheck("typecheck", "tsc", outcome);
    const output = truncateOutput(`${result.stdout}\n${result.stderr}`.trim());
    return {
      check: "typecheck",
      success: result.code === 0,
      output: output || "(no output)",
      durationMs: 0
    };
  });
}
