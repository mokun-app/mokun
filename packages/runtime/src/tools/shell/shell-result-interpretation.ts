import { endsInNestedPipeline } from "./shell-nested-pipeline.js";
import { parseShell } from "../../sandbox/shell/shell-parse.js";
import { truncate } from "../../utils/text-utils.js";
import { commandLineWords, commandOf } from "../../sandbox/shell/shell-safety-commands.js";
import { isSeatbeltDenialLine } from "../../sandbox/denial-signatures.js";
import type { ShellTask } from "./shell-task-types.js";
import { interpretSkillBuildShellResult } from "./skill-recovery-report.js";

/** The command words of every simple command in `command`, read from the one shell parse. */
function commandLines(command: string): Array<NonNullable<ReturnType<typeof commandOf>>> {
  const parse = parseShell(command);
  const texts = parse.ok
    ? parse.units.filter((unit) => unit.kind === "command").map((unit) => unit.text)
    : [command];
  return texts.flatMap((text) => commandOf(commandLineWords(text)) ?? []);
}

/** The program the last simple command of `command` runs (lowercased basename). */
function extractShellCommandBase(command: string): string {
  return commandLines(command).at(-1)?.word ?? "";
}

/** Pull a short failure catalog from common test runners across supported ecosystems. */
export function extractTestFailureCatalog(output: string, limit = 8): string[] {
  const lines = output.split(/\r?\n/);
  const failures: string[] = [];
  const seen = new Set<string>();

  const push = (raw: string): void => {
    const line = raw.trim().replace(/\s+/g, " ");
    if (!line || seen.has(line)) return;
    seen.add(line);
    failures.push(truncate(line, 160, "…"));
  };

  for (const line of lines) {
    if (failures.length >= limit) break;
    const pytest =
      line.match(/^(?:FAILED|ERROR)\s+(\S+(?:::[\w[\].-]+)?)/) || line.match(/^\s*E\s+(.+)$/);
    if (pytest?.[1]) {
      push(pytest[1]);
      continue;
    }
    const node =
      line.match(/^\s*[×x✗✖]\s+(.+)$/) ||
      line.match(/^\s*FAIL\s+(.+)$/) ||
      line.match(/^\s*\d+\)\s+(.+)$/);
    if (node?.[1]) push(node[1]);
    const ecosystem =
      line.match(/^--- FAIL:\s+(\S+)/) ||
      line.match(/^----\s+(.+?)\s+stdout\s+----$/) ||
      line.match(/^Test Case ['"](.+?)['"] failed/) ||
      line.match(/^\s*Failed\s+(.+?)(?:\s+\[[^\]]+\])?$/) ||
      line.match(/^\s*(.+?\s+>\s+.+?)\s+FAILED$/) ||
      line.match(/^\s*\(fail\)\s+(.+)$/) ||
      line.match(/^\s*(.+?)\s+\.\.\.\s+FAILED(?:\s|$)/) ||
      line.match(/^\s*(\S+\.\S+?)(?::\d+)?(?:\(.*?\))?\s+.*<<< FAILURE!/);
    if (ecosystem?.[1]) push(ecosystem[1]);
  }

  // Pytest summary line: "FAILED tests/foo.py::test_bar - AssertionError"
  if (failures.length === 0) {
    for (const line of lines) {
      if (failures.length >= limit) break;
      const m = line.match(/^FAILED\s+(.+)$/);
      if (m?.[1]) push(m[1]);
    }
  }
  return failures;
}

/** Programs that are a test runner whatever they are asked (`mvn` and `gradle` run tests inside build lifecycles). */
const TEST_RUNNER_PROGRAMS = new Set([
  "pytest",
  "py.test",
  "vitest",
  "jest",
  "mocha",
  "gradle",
  "gradlew",
  "mvn",
  "mvnw"
]);

/** Toolchains that run tests only through their `test` subcommand; `go build` / `cargo run` output is not a test report. */
const SUBCOMMAND_TEST_PROGRAMS = new Set(["go", "cargo", "swift", "dotnet", "deno"]);

const SCRIPT_RUNNERS = new Set(["npm", "pnpm", "yarn", "bun"]);

/** The subcommand of a toolchain call: its first argument that is not a flag or a `+toolchain` pick. */
function subcommandOf(args: readonly string[]): string | undefined {
  return args.find((arg) => !arg.startsWith("-") && !arg.startsWith("+"));
}

/** The command line runs a test: its last program is a runner, or any command invokes `pytest`, `node --test`, a runner through `npx` or a package manager's `test` script. */
export function isTestCommand(command: string): boolean {
  const lines = commandLines(command);
  const last = lines.at(-1);
  if (TEST_RUNNER_PROGRAMS.has(last?.word ?? "")) return true;
  if (last && SUBCOMMAND_TEST_PROGRAMS.has(last.word) && subcommandOf(last.args) === "test") {
    return true;
  }
  return lines.some(({ word, args }) => {
    if (word.startsWith("python")) return args[0] === "-m" && args[1] === "pytest";
    if (word === "node") return args.includes("--test");
    if (word === "npx" || word === "bunx")
      return TEST_RUNNER_PROGRAMS.has(subcommandOf(args) ?? "");
    if (!SCRIPT_RUNNERS.has(word)) return false;
    return args[0] === "test" || (args[0] === "run" && /^test(?::|$)/.test(args[1] ?? ""));
  });
}

/** True when the entire output is Seatbelt/sandbox denials (command never ran). */
export function outputIsOsSandboxDenialOnly(output: string): boolean {
  const lines = output
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length > 0 && lines.every(isSeatbeltDenialLine);
}

/**
 * The task ran a program to its own end: it exited with a status of its own.
 * A spawn failure, a kill (the model's, the harness's, a timeout), a signal
 * death and a command the sandbox never let run are not the program's report.
 */
export function reportsProgramExit(
  task: Pick<ShellTask, "status" | "exitCode">,
  outputText: string
): boolean {
  return (
    (task.status === "completed" || task.status === "failed") &&
    typeof task.exitCode === "number" &&
    !outputIsOsSandboxDenialOnly(outputText.trim())
  );
}

const SIGPIPE_EXIT_CODE = 128 + 13; // @provenance external POSIX shell: 128 + signal number (SIGPIPE = 13)

/** Programs whose exit 1 answers a question ("no match", "they differ") instead of reporting a failure. */
const EXIT_ONE_ANSWERS = new Map<string, string>([
  ["grep", "no matches"],
  ["egrep", "no matches"],
  ["fgrep", "no matches"],
  ["rg", "no matches"],
  ["ag", "no matches"],
  ["ack", "no matches"],
  ["diff", "files differ"],
  ["cmp", "files differ"]
]);

/** Stages that only reshape their stdin; behind a search they read no file that could fail. */
const PIPE_FILTERS = new Set("head tail sort uniq wc cut tr nl column".split(" "));

/**
 * What a final exit 1 means when the last pipeline starts with a search or
 * comparison program and goes on through searches or plain filters. `pipefail`
 * reports the rightmost failing stage, so `grep x f | head` exits 1 when grep
 * found nothing. A first stage that reads a file of its own (`cat f | grep x`)
 * may be the one that failed, and a pipeline that only ran after `&&` may carry
 * an earlier statement's 1, so neither qualifies — except behind `cd` steps
 * alone, which only pick the folder the search runs in.
 */
function exitOneAnswer(command: string): string | undefined {
  const parse = parseShell(command);
  const last = parse.units.at(-1);
  if (!parse.ok || !last) return undefined;
  const stages = parse.units.filter((unit) => unit.pipeline === last.pipeline);
  const joined = stages[0]!.connector;
  if (joined === "&&" && !onlyFolderStepsBefore(parse.units, stages[0]!)) return undefined;
  if (joined !== null && joined !== ";" && joined !== "\n" && joined !== "||" && joined !== "&&") {
    return undefined;
  }
  const words = stages.map((unit) =>
    unit.kind === "command" ? commandOf(commandLineWords(unit.text))?.word : undefined
  );
  const [first, ...rest] = words;
  if (!first || !EXIT_ONE_ANSWERS.has(first)) return undefined;
  if (rest.some((word) => !word || !(EXIT_ONE_ANSWERS.has(word) || PIPE_FILTERS.has(word)))) {
    return undefined;
  }
  return EXIT_ONE_ANSWERS.get(first);
}

/** Whether every statement before `first` is a plain `cd`, chained by `&&`. */
function onlyFolderStepsBefore(
  units: ReturnType<typeof parseShell>["units"],
  first: (typeof units)[number]
): boolean {
  const before = units.slice(0, units.indexOf(first));
  return (
    before.length > 0 &&
    before.every(
      (unit, index) =>
        unit.kind === "command" &&
        (index === 0 ? unit.connector === null : unit.connector === "&&") &&
        commandOf(commandLineWords(unit.text))?.word === "cd"
    )
  );
}

/**
 * `stdoutHadOutput` is the spawn fact that standard output carried at least one
 * non-empty line (`ShellTask.printedStdout`); only a transport that keeps the two
 * streams apart knows it, and `undefined` is "not known", never "had output".
 */
export function interpretShellCommandResult(
  command: string,
  exitCode: number,
  output?: string,
  stdoutHadOutput?: boolean
): { isError: boolean; message?: string } {
  const base = extractShellCommandBase(command);
  const outputText = output?.trim() ?? "";
  if (outputText) {
    // Skill scripts report through the structured recovery contract; without it
    // they are ordinary commands judged by exit code.
    const build = interpretSkillBuildShellResult(command, exitCode, outputText);
    if (!build.isError && exitCode !== 0) {
      return {
        isError: false,
        ...(build.message ? { message: build.message } : {})
      };
    }
  }

  if (base === "diff" && exitCode === 1) {
    return { isError: false, message: "files differ" };
  }
  if ((base === "test" || base === "[") && exitCode === 1) {
    return { isError: false, message: "condition is false" };
  }
  // `find` exits 1 both when it could not read some directory (its hits still
  // print) and when it found nothing to look at (missing start point, bad
  // predicate); only printed results tell the two apart, never its messages.
  if (base === "find" && exitCode === 1 && stdoutHadOutput === true) {
    return { isError: false, message: "some directories were inaccessible" };
  }

  const answer = exitCode === 1 ? exitOneAnswer(command) : undefined;
  if (answer) return { isError: false, message: answer };

  // The shell settles a SIGPIPE'd pipeline at exit (`wrapAgentShellCommand`);
  // its trap cannot see inside a trailing `( … )` or `NAME=$(…)`.
  if (exitCode === SIGPIPE_EXIT_CODE && endsInNestedPipeline(command)) {
    return { isError: false, message: "pipeline reader closed early" };
  }

  if (outputIsOsSandboxDenialOnly(outputText)) {
    return { isError: true, message: "OS sandbox denied this command" };
  }

  return {
    isError: exitCode !== 0,
    ...(exitCode !== 0 ? { message: `command failed with exit code ${exitCode}` } : {})
  };
}
