import { phrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { extractToolCommand, peekClosedJsonStringField } from "./tool-arg-extract.js";
import {
  segmentCommandWord,
  splitShellCommandDisplaySteps,
  tokenizeSegment
} from "../../sandbox/shell/shell-command-segments.js";
import { shellWords } from "../../sandbox/shell/shell-words.js";
import type { DisplayPhrase, PresentationPhase } from "../../contracts/presentation-types.js";

/** The command a shell step ran, from its parsed args or the still-streaming args preview. */
export function resolveShellCommand(
  args: Record<string, unknown> | undefined,
  argsPreview?: string
): string | undefined {
  const fromArgs = extractToolCommand(args);
  if (fromArgs) return fromArgs;
  if (!argsPreview) return undefined;
  return (
    peekClosedJsonStringField(argsPreview, "command") ??
    peekClosedJsonStringField(argsPreview, "cmd")
  );
}

/**
 * The program a shell line is about, for the collapsed rail: the first command word of its last step,
 * read by the shell parser — a pipeline is one step named by its first stage (`npm test | tail` is
 * npm), and a quoted `|` is no separator. Runners name the program they run (`npx vitest`, `uv run`).
 */
export function shellArgv0Brief(command: string): string | undefined {
  const step = splitShellCommandDisplaySteps(command).at(-1) ?? command;
  const word = segmentCommandWord(step);
  if (word === "npx" || word === "uv") {
    const words = tokenizeSegment(step);
    const at = words.findIndex((text) => text.split("/").pop()?.toLowerCase() === word);
    const runs = word === "npx" || words[at + 1] === "run";
    const next = runs ? words[at + (word === "uv" ? 2 : 1)] : undefined;
    if (next && !next.startsWith("-")) return next.split("/").pop();
  }
  // A wrapper running inline code (`bash -c "…"`) is itself the program.
  const named = word.startsWith("-")
    ? shellWords(step).find((entry) => entry.role === "name")?.text
    : word;
  return named?.split("/").pop() || undefined;
}

/**
 * The collapsed-rail summary of a shell_* step: a status verb. A step that runs a program
 * (`shell_exec` / `shell_start`) never repeats it here — the `program` field carries it.
 */
export function shellStepSummary(input: {
  toolName: string;
  command?: string;
  phase: PresentationPhase;
  isError?: boolean;
}): DisplayPhrase {
  const failed = input.phase === "failed" || input.isError === true;
  const running = input.phase === "running" || input.phase === "pending";
  // The title says what failed; the client appends the reason.
  if (failed) return textPhrase("");
  const name = input.toolName.toLowerCase();
  const brief = input.command ? shellArgv0Brief(input.command) : undefined;
  if (name === "shell_start") return phrase(running ? "summary.starting" : "summary.background");
  if (name === "shell_wait") {
    if (running)
      return brief ? phrase("summary.waiting_brief", { brief }) : phrase("summary.waiting");
    return brief ? textPhrase(brief) : phrase("summary.waited");
  }
  // A finished call's title already says it; only the running line needs the words.
  if (name === "shell_read") return running ? phrase("summary.shell_output") : textPhrase("");
  if (name === "shell_kill") return phrase("summary.stopped");
  if (name === "shell_list") return running ? phrase("summary.shell_jobs") : textPhrase("");
  if (name === "shell_stdin") return phrase("summary.shell_input");
  // A finished call's title already says it; only the running line needs the word.
  return running ? phrase("summary.running") : textPhrase("");
}
