// The command line of `mokun exec`.

import path from "node:path";

import { parseApprovalMode, type ApprovalMode } from "@mokun/runtime";

export type ExecOutputFormat = "text" | "json" | "stream-json";

export interface ExecOptions {
  prompt: string;
  workspace: string;
  outputFormat: ExecOutputFormat;
  /** Model of this chat only, as typed: `model` or `provider/model`. */
  model?: string;
  resume?: string;
  continueLast: boolean;
  permissionMode?: ApprovalMode;
  allowedTools: string[];
  disallowedTools: string[];
  dangerouslySkipSandbox: boolean;
  /** Boot and server log lines go to stderr as they come. */
  verbose: boolean;
}

export type ExecRequest = ExecOptions | { help: true } | { error: string };

export const EXEC_USAGE = `Usage: mokun exec [options] <prompt>   (the same as: mokun -p <prompt>)

Runs one task without a screen, prints the answer and exits. Text piped in goes
along with the task, or is the task: git diff | mokun -p "review this"

  -p, --print, --prompt <text>   the task, if not given as the last words
      --workspace <dir>          the folder to work in (default: here)
  -m, --model <model>            model for this chat: an id, or provider/model
      --permission-mode <mode>   ask, accept-edits, full-auto or plan (also --mode)
      --allowed-tools <rules>    e.g. "Bash(npm test:*),Read"
      --disallowed-tools <rules> the same form, refused
      --dangerously-skip-sandbox run commands unsandboxed and approve what would be asked
      --output-format <format>   text (default), json or stream-json
  -r, --resume <session-id>      continue this chat
  -c, --continue                 continue the latest chat of the folder
      --verbose                  show boot and server log lines on stderr
  -h, --help                     print this help
      --                         all that follows is the task

Exit codes: 0 completed, 1 stopped before it was done, 2 error.
Ctrl+C ends the run's commands too, saves the chat and prints how to continue it.
Nobody can answer a question here, so what would be asked is refused. A completed
run still exits 0: text output names each refusal on stderr with the option that
allows it, json lists them as permission_denials. A run that fails says why on
stderr, in json as error.
`;

const VALUE_FLAGS = new Set([
  "--workspace",
  "--output-format",
  "--model",
  "--resume",
  "--permission-mode",
  "--allowed-tools",
  "--disallowed-tools",
  "-p",
  "--prompt"
]);

const SWITCHES = new Set(["--continue", "--dangerously-skip-sandbox", "--verbose"]);

const HELP = new Set(["-h", "--help"]);

/** Other spellings: the short forms, names `mokun` itself takes and those other agents' commands use. */
const ALIASES: ReadonlyMap<string, string> = new Map([
  ["-c", "--continue"],
  ["-r", "--resume"],
  ["-m", "--model"],
  ["--mode", "--permission-mode"],
  ["--allowedTools", "--allowed-tools"],
  ["--disallowedTools", "--disallowed-tools"],
  ["--print", "-p"]
]);

/** `Bash(npm test:*),Read` / `Bash(npm test:*) Read` → rules (commas inside parentheses kept). */
export function splitRuleList(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && (char === "," || /\s/.test(char))) {
      if (current.trim()) out.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/** `--model=x` in its two parts, the name in its main spelling. */
function readArg(arg: string): { name: string; inline?: string } {
  const at = arg.startsWith("--") ? arg.indexOf("=") : -1;
  const name = at < 0 ? arg : arg.slice(0, at);
  return {
    name: ALIASES.get(name) ?? name,
    ...(at < 0 ? {} : { inline: arg.slice(at + 1) })
  };
}

function isOption(arg: string): boolean {
  const { name } = readArg(arg);
  return VALUE_FLAGS.has(name) || SWITCHES.has(name) || HELP.has(name);
}

interface Words {
  values: Map<string, string>;
  switches: Set<string>;
  positional: string[];
}

/** The last word, quoted as a whole sentence: a task may begin with the option it is about. */
function isQuotedTask(args: readonly string[], at: number, words: Words): boolean {
  return at === args.length - 1 && words.positional.length === 0 && /\s/u.test(args[at]!);
}

function splitWords(args: readonly string[]): Words | { help: true } | { error: string } {
  const words: Words = { values: new Map(), switches: new Set(), positional: [] };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--") {
      words.positional.push(...args.slice(i + 1));
      break;
    }
    const { name, inline } = readArg(args[i]!);
    if (HELP.has(name)) return { help: true };
    if (VALUE_FLAGS.has(name)) {
      const next = args[i + 1];
      // `-p` also marks a run without a screen: `-p --model x "task"`, `-p --help`.
      if (name === "-p" && (next === undefined || isOption(next))) continue;
      const value = inline ?? next;
      if (value === undefined) return { error: `${name} needs a value` };
      words.values.set(name, value);
      if (inline === undefined) i += 1;
    } else if (SWITCHES.has(name)) words.switches.add(name);
    else if (/^--?[a-z]/iu.test(name) && !isQuotedTask(args, i, words)) {
      return { error: `unknown option ${name}` };
    } else words.positional.push(args[i]!);
  }
  return words;
}

/** The options of a run; `prompt` is empty when the task has to come from stdin. */
export function parseExecArgs(args: readonly string[]): ExecRequest {
  const words = splitWords(args);
  if (!("values" in words)) return words;
  const { values, switches, positional } = words;
  // A task typed without quotes arrives as one word behind the mark and the rest on its own.
  const marked = values.get("--prompt") ?? values.get("-p");
  const prompt = [...(marked === undefined ? [] : [marked]), ...positional].join(" ").trim();
  const format = values.get("--output-format") ?? "text";
  if (format !== "text" && format !== "json" && format !== "stream-json") {
    return { error: "--output-format must be text, json or stream-json" };
  }
  const rawMode = values.get("--permission-mode");
  const permissionMode = rawMode === undefined ? undefined : parseApprovalMode(rawMode);
  if (rawMode !== undefined && !permissionMode) {
    return { error: "--permission-mode must be ask, accept-edits, full-auto or plan" };
  }
  const resume = values.get("--resume");
  if (resume && switches.has("--continue"))
    return { error: "use --resume or --continue, not both" };
  const model = values.get("--model");
  return {
    prompt,
    workspace: path.resolve(values.get("--workspace") ?? process.cwd()),
    outputFormat: format,
    ...(model ? { model } : {}),
    ...(resume ? { resume } : {}),
    continueLast: switches.has("--continue"),
    ...(permissionMode ? { permissionMode } : {}),
    allowedTools: splitRuleList(values.get("--allowed-tools") ?? ""),
    disallowedTools: splitRuleList(values.get("--disallowed-tools") ?? ""),
    dangerouslySkipSandbox: switches.has("--dangerously-skip-sandbox"),
    verbose: switches.has("--verbose")
  };
}
