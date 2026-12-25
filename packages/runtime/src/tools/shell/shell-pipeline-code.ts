/**
 * Code that reaches a shell through the structure of a command line: fetched
 * from the network and piped into a shell, typed upstream of a program that
 * runs its stdin (`| at now`), or given as a here-string; and the here-document
 * lines that are data. Reads the parsed pipelines; the same words as another
 * program's argument are data.
 */

import type { StepProseKey } from "../../display-catalog/step-prose-en.js";
import { expandShellCommandSegments } from "../../sandbox/shell/shell-command-segments.js";
import {
  argvDestructiveReason,
  commandLineWords,
  commandOf,
  type CommandLine
} from "../../sandbox/shell/shell-safety-commands.js";
import { looseWords, parseShell, type ShellWord } from "../../sandbox/shell/shell-parse.js";
import { SHELL_PROGRAMS } from "../../sandbox/shell/shell-string-carriers.js";

type Reason = StepProseKey;

/** The stages of each pipeline in `text`, as command-line words (a single command is a pipeline of one). */
export function pipelinesOf(text: string): ShellWord[][][] {
  const parse = parseShell(text);
  if (!parse.ok) {
    const stages: ShellWord[][] = [[]];
    for (const word of looseWords(text)) {
      if (word.text === "|") stages.push([]);
      else stages[stages.length - 1]!.push(word);
    }
    return [stages];
  }
  const byPipeline = new Map<number, ShellWord[][]>();
  for (const unit of parse.units) {
    if (unit.kind !== "command") continue;
    byPipeline.set(unit.pipeline, [
      ...(byPipeline.get(unit.pipeline) ?? []),
      commandLineWords(unit.text)
    ]);
  }
  return [...byPipeline.values()];
}

const FETCH_PROGRAMS = new Set(["curl", "wget", "fetch"]);
const SOURCING_PROGRAMS = new Set(["source", "."]);
const SHELL_CODE_FLAG = /^-[A-Za-z]*c[A-Za-z]*$/;

/** A shell that reads its program from stdin: no `-c` string, and no script operand unless `-s` says stdin. */
function shellReadsStdin({ word, args }: CommandLine): boolean {
  if (!SHELL_PROGRAMS.has(word) || args.some((arg) => SHELL_CODE_FLAG.test(arg))) return false;
  return (
    args.some((arg) => /^-[A-Za-z]*s[A-Za-z]*$/.test(arg)) || args.every((a) => a.startsWith("-"))
  );
}

const isFetch = (line: CommandLine | null): boolean =>
  line !== null && FETCH_PROGRAMS.has(line.word);

/**
 * Code fetched from the network and handed to a shell, read from the parsed
 * pipeline: a fetch program upstream of a shell reading stdin, or a shell /
 * `eval` / `source` whose program is a substitution of a fetch. The same text
 * as the argument of `echo` or `git commit -m` is data.
 */
function fetchedCodeReason(text: string): Reason | null {
  for (const stages of pipelinesOf(text)) {
    const lines = stages.map(commandOf);
    const fetchAt = lines.findIndex(isFetch);
    if (fetchAt !== -1 && lines.some((line, i) => i > fetchAt && line && shellReadsStdin(line))) {
      return "ask.safety_reason.pipe_to_shell";
    }
  }
  const parse = parseShell(text);
  const fetching = parse.nests.some(
    (nest) =>
      (nest.kind === "command" || nest.kind === "process") &&
      isFetch(commandOf(commandLineWords(nest.body)))
  );
  if (!parse.ok || !fetching) return null;
  for (const unit of parse.units) {
    const line = unit.kind === "command" ? commandOf(commandLineWords(unit.text)) : null;
    if (!line) continue;
    const isShell = SHELL_PROGRAMS.has(line.word);
    if (
      (isShell || SOURCING_PROGRAMS.has(line.word)) &&
      line.args.some((a) => a.startsWith("<("))
    ) {
      return "ask.safety_reason.process_substitution";
    }
    const runsString =
      line.word === "eval" || (isShell && line.args.some((a) => SHELL_CODE_FLAG.test(a)));
    if (runsString && line.args.some((arg) => /^(?:\$\(|`)/.test(arg))) {
      return "ask.safety_reason.shell_substitution";
    }
  }
  return null;
}

const STDIN_CODE_PROGRAMS = new Set(["at", "batch"]);

/** Does this program run what it reads from stdin as shell? */
const readsCodeFromStdin = (line: CommandLine): boolean =>
  STDIN_CODE_PROGRAMS.has(line.word) || shellReadsStdin(line);

const codeTextReason = (text: string): Reason | null => {
  for (const inner of expandShellCommandSegments(text)) {
    const reason = argvDestructiveReason(inner);
    if (reason) return reason;
  }
  return null;
};

/**
 * Text fed to a program that runs its stdin as shell is code: the `echo` or
 * `printf` upstream of `| at now` / `| sh`, and a here-string (`at now <<< '…'`).
 */
function stdinCodeReason(text: string): Reason | null {
  for (const stages of pipelinesOf(text)) {
    const lines = stages.map(commandOf);
    const reader = lines.findIndex((line) => line !== null && readsCodeFromStdin(line));
    for (const line of lines.slice(0, Math.max(reader, 0))) {
      if (line && (line.word === "echo" || line.word === "printf")) {
        const reason = codeTextReason(line.args.join(" "));
        if (reason) return reason;
      }
    }
  }
  for (const unit of parseShell(text).units) {
    const at = unit.words.findIndex((word) => word.text === "<<<" && word.role === "redirect");
    const reader = at === -1 ? null : commandOf(commandLineWords(unit.text));
    const body = unit.words[at + 1];
    if (reader && body && readsCodeFromStdin(reader)) {
      const reason = codeTextReason(body.text);
      if (reason) return reason;
    }
  }
  return null;
}

/** Code that reaches a shell through a pipeline: fetched from the network, or typed upstream. */
export function pipelineCodeReason(text: string): Reason | null {
  return fetchedCodeReason(text) ?? stdinCodeReason(text);
}

/** Programs that read a here-document as data and never run it. */
const DATA_READERS = new Set(
  "cat tee tr sed awk grep rg head tail sort uniq wc patch diff base64 git gh curl wget jq cut nl column".split(
    " "
  )
);

/**
 * Body lines of here-documents whose every reader treats them as data
 * (`cat > NOTES.md <<EOF`). The parser lists every body line as a command
 * because `bash <<EOF` would run it; where the reader is a data program those
 * lines are text. A line that is also a real command elsewhere stays one.
 */
export function heredocDataLines(command: string): Set<string> {
  const parse = parseShell(command);
  const lines = new Set<string>();
  for (const { body, hosts } of parse.heredocs) {
    const readers = hosts.map((host) => commandOf(commandLineWords(host)));
    if (!readers.every((reader) => reader !== null && DATA_READERS.has(reader.word))) continue;
    for (const line of body.split("\n")) if (line.trim()) lines.add(line.trim());
  }
  for (const unit of parse.units) if (unit.kind !== "heredoc-line") lines.delete(unit.text.trim());
  return lines;
}
