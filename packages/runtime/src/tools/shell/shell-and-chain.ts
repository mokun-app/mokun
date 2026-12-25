/**
 * The one reader of "is this command a straight `a && b && c` chain".
 *
 * Only in such a chain does every segment provably run in the shell that ran
 * the segments before it, and only after those succeeded. Any other operator,
 * group, substitution, comment or cwd-changing builtin makes the working
 * directory of a later segment unknowable from the text, so callers fall back
 * to the workspace root (the closed answer).
 */

import { parseShell, type ShellUnit } from "../../sandbox/shell/shell-parse.js";

/** Builtins that change the shell's directory or run text in this shell. */
const CWD_CHANGING_BUILTINS = new Set(
  "pushd popd eval source . exec builtin command chdir".split(" ")
);

/**
 * The parts of a command that is nothing but `&&`-joined simple commands, or
 * null when it is anything else (`;`, newline, `||`, `|`, lone `&`, groups,
 * substitutions, comments, control keywords, `pushd`/`eval`/`source`/…,
 * a `CDPATH` mention, text the parser rejects).
 */
export function splitPureAndChain(command: string): string[] | null {
  const parse = parseShell(command);
  const { units, source } = parse;
  if (!parse.ok || parse.nests.length > 0 || /\\\n/.test(command)) return null;
  if (units.length === 0 || units.some((unit) => !isPlainSimpleCommand(unit))) return null;
  const joined = units.every(
    (unit, i) =>
      i === 0 ||
      (unit.connector === "&&" &&
        /^[ \t]*&&[ \t]*$/.test(source.slice(units[i - 1]!.end, unit.start)))
  );
  const bare = !source.slice(0, units[0]!.start).trim() && !source.slice(units.at(-1)!.end).trim();
  return joined && bare ? units.map((unit) => unit.text) : null;
}

function isPlainSimpleCommand(unit: ShellUnit): boolean {
  if (unit.kind !== "command" || /CDPATH/.test(unit.text)) return false;
  const name = unit.words.find((word) => word.role === "name");
  return !name || (!name.expands && !CWD_CHANGING_BUILTINS.has(name.text.toLowerCase()));
}
