import { segmentCoveredByPrefix } from "./shell-allowlist-policy.js";
import {
  splitShellCommandSegments,
  stripLeadingEnvAssignments
} from "../../sandbox/shell/shell-command-segments.js";
import { isBlanketSafeCommandBase } from "./shell-read-only.js";
import { shellWords } from "../../sandbox/shell/shell-words.js";

export type ShellAllowRuleKind = "exact" | "partial" | "base";

export type ShellAllowRuleSuggestion = {
  /** Value stored in the allowlist (prefix or exact command). */
  value: string;
  kind: ShellAllowRuleKind;
  /** Short human label for the permission dialog. */
  label: string;
  /** Whether the dialog should pre-check this rule. */
  defaultSelected: boolean;
};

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

function firstShellCommandToken(segment: string): string {
  const trimmed = stripLeadingEnvAssignments(segment).trim();
  if (!trimmed) return "";
  const tokens = tokenizeSegment(trimmed);
  return tokens[0] ?? "";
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

  // `npm run <script>` / `pnpm run <script>` / `yarn run <script>` —
  // keep the verb+run as the partial tier (not the script name).
  if (
    (base === "npm" || base === "pnpm" || base === "yarn" || base === "bun") &&
    second === "run" &&
    tokens[2] &&
    !looksLikeFlag(tokens[2])
  ) {
    return `${literal} run`;
  }

  // `npx <pkg>` / `docker compose` / `git pull`
  return `${literal} ${second}`;
}

/** Keeps one suggestion per value; a rule the matcher would not apply to `segment` is left out. */
function addAllowRule(
  byValue: Map<string, ShellAllowRuleSuggestion>,
  segment: string,
  rule: ShellAllowRuleSuggestion
): void {
  // A rule the allowlist matcher would not apply to the segment it came from
  // would be re-asked forever.
  if (!segmentCoveredByPrefix(segment, rule.value)) return;
  const existing = byValue.get(rule.value);
  if (!existing) {
    byValue.set(rule.value, rule);
    return;
  }
  // Prefer partial over base; keep defaultSelected if either wants it.
  if (existing.kind === "base" && rule.kind === "partial") {
    byValue.set(rule.value, {
      ...rule,
      defaultSelected: existing.defaultSelected || rule.defaultSelected
    });
  } else if (rule.defaultSelected && !existing.defaultSelected) {
    byValue.set(rule.value, { ...existing, defaultSelected: true });
  }
}

/** The tiers one segment offers: its partial prefix, the exact command and the bare program. */
function segmentAllowRules(segment: string): ShellAllowRuleSuggestion[] {
  const stripped = stripLeadingEnvAssignments(segment);
  const tokens = tokenizeSegment(stripped);
  if (tokens.length === 0) return [];
  // The matcher compares the literal segment, and an env assignment changes
  // what runs: the offered value keeps it (`CI=1 npm test`), or "always"
  // would never apply to the command it was offered for.
  const envPrefix = segment.trim().slice(0, segment.trim().length - stripped.length);

  // The prefix keeps the program as written (`venv/bin/python`): the matcher
  // compares the literal segment, so a bare base name would not cover it.
  const literalBase = tokens[0]!;
  const base = basenameToken(literalBase);
  if (!base || SKIP_BASES.has(base)) return [];

  const rules: ShellAllowRuleSuggestion[] = [];
  const offered = partialPrefixFor(tokens);
  // Words the shell unquotes (`git 'pull'`) leave a prefix the literal matcher cannot apply.
  const partial =
    offered && segmentCoveredByPrefix(segment, `${envPrefix}${offered}`) ? offered : null;
  if (partial) {
    rules.push({
      value: `${envPrefix}${partial}`,
      kind: "partial",
      label: `Always allow \`${envPrefix}${partial} …\``,
      defaultSelected: true
    });
  }

  // Only a closed list of inert inspect-only tools may be granted as a bare
  // base. Any other base (an interpreter, a wrapper, a tool with an exec
  // option, a subcommand CLI) is a blanket grant for anything it can run, so
  // it is offered but never selected and the exact command stands in unless
  // a partial already covers it.
  const inert = isBlanketSafeCommandBase(base.toLowerCase());
  if (!inert && !partial && !segment.includes("\n")) {
    rules.push({
      value: segment.trim(),
      kind: "exact",
      label: "Always allow this exact command",
      defaultSelected: true
    });
  }
  rules.push({
    value: `${envPrefix}${literalBase}`,
    kind: "base",
    label: `Always allow all \`${envPrefix}${literalBase}\` commands`,
    defaultSelected: !partial && inert
  });
  return rules;
}

/** The bare base of the first real token, offered when every segment was filtered (e.g. only `cd`). */
function fallbackBaseRule(segments: readonly string[]): ShellAllowRuleSuggestion | null {
  for (const segment of segments) {
    const token = firstShellCommandToken(segment);
    const base = basenameToken(token);
    if (!base || SKIP_BASES.has(base)) continue;
    if (!segmentCoveredByPrefix(segment, token)) continue;
    return {
      value: token,
      kind: "base",
      label: `Always allow all \`${token}\` commands`,
      defaultSelected: isBlanketSafeCommandBase(base.toLowerCase())
    };
  }
  return null;
}

/**
 * Kiro-style trust tiers for a shell command permission prompt.
 *
 * Returns deduped suggestions from most specific actionable prefixes down to
 * base binaries — never floods the UI with every `cd`/`echo` hop in a chain.
 */
export function suggestShellAllowRules(command: string): ShellAllowRuleSuggestion[] {
  const trimmed = command.trim();
  if (!trimmed) return [];

  const segments = splitShellCommandSegments(trimmed);
  const byValue = new Map<string, ShellAllowRuleSuggestion>();
  for (const segment of segments) {
    for (const rule of segmentAllowRules(segment)) addAllowRule(byValue, segment, rule);
  }

  const rules = [...byValue.values()];
  // Cap noise on huge compounds: keep partials + a few bases.
  const partials = rules.filter((r) => r.kind !== "base");
  const bases = rules.filter((r) => r.kind === "base");
  const capped = [...partials, ...bases].slice(0, 6);

  // If everything was filtered (e.g. only `cd`), fall back to first real token.
  if (capped.length === 0) {
    const fallback = fallbackBaseRule(segments);
    if (fallback) return [fallback];
  }

  return capped;
}

/**
 * The prefixes the permission dialogs offer. Both clients store every offered
 * value on "always allow" and have no per-rule checkbox, so only the
 * default-selected rules are offered.
 */
export function suggestShellCommandAllowPrefixes(command: string): string[] {
  return suggestShellAllowRules(command)
    .filter((rule) => rule.defaultSelected)
    .map((rule) => rule.value);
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
  const rules = suggestShellAllowRules(trimmed);
  const inertOnly =
    rules.length > 0 && rules.every((rule) => rule.kind === "base" && rule.defaultSelected);
  return inertOnly ? rules.map((rule) => rule.value) : [trimmed];
}
