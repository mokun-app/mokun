import { MAX_NESTED_SHELL_DEPTH } from "../../sandbox/shell/shell-command-segments.js";
import { parseShell, type ShellParse } from "../../sandbox/shell/shell-parse.js";

/** `NAME=$(…)` or `NAME="$(…)"` and nothing else. */
const ASSIGNED_SUBSTITUTION = /^[A-Za-z_]\w*="?\$\(.*\)"?$/s;

/** Units of the pipeline the last unit belongs to. */
const lastPipeline = (parse: ShellParse) =>
  parse.units.filter((unit) => unit.pipeline === parse.units.at(-1)?.pipeline);

/**
 * True when the command's final statement is a subshell `( … )` or a pure
 * `NAME=$(…)` assignment that itself ends in a pipeline. The shell's exit trap
 * (`wrapAgentShellCommand`) sees only the outer statement, so this is the one
 * place a pipeline's SIGPIPE exit is invisible to it; a pipe in an earlier
 * statement, a pipe argument of a larger command, or a quoted `|` does not
 * count. A stage that failed for another reason inside the group is hidden
 * behind the 141 (pipefail reports the rightmost failure).
 */
export function endsInNestedPipeline(command: string, depth = 0): boolean {
  const parse = parseShell(command);
  const last = parse.units.at(-1);
  const nest = parse.nests.at(-1);
  if (depth > MAX_NESTED_SHELL_DEPTH || !last || !nest) return false;
  const inner = parseShell(nest.body);
  const wholeStatement =
    nest.kind === "subshell"
      ? inner.units.at(-1)?.text === last.text
      : nest.kind === "command" && ASSIGNED_SUBSTITUTION.test(last.text);
  return (
    wholeStatement && (lastPipeline(inner).length > 1 || endsInNestedPipeline(nest.body, depth + 1))
  );
}
