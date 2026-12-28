import { isShippedAllowPrefix, segmentCoveredByPrefix } from "./shell-allowlist-policy.js";
import {
  splitShellCommandSegments,
  stripLeadingEnvAssignments
} from "../../sandbox/shell/shell-command-segments.js";
import { ENV_ASSIGNMENT_RE, isBlanketSafeCommandBase } from "./shell-read-only.js";
import { PASS_THROUGH_WRAPPERS } from "../../sandbox/shell/shell-string-carriers.js";
import { shellWords } from "../../sandbox/shell/shell-words.js";

/** Noise / always-handled helpers — never suggest as allow rules. */
const SKIP_BASES = new Set(["cd", "true", "false", ":", "builtin", "command", "type", "hash"]);

/**
 * CLIs where the second token is usually a meaningful subcommand
 * (`git pull`, `npm install`, `docker compose`).
 */
const SUBCOMMAND_BASES = new Set([
  "git",
  "npm",
  "pnpm",
  "yarn",
  "bun",
  "npx",
  "cargo",
  "go",
  "docker",
  "kubectl",
  "helm",
  "brew",
  "pip",
  "pip3",
  "poetry",
  "uv",
  "deno",
  "swift",
  "cmake",
  "gradle",
  "mvn",
  "composer",
  "bundle",
  "rails",
  "python",
  "python3",
  "node",
  "tsx",
  "terraform",
  "aws",
  "gcloud",
  "gh",
  "hugo",
  "vercel",
  "netlify",
  "wrangler"
]);

/**
 * Subcommands that hand the rest of the line to another program or to code the
 * argv names (`npm exec`, `uv run`, `docker run`): a `<base> <sub>` prefix on
 * them would cover anything, so they get the exact command instead.
 */
const CODE_RUNNING_SUBCOMMANDS: Readonly<Record<string, ReadonlySet<string>>> = {
  git: new Set([
    "config",
    "submodule",
    "filter-branch",
    "difftool",
    "mergetool",
    "bisect",
    "rebase",
    "daemon",
    "instaweb",
    "var",
    "credential"
  ]),
  npm: new Set(["exec", "x", "init", "create", "explore", "config"]),
  pnpm: new Set(["exec", "dlx", "x", "create", "config"]),
  yarn: new Set(["exec", "dlx", "create", "config"]),
  bun: new Set(["x", "create", "exec"]),
  uv: new Set(["run", "tool", "x"]),
  deno: new Set(["run", "eval", "repl", "install"]),
  go: new Set(["run", "generate", "tool"]),
  docker: new Set(["run", "exec", "compose", "container", "cp", "context"]),
  kubectl: new Set(["exec", "run", "debug", "cp", "plugin", "proxy"]),
  poetry: new Set(["run", "shell", "self"]),
  bundle: new Set(["exec", "config"]),
  rails: new Set(["runner", "console", "c", "r"]),
  composer: new Set(["exec", "run-script", "global", "config"]),
  gh: new Set(["alias", "extension", "api", "codespace", "config"]),
  gcloud: new Set(["compute", "config", "alpha", "beta"]),
  aws: new Set(["configure", "ssm", "ecs", "emr"]),
  brew: new Set(["tap", "shellenv", "ruby"]),
  swift: new Set(["package"]),
  terraform: new Set(["console"]),
  cargo: new Set(["install"])
};

/**
 * Verbs that run a script the project names: the verb alone would cover every
 * script (`npm run deploy`), so its name belongs to the prefix.
 */
const SCRIPT_VERBS: Readonly<Record<string, ReadonlySet<string>>> = {
  npm: new Set(["run", "run-script", "rum", "urn"]),
  pnpm: new Set(["run", "run-script"]),
  yarn: new Set(["run"]),
  bun: new Set(["run"]),
  deno: new Set(["task"])
};

/**
 * Project test / lint / format / build runners whose argv cannot carry inline
 * code: none has an option that evaluates a string as a program (`-c` of mypy
 * and black checks a string, it does not run it). Plugins, configs and test
 * files they load are repo code, as with `npm test`. `null` grants the bare
 * program; a set grants `<program> <verb>` for those verbs only. `make`,
 * interpreters and `python -m` stay exact: their argv does name code.
 */
export const RUNNER_PARTIALS: Readonly<Record<string, ReadonlySet<string> | null>> = {
  pytest: null,
  jest: null,
  vitest: null,
  tsc: null,
  eslint: null,
  prettier: null,
  mypy: null,
  black: null,
  flake8: null,
  rubocop: null,
  swiftlint: null,
  "golangci-lint": null,
  xcodebuild: null,
  ruff: new Set(["check", "format"]),
  dotnet: new Set(["test"])
};

function runnerPartialFor(tokens: string[]): string | null {
  const program = tokens[0]!;
  if (!Object.hasOwn(RUNNER_PARTIALS, program)) return null;
  const verbs = RUNNER_PARTIALS[program];
  if (!verbs) return program;
  const verb = tokens[1];
  return verb && verbs.has(verb) ? `${program} ${verb}` : null;
}

function runsCode(base: string, second: string): boolean {
  return CODE_RUNNING_SUBCOMMANDS[base]?.has(second) ?? false;
}

function runsNamedScript(base: string, second: string): boolean {
  return SCRIPT_VERBS[base]?.has(second) ?? false;
}

/** Words as the allow-rule matcher reads them (`shellWords`), so a suggested prefix matches what it was derived from. */
function tokenizeSegment(segment: string): string[] {
  return shellWords(segment).map((word) => word.text);
}

function basenameToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return "";
  const parts = trimmed.split(/[/\\]/);
  return parts[parts.length - 1] || trimmed;
}

function looksLikeFlag(token: string | undefined): boolean {
  return Boolean(token && token.startsWith("-"));
}

function partialPrefixFor(tokens: string[]): string | null {
  const runner = runnerPartialFor(tokens);
  if (runner) return runner;
  if (tokens.length < 2) return null;
  const literal = tokens[0]!;
  const base = basenameToken(literal);
  if (!SUBCOMMAND_BASES.has(base)) return null;
  const second = tokens[1]!;
  if (looksLikeFlag(second) || runsCode(base, second)) return null;

  if (runsNamedScript(base, second)) {
    const script = tokens[2];
    return script && !looksLikeFlag(script) ? `${literal} ${second} ${script}` : null;
  }

  // `npx <pkg>` / `docker compose` / `git pull`
  return `${literal} ${second}`;
}

/**
 * Whether the words name what is run, not only the program that could run
 * anything: a stored command also covers what is written after it, so `npm`,
 * `npm run`, `sudo` or `make` alone would cover everything they can start.
 */
function namesOperation(tokens: readonly string[]): boolean {
  let start = 0;
  while (start < tokens.length) {
    const token = tokens[start]!;
    const passesOn = PASS_THROUGH_WRAPPERS.has(basenameToken(token).toLowerCase());
    if (!passesOn && !looksLikeFlag(token) && !ENV_ASSIGNMENT_RE.test(token)) break;
    start += 1;
  }
  const [program, verb, ...rest] = tokens.slice(start);
  if (program === undefined) return false;
  const base = basenameToken(program);
  if (verb === undefined) {
    return /[/\\]/.test(program) || isBlanketSafeCommandBase(base.toLowerCase());
  }
  return rest.length > 0 || !(runsCode(base, verb) || runsNamedScript(base, verb));
}

/** The command as written, where a stored line may stand for it at all. */
function exactValue(segment: string, tokens: readonly string[]): string | undefined {
  const exact = segment.trim();
  if (exact.includes("\n") || isShippedAllowPrefix(exact)) return undefined;
  return namesOperation(tokens) ? exact : undefined;
}

/**
 * The one value "always allow" may store for a segment: the program with the
 * operation it was asked for (`git pull`, `npm run build`), the bare program
 * only from the closed list of inert inspect-only tools, else the exact command.
 */
function segmentAllowValue(segment: string, shippedAnswersInside: boolean): string | undefined {
  const stripped = stripLeadingEnvAssignments(segment);
  const tokens = tokenizeSegment(stripped);
  // The prefix keeps the program as written (`venv/bin/python`): the matcher
  // compares the literal segment, so a bare base name would not cover it.
  const literalBase = tokens[0];
  const base = basenameToken(literalBase ?? "");
  if (literalBase === undefined || !base) return undefined;
  // The shipped prefix is on the list already and does not reach this command.
  if (shippedAnswersInside && isShippedAllowPrefix(literalBase)) {
    return exactValue(segment, tokens);
  }
  if (SKIP_BASES.has(base)) return undefined;
  // An env assignment changes what runs: the offered value keeps it
  // (`CI=1 npm test`), or "always" would never apply to its command.
  const envPrefix = segment.trim().slice(0, segment.trim().length - stripped.length);
  const partial = partialPrefixFor(tokens);
  // Words the shell unquotes (`git 'pull'`) leave a prefix the literal matcher cannot apply.
  if (partial && segmentCoveredByPrefix(segment, `${envPrefix}${partial}`)) {
    return `${envPrefix}${partial}`;
  }
  return isBlanketSafeCommandBase(base.toLowerCase())
    ? `${envPrefix}${literalBase}`
    : exactValue(segment, tokens);
}

/**
 * A longer line would fill the dialog with rules nobody reads.
 * @provenance cap
 */
const MAX_OFFERED_PREFIXES = 6;

/**
 * The prefixes the permission dialogs offer; a client stores every one of them
 * on "always allow". `unanswered` are the commands of the line the allow list
 * does not answer (`shellSegmentsNotAllowed`): only those need a rule, and a
 * shipped prefix would not help them.
 */
export function suggestShellCommandAllowPrefixes(
  command: string,
  unanswered?: readonly string[]
): string[] {
  const values = new Set<string>();
  for (const segment of unanswered ?? splitShellCommandSegments(command.trim())) {
    const value = segmentAllowValue(segment, unanswered !== undefined);
    // A rule the matcher would not apply to its own command would be re-asked forever.
    if (value !== undefined && segmentCoveredByPrefix(segment, value)) values.add(value);
  }
  return [...values].slice(0, MAX_OFFERED_PREFIXES);
}

/** Words of the shell's own grammar: they open a construct and name no program. */
const SHELL_GRAMMAR_WORDS: ReadonlySet<string> = new Set(
  "if then elif else fi for while until do done case esac select function in ! { } [[ ]]".split(" ")
);

/** The program a command starts, with its env assignments, as the matcher compares it. */
function segmentProgram(segment: string): string | undefined {
  const line = segment.trim();
  const stripped = stripLeadingEnvAssignments(segment);
  const [program] = tokenizeSegment(stripped);
  // An expanded name (`$TOOL run`) says nothing about what it will start.
  if (!program || program.includes("$") || SHELL_GRAMMAR_WORDS.has(program)) return undefined;
  const value = `${line.slice(0, line.length - stripped.length)}${program}`;
  return segmentCoveredByPrefix(line, value) ? value : undefined;
}

/**
 * The wide choice beside the narrow one: every command of the programs the
 * line starts (`npm`, `git`, `make`). Empty when one of them cannot be named.
 */
export function suggestProgramAllowPrefixes(unanswered: readonly string[]): string[] {
  const programs = unanswered.map(segmentProgram);
  return programs.every((program) => program !== undefined) ? [...new Set(programs)] : [];
}

/**
 * The chat-scoped grant an unsandboxed escalation may store. The grant runs
 * without a prompt, so it is a bare base only when every segment is an inert
 * tool; anything else is the exact command, never a prefix of code-running
 * argv.
 */
export function suggestShellEscalationGrants(command: string): string[] {
  const trimmed = command.trim();
  if (!trimmed) return [];
  const inertOnly = splitShellCommandSegments(trimmed).every((segment) => {
    const [program] = tokenizeSegment(stripLeadingEnvAssignments(segment));
    return program !== undefined && isBlanketSafeCommandBase(program.toLowerCase());
  });
  const offered = inertOnly ? suggestShellCommandAllowPrefixes(trimmed) : [];
  return offered.length > 0 ? offered : [trimmed];
}
