/**
 * Operations a chat may allow as a whole when a command leaves the sandbox.
 *
 * An escalated command runs unsandboxed, so its chat grant is the exact
 * command: a prefix would also cover flags and operands that run other code or
 * change scope (`git fetch --upload-pack=…`, `docker run -v /:/host`). Asking
 * again for every variation of one harmless operation teaches clicking
 * through instead. This table names the operations whose variations are
 * harmless and says which words may vary: the options listed here and operands
 * of the declared shape. A command is an operation only when every word is
 * covered; anything else keeps its exact grant.
 *
 * Left out on purpose: whatever sends (`git push`, `gh api`, `gh pr create`),
 * installs (`npm install`, `pip install`), runs an image or a shell with
 * options of its own (`docker run`, `docker exec`), deletes (`compose down
 * -v`), or prints what other projects hold (`docker inspect`, `docker logs`
 * of any container, `compose config`, `gh auth token`, `gh … --repo`,
 * `kubectl get`). The project's test and build runners are left out too:
 * their option lists were written for the sandbox, and unsandboxed they reach
 * further (`dotnet test -p:PostBuildEvent=…`, `xcodebuild -exportArchive`,
 * `mypy --install-types`).
 *
 * A grant fixes the words, not the project: its code and files (a compose
 * file, a test) can change between runs, exactly as under an exact grant.
 */

import path from "node:path";

import { parseShell, type ShellUnit } from "../../sandbox/shell/shell-parse.js";
import { workspaceRelativeFile } from "./shell-runner-hazards.js";
import { canonicalizeSandboxPath } from "../../sandbox/cache-paths.js";
import { physicalPath } from "./shell-workspace-removal.js";

type WordCheck = (word: string) => boolean;

interface OperationArgs {
  /** Options without a value. */
  flags?: readonly string[];
  /** Options with a value, and the values covered. */
  values?: Readonly<Record<string, WordCheck>>;
  /** The verb only lists or shows: every literal option is covered, but for `never`. */
  anyOption?: true;
  /** Options a showing verb does not get: they reach another project or leave the terminal. */
  never?: readonly string[];
  /** What a bare word may be; absent means the operation takes none. */
  operand?: WordCheck;
}

/** A remote, ref, service or container name: no url, no refspec, no option. */
const isName: WordCheck = (word) =>
  /^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(word) && !word.includes("..");
const isNumber: WordCheck = (word) => /^\d+$/.test(word);
const isLiteral: WordCheck = (word) => !word.startsWith("-");
const oneOf =
  (...allowed: string[]): WordCheck =>
  (word) =>
    allowed.includes(word);

/** docker reads these only before the verb today; a view never gets to pick another daemon. */
const SHOWS: OperationArgs = {
  anyOption: true,
  never: ["-H", "--host", "--context", "--config"],
  operand: isLiteral
};
/**
 * A `gh` view of this repository. A bare word is a number, a name or an
 * option's value (`--jq .title`); one with a slash would name another
 * repository or a url.
 */
const GH_SHOWS: OperationArgs = {
  anyOption: true,
  // A jq or template expression reads the process environment (`env.NAME`).
  never: ["-R", "--repo", "-w", "--web", "-q", "--jq", "-t", "--template"],
  operand: (word) => isLiteral(word) && !word.includes("/")
};
const TIMEOUT = { "-t": isNumber, "--timeout": isNumber };

/** `<program> <verb…>` → the words that may follow it. */
const OPERATIONS: Readonly<Record<string, OperationArgs>> = {
  "git fetch": {
    flags: [
      "--all",
      "--prune",
      "-p",
      "--prune-tags",
      "--tags",
      "-t",
      "--no-tags",
      "-q",
      "--quiet",
      "-v",
      "--verbose",
      "--progress",
      "--dry-run",
      "--unshallow"
    ],
    values: { "--depth": isNumber, "-j": isNumber, "--jobs": isNumber },
    operand: isName
  },
  "git pull": {
    flags: [
      "--rebase",
      "--no-rebase",
      "--ff-only",
      "--ff",
      "--no-ff",
      "--prune",
      "-p",
      "--tags",
      "--no-tags",
      "--autostash",
      "--no-autostash",
      "-q",
      "--quiet",
      "-v",
      "--verbose",
      "--progress"
    ],
    operand: isName
  },
  "gh auth status": {},
  "gh pr view": GH_SHOWS,
  "gh pr list": GH_SHOWS,
  "gh pr checks": GH_SHOWS,
  "gh pr diff": GH_SHOWS,
  "gh pr status": GH_SHOWS,
  "gh run view": GH_SHOWS,
  "gh run list": GH_SHOWS,
  "gh run watch": GH_SHOWS,
  "gh issue view": GH_SHOWS,
  "gh issue list": GH_SHOWS,
  "gh issue status": GH_SHOWS,
  "gh release view": GH_SHOWS,
  "gh release list": GH_SHOWS,
  "gh repo view": GH_SHOWS,
  "gh workflow view": GH_SHOWS,
  "gh workflow list": GH_SHOWS,
  "docker ps": SHOWS,
  "docker images": SHOWS,
  "docker stats": SHOWS,
  "docker port": SHOWS,
  "docker version": SHOWS,
  "docker info": SHOWS
};

/** `docker compose <verb>`; the options that delete volumes or images are not listed. */
const COMPOSE_VERBS: Readonly<Record<string, OperationArgs>> = {
  up: {
    flags: [
      "-d",
      "--detach",
      "--build",
      "--no-build",
      "--force-recreate",
      "--no-recreate",
      "--remove-orphans",
      "--no-deps",
      "--no-start",
      "--wait",
      "--quiet-pull",
      "--no-color"
    ],
    values: {
      ...TIMEOUT,
      "--wait-timeout": isNumber,
      "--scale": (word) => /^[A-Za-z0-9_.-]+=\d+$/.test(word),
      "--pull": oneOf("always", "missing", "never")
    },
    operand: isName
  },
  down: { flags: ["--remove-orphans"], values: TIMEOUT, operand: isName },
  build: {
    flags: ["--no-cache", "--pull", "-q", "--quiet", "--with-dependencies"],
    values: { "--progress": oneOf("auto", "plain", "tty", "quiet") },
    operand: isName
  },
  pull: {
    flags: ["-q", "--quiet", "--ignore-pull-failures", "--include-deps", "--ignore-buildable"],
    operand: isName
  },
  restart: { values: TIMEOUT, operand: isName },
  stop: { values: TIMEOUT, operand: isName },
  start: { operand: isName },
  ps: SHOWS,
  logs: SHOWS,
  top: SHOWS,
  images: SHOWS,
  port: SHOWS,
  ls: SHOWS,
  version: SHOWS
};
/** Options between `compose` and its verb that pick the project. */
const COMPOSE_SCOPE: Readonly<Record<string, WordCheck>> = {
  "-f": workspaceRelativeFile,
  "--file": workspaceRelativeFile,
  "--env-file": workspaceRelativeFile,
  "-p": isName,
  "--project-name": isName,
  "--profile": isName
};

function argsCovered(spec: OperationArgs, args: readonly string[]): boolean {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (!arg.startsWith("-")) {
      if (!spec.operand?.(arg)) return false;
      continue;
    }
    if (arg === "-" || arg === "--") return false;
    const eq = arg.startsWith("--") ? arg.indexOf("=") : -1;
    if (spec.never?.includes(eq > 0 ? arg.slice(0, eq) : arg)) return false;
    if (spec.anyOption || spec.flags?.includes(arg)) continue;
    const check = spec.values?.[eq > 0 ? arg.slice(0, eq) : arg];
    const value = eq > 0 ? arg.slice(eq + 1) : args[(i += 1)];
    if (!check || value === undefined || !check(value)) return false;
  }
  return true;
}

function composeOperation(program: string, words: readonly string[]): string | undefined {
  let i = 0;
  for (; COMPOSE_SCOPE[words[i] ?? ""]; i += 2) {
    if (!COMPOSE_SCOPE[words[i]!]!(words[i + 1] ?? "")) return undefined;
  }
  const verb = words[i] ?? "";
  const spec = Object.hasOwn(COMPOSE_VERBS, verb) ? COMPOSE_VERBS[verb] : undefined;
  return spec && argsCovered(spec, words.slice(i + 1)) ? `${program} ${verb}` : undefined;
}

/** The words of a unit that is one plain command; a redirect may only join descriptors or discard. */
function plainWords(unit: ShellUnit): string[] | undefined {
  const words: string[] = [];
  for (const word of unit.words) {
    if (word.role === "redirect") continue;
    if (word.role === "target") {
      if (word.expands || word.text !== "/dev/null") return undefined;
      continue;
    }
    if (word.expands || (word.role !== "name" && word.role !== "arg")) return undefined;
    words.push(word.text);
  }
  return words;
}

function operationOfUnit(unit: ShellUnit): string | undefined {
  const words = plainWords(unit);
  if (!words) return undefined;
  const [program, ...rest] = words;
  if (program === "docker" && rest[0] === "compose") {
    return composeOperation("docker compose", rest.slice(1));
  }
  if (program === "docker-compose") return composeOperation("docker-compose", rest);
  for (const depth of [2, 1]) {
    const key = [program, ...rest.slice(0, depth)].join(" ");
    if (rest.length >= depth && Object.hasOwn(OPERATIONS, key)) {
      return argsCovered(OPERATIONS[key]!, rest.slice(depth)) ? key : undefined;
    }
  }
  return undefined;
}

const COUNT_ARGS = /^(?:-n|-c|-\d+|-n\d+|\d+)$/;
/**
 * Filters a result may be piped into. They read standard input only: a file
 * operand would be read outside the sandbox, so none is covered.
 */
const FILTERS: Readonly<Record<string, (args: readonly string[]) => boolean>> = {
  tail: (args) => args.every((arg) => COUNT_ARGS.test(arg)),
  head: (args) => args.every((arg) => COUNT_ARGS.test(arg)),
  wc: (args) => args.every((arg) => /^-[lwcm]+$/.test(arg)),
  sort: (args) => args.every((arg) => /^-[bdfgnru]+$/.test(arg)),
  uniq: (args) => args.every((arg) => /^-[cdu]+$/.test(arg)),
  cat: (args) => args.length === 0,
  // Options that only shape matching, then exactly one pattern: no `-r`, no `-f`, no file.
  grep: (args) =>
    args.length > 0 &&
    !args.at(-1)!.startsWith("-") &&
    args.slice(0, -1).every((arg) => /^-[ivEFwxnco]+$/.test(arg))
};

function isFilterStage(unit: ShellUnit): boolean {
  const words = unit.connector === "|" ? plainWords(unit) : undefined;
  const name = words?.[0];
  return name !== undefined && Object.hasOwn(FILTERS, name) && FILTERS[name]!(words!.slice(1));
}

/**
 * Whether the leading `cd` steps stay in the workspace. Each target is walked
 * from the directory before it with links followed, so a link inside the
 * workspace that points out of it does not count as inside.
 */
function entersWorkspaceOnly(steps: readonly ShellUnit[], root?: string, cwd?: string): boolean {
  if (steps.length === 0) return true;
  if (root === undefined) return false;
  const canonical = canonicalizeSandboxPath(path.resolve(root));
  let at = canonicalizeSandboxPath(path.resolve(cwd ?? root));
  for (const step of steps) {
    const target = step.words[1];
    const plain =
      step.words.length === 2 &&
      step.words.every((word) => word.role === "name" || word.role === "arg");
    if (!plain || !target || target.expands || /^[-~]/.test(target.text)) return false;
    at = physicalPath(at, target.text);
    if (at !== canonical && !at.startsWith(`${canonical}${path.sep}`)) return false;
  }
  return true;
}

/**
 * The operation a command line is, as the name its chat grant carries
 * (`git fetch`, `docker compose up`), or undefined when the line is anything
 * else. The line may enter a folder of the workspace first (`cd app &&`) and
 * pipe the result into a filter (`| tail -20`). `cwd` is the directory the
 * call starts in.
 */
export function escalationOperationOf(
  command: string,
  workspaceRoot?: string,
  cwd?: string
): string | undefined {
  const parse = parseShell(command);
  if (!parse.ok || parse.nests.length > 0) return undefined;
  if (parse.units.some((unit) => unit.kind !== "command")) return undefined;
  const at = parse.units.findIndex((unit) => unit.words[0]?.text !== "cd");
  // Nothing may trail the last command (`&` would run it beside whatever follows).
  if (at < 0 || command.slice(parse.units.at(-1)!.end).trim() !== "") return undefined;
  const before = parse.units.slice(0, at);
  const unit = parse.units[at]!;
  // Each step must have succeeded for the next to run: `cd app && …`, never `cd app; …`.
  const chained = [...before.slice(1), unit].every((step) => at === 0 || step.connector === "&&");
  if (!chained || !entersWorkspaceOnly(before, workspaceRoot, cwd)) return undefined;
  return parse.units.slice(at + 1).every(isFilterStage) ? operationOfUnit(unit) : undefined;
}
