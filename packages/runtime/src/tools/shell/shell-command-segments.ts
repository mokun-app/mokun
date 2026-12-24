import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { validateSandbox } from "../workspace-write/guards.js";
import { expandHome } from "../workspace/workspace-path-resolve.js";
import { looseWords, parseShell, type ShellParse, type ShellUnit } from "./shell-parse.js";
import { SHELL_PROGRAMS, skipAssignmentsAndWrappers } from "./shell-string-carriers.js";
import { shellWords } from "./shell-words.js";
import { renderBlockedRefusal } from "../../agent/policy/steering-render.js";

export type ShellSplitOptions = {
  /** When false, keep pipelines (`a | b`) as one segment. Default true. */
  splitPipes?: boolean;
  /**
   * Which here-document body lines count as commands. `"shell-fed"` (default):
   * only those a shell reads from stdin (`bash <<EOF`, `cat <<EOF | sh`); the
   * rest is data of the command that receives it (`cat > f <<EOF`,
   * `python - <<EOF`). `"all"`: every line, for classifiers that must judge
   * text a receiving program might run.
   */
  heredocBodies?: "shell-fed" | "all";
};

/** The program a unit runs after env assignments and wrappers, lowercased. */
function unitProgram(unit: ShellUnit): string {
  const texts = unit.words
    .filter((word) => word.role === "name" || word.role === "arg")
    .map((word) => word.text);
  return path.basename(texts[skipAssignmentsAndWrappers(texts, 0)] ?? "").toLowerCase();
}

/**
 * Whether a here-document line is read by a shell: the command carrying the
 * redirect (the nearest one before it), or its pipeline, is one. A line whose receiver cannot be located
 * is kept (fail closed).
 */
function heredocLineIsShellFed(parse: ShellParse, line: ShellUnit): boolean {
  const host = parse.units.findLast((unit) => unit.kind === "command" && unit.start <= line.start);
  if (!host) return true;
  return parse.units.some(
    (unit) =>
      unit.kind === "command" &&
      unit.pipeline === host.pipeline &&
      SHELL_PROGRAMS.has(unitProgram(unit))
  );
}

/** The units whose text is a command under `options.heredocBodies`. */
function commandUnits(parse: ShellParse, options: ShellSplitOptions): ShellUnit[] {
  if (options.heredocBodies === "all") return parse.units;
  return parse.units.filter(
    (unit) => unit.kind !== "heredoc-line" || heredocLineIsShellFed(parse, unit)
  );
}

/** Source of the pipeline `units` belong to: raw text when every unit is a plain command. */
function pipelineText(parse: ShellParse, units: ShellUnit[]): string {
  const stages = units.every(
    (unit, i) => i === 0 || /^\s*\|&?\s*$/.test(parse.source.slice(units[i - 1]!.end, unit.start))
  );
  if (stages && units.every((unit) => unit.kind === "command")) {
    return parse.source.slice(units[0]!.start, units.at(-1)!.end).trim();
  }
  return units.map((unit, i) => (i ? `${unit.connector} ${unit.text}` : unit.text)).join(" ");
}

/**
 * The commands a shell line runs, one per segment, in order: simple commands,
 * the header of a compound one (`for x in a`), redirects of a group, and the
 * here-document body lines a shell reads (see `heredocBodies`). Comments are
 * gone, quotes and heredocs are the parser's business. A line the parser
 * rejects is one opaque segment: where its commands begin and end is unknown.
 */
export function splitShellCommandSegments(
  command: string,
  options: ShellSplitOptions = {}
): string[] {
  const trimmed = command.trim();
  const parse = parseShell(command);
  let segments: string[] = [];
  if (parse.ok && options.splitPipes === false) {
    const pipelines = new Map<number, ShellUnit[]>();
    for (const unit of commandUnits(parse, options)) {
      pipelines.set(unit.pipeline, [...(pipelines.get(unit.pipeline) ?? []), unit]);
    }
    segments = [...pipelines.values()].map((units) => pipelineText(parse, units));
  } else if (parse.ok) {
    segments = commandUnits(parse, options).map((unit) => unit.text);
  }
  return segments.length ? segments : [trimmed].filter(Boolean);
}

/**
 * True when the line is not a command the parser can read (an open quote, zsh
 * syntax, a half-written construct). Where such a line's commands begin and
 * end is not knowable from the text, so no allow rule or allowlist prefix may
 * cover it (fail closed).
 */
export function shellCommandHasUnbalancedQuotes(command: string): boolean {
  return !parseShell(command).ok;
}

/**
 * Sequential steps for permission UI: split on `&&` / `;` / `||` / newlines,
 * but keep pipelines (`|`) as one readable step.
 */
export function splitShellCommandDisplaySteps(command: string): string[] {
  return splitShellCommandSegments(command, { splitPipes: false });
}

/** Nests that run a command whose text the segment-wise rules do not see. */
function isNestedExecution(parse: ShellParse): boolean {
  return !parse.ok || parse.nests.some((nest) => nest.kind !== "group");
}

/**
 * Detect nested shell execution inside a command segment: command substitution,
 * backticks, process substitution, arithmetic expansion, or a subshell. Text
 * the parser rejects counts as nested.
 */
export function segmentContainsNestedShellExecution(segment: string): boolean {
  return isNestedExecution(parseShell(segment));
}

/** True when the line uses substitution/subshell syntax that can bypass prefix checks. */
export function commandContainsNestedShellExecution(command: string): boolean {
  return isNestedExecution(parseShell(command));
}

/**
 * Inner commands of `$(…)`, backticks, `<(…)`, `>(…)`, and a subshell.
 *
 * Substitution is the one construct that hides a command from segment-wise
 * analysis — refusing it outright is the blunt option. Extracting the inner
 * command instead lets every airlock and the safety classifier judge it on its
 * own merits, so the construct itself need not be banned. Text the parser
 * rejects has no extractable inner commands; `segmentContainsNestedShellExecution`
 * is true for it.
 */
export function extractNestedShellCommands(segment: string): string[] {
  return parseShell(segment)
    .nests.filter((nest) => nest.body)
    .map((nest) => nest.body);
}

/**
 * Depth cap — nesting past this is pathological, not a real command.
 * @provenance cap
 */
export const MAX_NESTED_SHELL_DEPTH = 4;

/** Commands a unit hands to another interpreter: `bash -c '…'`, `eval …`, `xargs …`, `osascript -e '…'`. */
function wrapperInnerCommands(parse: ShellParse, unit: ShellUnit): string[] {
  const words = unit.words.filter((word) => word.role === "name" || word.role === "arg");
  const base = (i: number) => path.basename(words[i]?.text ?? "").toLowerCase();
  const at = skipAssignmentsAndWrappers(
    words.map((word) => word.text),
    0
  );
  const head = base(at);
  const args = words.slice(at + 1);
  if (SHELL_PROGRAMS.has(head)) {
    for (const [i, arg] of args.entries()) {
      if (!arg.text.startsWith("-") || arg.text === "--") break;
      if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(arg.text)) return args[i + 1] ? [args[i + 1]!.text] : [];
    }
    return [];
  }
  if (head === "eval") return args.length ? [args.map((arg) => arg.text).join(" ")] : [];
  if (head === "osascript") {
    return args.flatMap((arg, i) => (arg.text === "-e" && args[i + 1] ? [args[i + 1]!.text] : []));
  }
  if (head === "xargs") {
    const rest = args.find((arg) => !arg.text.startsWith("-"));
    return rest ? [parse.source.slice(rest.start, unit.end).trim()] : [];
  }
  return [];
}

/**
 * Every command a shell line would actually run: top-level segments plus the
 * inner commands of any substitution and interpreter wrapper, recursively.
 * Text the parser rejects is one opaque command. `splitPipes: false` keeps each
 * pipeline whole, inner command strings included. Every here-document line
 * counts unless `heredocBodies` says `"shell-fed"`.
 *
 * Segment-wise policies must iterate THIS, not `splitShellCommandSegments`, or
 * `$(rm -rf ~)` reads as a harmless assignment.
 */
export function expandShellCommandSegments(
  command: string,
  options: ShellSplitOptions = {}
): string[] {
  const split: ShellSplitOptions = { heredocBodies: "all", ...options };
  const out: string[] = [];
  const inner = new Set<string>();
  const walk = (cmd: string, depth: number, listed = false): void => {
    if (depth > MAX_NESTED_SHELL_DEPTH || (depth > 0 && !listed && inner.has(cmd))) return;
    inner.add(cmd);
    const parse = parseShell(cmd);
    const segments = splitShellCommandSegments(cmd, split);
    if (!listed) out.push(...segments);
    if (!parse.ok) {
      out.push(...OPAQUE_PIECES(cmd));
      return;
    }
    for (const unit of commandUnits(parse, split)) {
      // A here-document line is shell input too: `bash <<EOF` runs it.
      if (unit.kind === "heredoc-line") walk(unit.text, depth + 1, true);
      for (const inner of wrapperInnerCommands(parse, unit)) walk(inner, depth + 1);
    }
    for (const nest of parse.nests) {
      if (nest.kind === "command" || nest.kind === "process") walk(nest.body, depth + 1);
    }
  };
  walk(command, 0);
  return out;
}

/**
 * Text the parser rejected still has to meet deny and ask rules, so it also
 * yields its coarse pieces — cut at every `;`, `&`, `|`, newline, parenthesis,
 * backtick and `$(`, quotes ignored. Over-cutting only adds candidates; no allow
 * rule reads them, because the whole line is nested execution.
 */
const OPAQUE_PIECES = (text: string): string[] =>
  text
    .split(/[;&|\n()`]+|\$\(/)
    .map((piece) => piece.trim())
    .filter((piece) => piece && piece !== text.trim());

/** Prefixes that pass their arguments through to the real command. */
const COMMAND_WRAPPERS = new Set(
  "sudo env command time nice bash sh zsh xargs osascript".split(" ")
);

/** True for a prefix that hands its arguments to another program (`sudo`, `env`, `bash`, `xargs`, …). */
export function isCommandWrapperWord(word: string): boolean {
  return COMMAND_WRAPPERS.has(word.toLowerCase());
}

/**
 * First real command word of a segment, lowercased; "" when there is none.
 * Skips leading `FOO=bar` assignments and known wrappers (`sudo`, `env`, …).
 * Shared by greenfield scaffold-guard — do not fork.
 */
export function segmentCommandWord(segment: string): string {
  const parse = parseShell(segment);
  const first = parse.units[0];
  const words = parse.ok
    ? (first?.words ?? []).filter(
        (word) => first?.kind === "header" || word.role === "name" || word.role === "arg"
      )
    : looseWords(segment);
  for (const { text } of words) {
    if (!parse.ok && ASSIGNMENT_WORD.test(text)) continue;
    const word = (text.split("/").pop() ?? text).toLowerCase();
    if (!COMMAND_WRAPPERS.has(word)) return word;
  }
  return "";
}

const ASSIGNMENT_WORD = /^[A-Za-z_][A-Za-z0-9_]*=/;
const ASSIGNMENT_VALUE = /^[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S+)\s*/;

/**
 * Install verbs per package-manager command word.
 *
 * "Is this a package install?" is a finite class shared across planes: the
 * scaffold signals (a successful install establishes a hand-written scaffold;
 * a repeated failing one is thrash) and the failed-check recovery must treat a
 * real install the same way for npm, pip, uv, poetry, cargo, … — one rule, not
 * a per-ecosystem list bolted onto each consumer. This only classifies the verb.
 *
 * Keep command-word based — `grep "npm install"` must never match.
 */
const PACKAGE_MANAGER_INSTALL_VERBS: Readonly<Record<string, RegExp>> = {
  npm: /\b(?:install|i|add|ci)\b/i,
  pnpm: /\b(?:install|i|add|ci)\b/i,
  yarn: /\b(?:add|install)\b/i,
  bun: /\b(?:install|i|add|ci)\b/i,
  npx: /\b(?:install|i|add)\b/i,
  pip: /\b(?:install|i|add)\b/i,
  pip3: /\b(?:install|i|add)\b/i,
  pipx: /\binstall\b/i,
  python: /-m\s+pip\s+install\b/i,
  python3: /-m\s+pip\s+install\b/i,
  uv: /\b(?:pip\s+install|add|sync)\b/i,
  poetry: /\b(?:add|install)\b/i,
  cargo: /\b(?:add|install|fetch)\b/i,
  go: /\b(?:get|install|mod\s+download)\b/i,
  gem: /\binstall\b/i,
  bundle: /\b(?:install|add)\b/i
};

/** True when a shell segment is a real package-manager install/add/ci verb. */
export function isPackageManagerInstallSegment(segment: string): boolean {
  const word = segmentCommandWord(segment);
  const verb = PACKAGE_MANAGER_INSTALL_VERBS[word];
  return verb ? verb.test(segment) : false;
}

/** The command with its leading `FOO=bar` assignments removed ("" when only assignments are left). */
export function stripLeadingEnvAssignments(segment: string): string {
  const parse = parseShell(segment);
  const trimmed = segment.trim();
  if (!parse.ok) {
    let rest = trimmed;
    for (let m = ASSIGNMENT_VALUE.exec(rest); m; m = ASSIGNMENT_VALUE.exec(rest)) {
      rest = rest.slice(m[0].length);
    }
    return rest;
  }
  const unit = parse.units[0];
  if (unit?.kind !== "command" || parse.nests.some((nest) => nest.kind === "subshell"))
    return trimmed;
  const at = unit.words.findIndex((word) => word.role !== "assign");
  const name = unit.words[at];
  if (!name) return "";
  return unit.words.slice(0, at).every((word) => word.role === "assign")
    ? parse.source.slice(name.start).trim()
    : trimmed;
}

/**
 * First segment matching a predicate — every shell airlock quotes the segment it
 * actually objected to, never the head of the compound command. Showing
 * `ls -la …; echo; cat x | grep y` truncated at the front taught a model that
 * `ls` was banned; it split the command and silently dropped the `cat`.
 */
export function findMatchingSegment(
  command: string,
  predicate: (segment: string) => boolean
): string | undefined {
  const trimmed = command.trim();
  if (!trimmed) return undefined;
  // Expanded, so a substitution cannot smuggle the offending command past an
  // airlock that only ever looked at the top level.
  return expandShellCommandSegments(trimmed).find((segment) => predicate(segment));
}

/** Split a segment into shell words (quotes and escapes resolved, operators and redirects included). */
export function tokenizeSegment(segment: string): string[] {
  return shellWords(segment).map((word) => word.text);
}

/** `~` / `$HOME` expansion for path arguments read out of a shell segment. */
export function expandShellPath(raw: string): string {
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, "");
  return expandHome(trimmed.replace(/^\$HOME(?=\/|$)/, "~"));
}

/**
 * True when a shell path argument resolves inside the workspace. Relative paths
 * resolve against the workspace root (the shell tool's cwd), so a bare
 * `src/app/page.tsx` counts as inside while `/var/folders/…` does not.
 */
export function resolvesInsideWorkspace(rawPath: string, workspaceRoot: string): boolean {
  const expanded = expandShellPath(rawPath);
  if (!expanded) return false;
  const root = path.normalize(workspaceRoot);
  const abs = path.isAbsolute(expanded)
    ? path.normalize(expanded)
    : path.normalize(path.join(root, expanded));
  return abs === root || abs.startsWith(root + path.sep);
}

/** Resolve working directory after leading `cd` segments in a command chain. */
export function resolveShellCommandCwd(workspaceRoot: string, segments: string[]): string {
  let cwd = workspaceRoot;
  for (const segment of segments) {
    const [command, raw] = tokenizeSegment(segment);
    if (command !== "cd" || !raw) break;
    cwd = path.isAbsolute(raw) ? path.normalize(raw) : path.normalize(path.join(cwd, raw));
  }
  return cwd;
}

/**
 * Model-supplied `working_directory` for shell_exec/shell_start. With write
 * grants the default cwd is the primary grant (the chat working folder) and
 * relative paths resolve against it; a directory must stay inside the
 * workspace or a write grant — anything else is refused (same class as other
 * workspace-escape airlocks — do not pass it through to spawn). `base`
 * overrides the default cwd (null = the workspace root) when the write grants
 * include roots that are not a working folder (the chat project library).
 */
export function resolveContainedWorkingDirectory(
  workspaceRoot: string,
  requested: string | undefined,
  writeRoots: readonly string[] = [],
  options: { base?: string | null } = {}
): { ok: true; cwd: string } | { ok: false; error: string } {
  const root = path.normalize(workspaceRoot);
  const preferred = options.base !== undefined ? options.base : writeRoots[0];
  const base = preferred ? path.normalize(preferred) : root;
  if (!requested || !requested.trim()) return { ok: true, cwd: base };
  const expanded = expandShellPath(requested.trim());
  const cwd = path.isAbsolute(expanded)
    ? path.normalize(expanded)
    : path.normalize(path.join(base, expanded));
  // Canonical identity (symlinks, case aliases, a trailing separator on a root) rather than a prefix test.
  let contained = true;
  try {
    validateSandbox(root, cwd, [...writeRoots]);
  } catch (error) {
    noteSuppressedError("shell-command-segments.resolveContainedWorkingDirectory", error, "probe");
    contained = false;
  }
  if (!contained) {
    return {
      ok: false,
      // A rendered refusal, so the tool card shows it as a policy refusal.
      error: renderBlockedRefusal({
        code: "working_directory",
        body:
          writeRoots.length > 0
            ? `working_directory must stay inside the workspace or the working folder (${base})`
            : `working_directory must stay inside the workspace (${root})`
      })
    };
  }
  return { ok: true, cwd };
}
