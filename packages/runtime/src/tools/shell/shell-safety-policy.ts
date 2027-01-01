/**
 * Shell safety plane — destructive commands and secret exposure.
 *
 * Every `shell_exec` is risk `medium`, so without this plane `rm -rf ~/projects`
 * and `ls` would raise the same prompt. Threat model: accidents and prompt
 * injection, with `rm -rf` and API-key leaks named explicitly.
 *
 * Every verdict is an ask with a visible warning, never a refusal:
 * `rm -rf node_modules` is everyday work and detection of destructive intent
 * is heuristic, so the answer has to be answerable.
 *
 * Two things this plane is NOT:
 *  - a sandbox. A determined attacker can spell any command differently. This
 *    catches accidents and the obvious injection, which is what it is for. The
 *    boundary for credential files is the OS sandbox (`sandbox/
 *    credential-deny.ts`); with one active, naming a credential file in the
 *    project raises no dialog, and this classification is only the courtesy
 *    that remains when there is no sandbox.
 *  - a secret scanner. `looksLikeSecretAssignment` recognises shapes, not
 *    secrets.
 */

import path from "node:path";

import { phrase, renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";
import type { StepProseKey } from "../../display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { expandShellCommandSegments } from "../../sandbox/shell/shell-command-segments.js";
import { heredocDataLines, pipelineCodeReason } from "./shell-pipeline-code.js";
import { shellWords } from "../../sandbox/shell/shell-words.js";
import { linkedWorktreeCommonDir } from "../../sandbox/git-protected-paths.js";
import { workspaceEntryRemovals } from "./shell-workspace-removal.js";
import { argvDestructiveReason } from "../../sandbox/shell/shell-safety-commands.js";
import { stdinStatementReason } from "../../sandbox/shell/shell-safety-statements.js";
import { pipedStatementReason } from "../../sandbox/shell/shell-safety-statements.js";
import { heredocStatementReason } from "../../sandbox/shell/shell-safety-statements.js";
import {
  credentialFileReason,
  dumpsEnvironment,
  looksLikeSecretAssignment,
  secretCommandReason
} from "./shell-secret-exposure.js";
import { targetScope, type ShellSafetyScope } from "./shell-target-scope.js";
import type { ShellSafetyLevel } from "../../contracts/permission-types.js";

export interface ShellSafetyVerdict {
  level: ShellSafetyLevel;
  scope: ShellSafetyScope;
  /** The segment that triggered it, for the prompt and the trace. */
  matched: string;
  /** Short reason in the base language (the model-facing block quotes it). */
  reason: string;
  /** The catalog phrase `reason` renders — the dialog shows it in the UI language. */
  reasonPhrase?: DisplayPhrase;
  /** The segment names a credential file, which the OS sandbox closes to the shell. */
  credentialFile?: true;
  /** The only destructive parts remove entries below the workspace root or tables of a scratch database (`shell-workspace-removal.ts`). */
  workspaceRemoval?: true;
}

/** Where the chat's shell starts and what it may write beyond the workspace (its working folder and granted folders). */
export interface ShellReach {
  /** The directory the chat's shell starts in; the workspace root when absent. */
  startDirectory?: string | undefined;
  /** The call's own `working_directory`, read from the start directory. */
  workingDirectory?: string | undefined;
  writeRoots?: readonly string[] | undefined;
  /** The chat's own scratch folder, from the workspace root. */
  scratchFolder?: string | undefined;
}

function reasonOf(key: StepProseKey): Pick<ShellSafetyVerdict, "reason" | "reasonPhrase"> {
  const reasonPhrase = phrase(key);
  return { reason: renderBasePhrase(reasonPhrase), reasonPhrase };
}

const WRITE_REDIRECT_RE = />>?\s*[^\s|&;]+/;

function destructiveVerdict(
  matched: string,
  reason: StepProseKey,
  writable: readonly string[]
): ShellSafetyVerdict {
  return {
    level: "destructive",
    scope: targetScope(matched, writable),
    matched,
    ...reasonOf(reason)
  };
}

/** The first way the line would expose a secret: an environment dump, a credential tool or variable, a credential file. */
function secretExposureVerdict(
  trimmed: string,
  {
    candidates,
    pipelines,
    dataLines
  }: {
    candidates: readonly string[];
    pipelines: readonly string[];
    dataLines: ReadonlySet<string>;
  },
  writable: readonly string[]
): ShellSafetyVerdict | undefined {
  const exposure = (matched: string, reason: StepProseKey, credentialFile?: true) => ({
    level: "secret_exposure" as const,
    scope: targetScope(matched, writable),
    matched,
    ...reasonOf(reason),
    ...(credentialFile ? { credentialFile } : {})
  });
  for (const pipeline of pipelines) {
    if (dumpsEnvironment(pipeline)) return exposure(pipeline, "ask.safety_reason.dumps_env");
  }
  const piped = shellWords(trimmed).some((word) => word.text === "|");
  for (const segment of candidates) {
    const reason = dataLines.has(segment.trim()) ? null : secretCommandReason(segment);
    if (reason) return exposure(segment, reason);
    const fileReason = credentialFileReason(segment, piped);
    if (fileReason) return exposure(segment, fileReason, true);
  }
  return undefined;
}

/**
 * Classify one shell command.
 *
 * Segment-wise, like `isShellCommandAllowed`: a compound command is exactly as
 * dangerous as its most dangerous part. Every rule reads the parsed command (the
 * program and its own arguments); the same words as another program's argument
 * are data. Code in other languages (`python -c`, `node -e`) and a program named
 * by an expansion (`$RM -rf x`) are not read: the OS sandbox is the boundary there.
 */
export function classifyShellSafety(
  command: string,
  workspaceRoot: string,
  reach: ShellReach = {}
): ShellSafetyVerdict {
  // A linked worktree's git dir is a write root of the sandbox too: a delete there is not held.
  const worktreeGitDir = linkedWorktreeCommonDir(workspaceRoot);
  const writable = [
    path.resolve(workspaceRoot),
    ...(reach.writeRoots ?? []),
    ...(worktreeGitDir ? [worktreeGitDir] : [])
  ];
  const none: ShellSafetyVerdict = { level: "none", scope: "unknown", matched: "", reason: "" };
  const trimmed = command.trim();
  if (!trimmed) return none;

  // Expanded: a compound command is as dangerous as its most dangerous part,
  // and that part may sit inside a substitution — `echo $(rm -rf ~)`.
  const segments = expandShellCommandSegments(trimmed);
  const candidates = segments.length > 0 ? segments : [trimmed];
  const dataLines = heredocDataLines(trimmed);
  const commands = candidates.filter((segment) => !dataLines.has(segment.trim()));
  const pipelines = expandShellCommandSegments(trimmed, { splitPipes: false }).filter(
    (pipeline) => !dataLines.has(pipeline.trim())
  );

  for (const pipeline of pipelines) {
    const reason = pipelineCodeReason(pipeline);
    if (reason) return destructiveVerdict(pipeline, reason, writable);
  }

  // Writing a credential-shaped literal into a file — the one hard block.
  for (const segment of candidates) {
    if (WRITE_REDIRECT_RE.test(segment) && looksLikeSecretAssignment(segment)) {
      return {
        level: "secret_write",
        scope: targetScope(segment, writable),
        matched: segment,
        ...reasonOf("ask.safety_reason.secret_into_file")
      };
    }
  }

  // A delete of workspace entries is the least finding: any other part of the line outranks it.
  const removals = workspaceEntryRemovals(trimmed, workspaceRoot, {
    cwd: path.resolve(reach.startDirectory ?? workspaceRoot, reach.workingDirectory ?? "."),
    scratchFolder: reach.scratchFolder
  });
  let removal: ShellSafetyVerdict | undefined;
  for (const segment of commands) {
    const reason = argvDestructiveReason(segment);
    if (!reason) continue;
    const verdict = destructiveVerdict(segment, reason, writable);
    if (!removals.has(segment)) return verdict;
    removal ??= { ...verdict, workspaceRemoval: true };
  }
  const fed = pipedStatementReason(trimmed) ?? heredocStatementReason(trimmed);
  if (fed) return destructiveVerdict(fed.matched, fed.reason, writable);

  const exposure = secretExposureVerdict(trimmed, { candidates, pipelines, dataLines }, writable);
  return exposure ?? removal ?? none;
}

const SAFETY_SEVERITY: Record<ShellSafetyLevel, number> = {
  none: 0,
  secret_exposure: 1,
  destructive: 2,
  secret_write: 3
};

/**
 * Classify text written to a running task's stdin. Input to an interactive
 * shell/REPL is executed line by line, so each line is classified as a
 * command and the most severe verdict wins — stdin is not a side door past
 * the classification `shell_exec` gets.
 */
export function classifyShellStdinSafety(input: string, workspaceRoot: string): ShellSafetyVerdict {
  let worst = classifyShellSafety("", workspaceRoot);
  for (const line of input.split(/\r?\n/)) {
    const verdict = classifyShellSafety(line, workspaceRoot);
    if (SAFETY_SEVERITY[verdict.level] > SAFETY_SEVERITY[worst.level]) worst = verdict;
  }
  // The reader of stdin is unknown (it may be a database shell), so a bare
  // statement line counts as one.
  const statement = stdinStatementReason(input);
  if (statement && SAFETY_SEVERITY.destructive > SAFETY_SEVERITY[worst.level]) {
    return destructiveVerdict(input.trim(), statement, [path.resolve(workspaceRoot)]);
  }
  return worst;
}

/**
 * May this command ever be remembered as "always allow"?
 *
 * No, for anything this plane flags. Habituation is the actual risk with a
 * destructive command: the danger is not the first prompt, it is the fiftieth
 * click. A permanent allowance removes exactly the moment that protects you.
 */
export function isPermanentlyAllowable(verdict: ShellSafetyVerdict): boolean {
  return verdict.level === "none";
}

/**
 * When OS sandbox is active, path-escape destructives are structurally blocked —
 * demote to telemetry-only (no permission prompt). So is a plain `rm` of
 * entries below the workspace root: the sandbox bounds it and the shell
 * snapshot restores what git tracks or would track. A dropped table in a database
 * of the chat's scratch folder is the agent's own file. Secret write and every
 * other in-workspace destructive still require human confirmation.
 *
 * A credential file named inside the project needs no dialog either: the
 * sandbox denies reading it however the command is spelled, and the user is
 * asked at the escalation instead. The classification is a courtesy, never the
 * boundary: it stays the best available guard without a sandbox, and for a
 * credential file outside the project (the sandbox grants no read roots there)
 * and for the other secret patterns (environment dumps, keychain tools), which
 * the sandbox does not close.
 */
export function isShellSafetyPromptRequired(
  verdict: ShellSafetyVerdict,
  osSandboxActive: boolean
): boolean {
  if (verdict.level === "none") return false;
  if (verdict.level === "secret_write") return true;
  if (
    osSandboxActive &&
    verdict.level === "destructive" &&
    (verdict.scope === "outside_workspace" || verdict.workspaceRemoval === true)
  ) {
    return false;
  }
  if (
    osSandboxActive &&
    verdict.level === "secret_exposure" &&
    verdict.credentialFile === true &&
    verdict.scope !== "outside_workspace"
  ) {
    return false;
  }
  return true;
}

/** Effective flag for permission UI — false when sandbox demotes the verdict. */
export function isShellSafetyFlagged(
  verdict: ShellSafetyVerdict,
  osSandboxActive: boolean
): boolean {
  return isShellSafetyPromptRequired(verdict, osSandboxActive);
}

/** The dialog's warning as a catalog phrase; undefined when nothing was flagged. */
export function shellSafetyWarningPhrase(verdict: ShellSafetyVerdict): DisplayPhrase | undefined {
  if (verdict.level === "none") return undefined;
  const where =
    verdict.scope === "outside_workspace"
      ? "_outside"
      : verdict.scope === "inside_workspace"
        ? "_inside"
        : "";
  return phrase(`ask.safety.${verdict.level}${where}` as StepProseKey, {
    reason: verdict.reasonPhrase ?? textPhrase(verdict.reason)
  });
}

/**
 * Warning line for the confirmation dialog in the base language (the
 * model-facing shell-safety block quotes it). Empty when nothing was flagged.
 */
export function buildShellSafetyWarning(verdict: ShellSafetyVerdict): string {
  const warning = shellSafetyWarningPhrase(verdict);
  return warning ? renderBasePhrase(warning) : "";
}

export type { ShellSafetyLevel };
