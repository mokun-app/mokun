/**
 * Foreground wait of `shell_exec` before a still-running command becomes a
 * background task.
 *
 * The wait is the learned duration of commands of the same kind
 * (`utils/learned-deadline.ts`), starting at the generous cap until there is
 * evidence: a run that settles inside the wait returns its output at once, a
 * slow one costs the model extra turns. "Same kind" is structural — the
 * program of the first producing command plus its first subcommand-like
 * argument — never a table of tool names, and an output filter at the end of
 * a pipe never decides. A command the model bounds with a hard timeout waits
 * the cap: the model has declared that it ends.
 */

import path from "node:path";

import { canonicalizeSandboxPath } from "../../../../sandbox/cache-paths.js";
import { workspaceTrustKey } from "../../../../utils/trust-store-file.js";
import { parseShell, looseWords } from "../../../../sandbox/shell/shell-parse.js";
import { withoutGlobalOptions } from "../../../../sandbox/shell/shell-global-options.js";
import { skipAssignmentsAndWrappers } from "../../../../sandbox/shell/shell-string-carriers.js";
import {
  opClass,
  sharedLatencyModel,
  type LatencyModel,
  type OpClass
} from "../../../../utils/learned-deadline.js";
import type { ShellTask } from "./shell-task-manager.js";

/**
 * Lower clamp of a wait the model sets itself; the tool card states it.
 * @provenance contract
 */
const MIN_STARTUP_WAIT_MS = 100;
/**
 * The longest a call may hold the turn, and the wait before any run of a kind
 * was seen.
 * @provenance cap
 */
const MAX_STARTUP_WAIT_MS = 120_000;
/**
 * A learned wait never drops below this: a kind that usually takes 200 ms must
 * not background on its first slower run.
 * @provenance design
 */
const LEARNED_FLOOR_MS = 5_000;

/**
 * Roots whose canonical tag is memoised; the map is emptied when full.
 * @provenance cap
 */
const MAX_MEMOISED_ROOTS = 64;
const workspaceTags = new Map<string, string>();

const OUTLIVED_BOUNDS = { floorMs: 1, ceilingMs: 1, priorMs: 1 };

/** Builtins that only set up the shell for the command that follows. */
const SETUP_BUILTINS = new Set(["cd", "pushd", "popd", "export", "unset", "source", ".", "set"]);
const COMMAND_OPERATORS = new Set(["|", "|&", "&&", "||", ";", "&"]);

/**
 * Model-facing `startup_wait_ms` description. The default is learned, so only
 * the clamp range is a number.
 */
export function describeShellStartupWaitParam(): string {
  return (
    `Optional foreground wait before auto-backgrounding (${MIN_STARTUP_WAIT_MS}-${MAX_STARTUP_WAIT_MS} ms). ` +
    "Default: the maximum when timeout_ms is set (the command ends by then or is killed), else how long earlier commands of the same kind took on this machine, up to the maximum until that is known."
  );
}

function wordsOfFirstProducer(command: string): string[] {
  const parse = parseShell(command);
  if (!parse.ok) {
    const words = looseWords(command).map((word) => word.text);
    const end = words.findIndex((word) => COMMAND_OPERATORS.has(word));
    return end < 0 ? words : words.slice(0, end);
  }
  for (const unit of parse.units) {
    if (unit.kind !== "command") continue;
    const texts = unit.words
      .filter((word) => (word.role === "name" || word.role === "arg") && !word.expands)
      .map((word) => word.text);
    const start = skipAssignmentsAndWrappers(texts, 0);
    const program = texts[start];
    if (program === undefined || SETUP_BUILTINS.has(program)) continue;
    return texts.slice(start);
  }
  return [];
}

const IDENTIFIER = /^[A-Za-z][\w:-]*$/;
const SCRIPT_OPERAND = /^[^\s]*[./][^\s]*$/;

/**
 * `program` plus up to two following identifier words (`npm:run:dev`,
 * `docker:compose:up`) of the first producing command. Global options are
 * dropped by the shared declaration, other flags are skipped, and the first
 * word that is not an identifier (path, glob, number) ends the key. A script
 * operand (`manage.py`) is kept by name and does not use up an identifier slot.
 */
export function shellKind(command: string): string {
  const argv = withoutGlobalOptions(wordsOfFirstProducer(command));
  const program = path.basename(argv[0] ?? "").toLowerCase();
  const picked: string[] = [];
  let scripts = 0;
  for (const word of argv.slice(1)) {
    if (word.startsWith("-")) continue;
    if (IDENTIFIER.test(word)) {
      if (picked.length - scripts >= 2) break;
      picked.push(word);
    } else if (picked.length === 0 && SCRIPT_OPERAND.test(word) && !word.startsWith(".")) {
      picked.push(path.basename(word));
      scripts += 1;
    } else break;
  }
  return [program, ...picked].join(":");
}

/** Short stable identity of a workspace: durations belong to a project, not to the machine. */
function workspaceTag(workspaceRoot: string): string {
  let tag = workspaceTags.get(workspaceRoot);
  if (tag === undefined) {
    if (workspaceTags.size >= MAX_MEMOISED_ROOTS) workspaceTags.clear();
    tag = workspaceTrustKey(canonicalizeSandboxPath(workspaceRoot));
    workspaceTags.set(workspaceRoot, tag);
  }
  return tag;
}

export function shellDurationKey(command: string, workspaceRoot: string): OpClass {
  return opClass("shell", workspaceTag(workspaceRoot), shellKind(command));
}

/** Streak of runs of the kind that were still running when their wait ended and had no settled run to show for it. */
function outlivedKey(command: string, workspaceRoot: string): OpClass {
  return opClass("shell-outlived", workspaceTag(workspaceRoot), shellKind(command));
}

/** Every settled foreground run of the workspace, whatever its kind. */
function poolKey(workspaceRoot: string): OpClass {
  return opClass("shell-pool", workspaceTag(workspaceRoot));
}

/** The wait a series' own evidence supports; undefined without a settled run. */
function waitFromSamples(model: LatencyModel, key: OpClass): number | undefined {
  const resolved = model.resolve(key, {
    floorMs: LEARNED_FLOOR_MS,
    ceilingMs: MAX_STARTUP_WAIT_MS,
    priorMs: MAX_STARTUP_WAIT_MS
  });
  if (resolved.basis === "learned") return resolved.ms;
  const earlyMs = model.worstCaseMs(key);
  return earlyMs === undefined
    ? undefined
    : Math.min(MAX_STARTUP_WAIT_MS, Math.max(LEARNED_FLOOR_MS, earlyMs));
}

/** What the model stated about one `shell_exec` call. */
export interface ShellWaitDeclarations {
  /** `startup_wait_ms`: the foreground wait itself. */
  startupWaitMs?: number;
  /** `timeout_ms`: the hard timeout, so the command ends by then (by itself or killed). */
  timeoutMs?: number;
}

/**
 * Resolve the foreground wait for shell_exec. An explicit wait wins. A hard
 * timeout is the model's declaration that the command ends, so the wait is the
 * cap: a run that settles or is killed before it returns in the foreground
 * instead of costing a turn per background wait. Without a declaration, in
 * order of evidence: the kind's own settled runs (the estimator's headroom over
 * the slowest), then what settled commands of this workspace have needed (the
 * headroom over the slowest: an unseen kind gets as much patience as the
 * slowest settled command here, because finite commands dominate and only a
 * rare endless or input-waiting one pays the long wait once), then the cap in
 * a workspace with no history. A kind that had no settled run and was still
 * running when its wait ended is retried once at the cap, and once more only if
 * it outlived that: then, or when it outlived the cap with settled runs,
 * waiting cannot help and the wait is the floor, declaration or not.
 */
export function resolveShellStartupWaitMs(
  command: string,
  workspaceRoot: string,
  declared: ShellWaitDeclarations = {},
  model: LatencyModel = sharedLatencyModel()
): number {
  const explicitMs = declared.startupWaitMs;
  if (typeof explicitMs === "number" && Number.isFinite(explicitMs)) {
    return Math.max(MIN_STARTUP_WAIT_MS, Math.min(MAX_STARTUP_WAIT_MS, Math.floor(explicitMs)));
  }
  const own = waitFromSamples(model, shellDurationKey(command, workspaceRoot));
  const guessed = own ?? waitFromSamples(model, poolKey(workspaceRoot)) ?? MAX_STARTUP_WAIT_MS;
  const bounded = typeof declared.timeoutMs === "number" && Number.isFinite(declared.timeoutMs);
  const strikes = model.resolve(outlivedKey(command, workspaceRoot), OUTLIVED_BOUNDS).backoff;
  if (strikes === 0) return bounded ? MAX_STARTUP_WAIT_MS : guessed;
  if (own === undefined && guessed < MAX_STARTUP_WAIT_MS && strikes === 1)
    return MAX_STARTUP_WAIT_MS;
  return LEARNED_FLOOR_MS;
}

/**
 * Learn from a settled `shell_exec` run. Only a command that ended by itself is
 * a sample: a task still running, killed or timed out says nothing about how
 * long its kind takes, and `shell_start` runs are deliberate services. A run
 * settling inside the cap also ends the kind's outlived streak and joins the
 * workspace pool; a slower one is a sample of its kind only.
 */
export function observeShellRun(
  task: Pick<ShellTask, "command" | "origin" | "status" | "startedAt" | "endedAt">,
  workspaceRoot: string,
  model: LatencyModel = sharedLatencyModel()
): void {
  if (task.origin !== "exec" || task.endedAt === undefined) return;
  if (task.status !== "completed" && task.status !== "failed") return;
  const durationMs = task.endedAt - task.startedAt;
  model.record(shellDurationKey(task.command, workspaceRoot), durationMs, "ok");
  if (durationMs > MAX_STARTUP_WAIT_MS) return;
  model.record(poolKey(workspaceRoot), durationMs, "ok");
  model.record(outlivedKey(task.command, workspaceRoot), 1, "ok");
}

/**
 * The foreground wait ended with the command still running. That counts as
 * evidence only when the kind has no settled run (nothing says how long it
 * takes) or the wait was already the cap; a kind with settled runs that merely
 * outlived a shorter wait will settle and be sampled.
 */
export function noteShellOutlivedWait(
  command: string,
  workspaceRoot: string,
  waitMs: number,
  model: LatencyModel = sharedLatencyModel()
): void {
  const hasRuns = model.worstCaseMs(shellDurationKey(command, workspaceRoot)) !== undefined;
  if (hasRuns && waitMs < MAX_STARTUP_WAIT_MS) return;
  model.record(outlivedKey(command, workspaceRoot), 1, "timeout");
}
