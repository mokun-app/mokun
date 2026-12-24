/**
 * Container resources a command creates or removes, read from LITERAL argv.
 *
 * Feeds the session ledger (`session-owned-resources.ts`) and the one decision
 * the ask policy takes from it: a `docker rm -f` of a container this session
 * itself created is not the destructive act its flag suggests. Both sides read
 * the same parse, and both fail closed — anything that is not plain text (an
 * expansion, a substitution, a wrapper, a path-qualified binary, an option
 * outside the closed sets below) is "unknown", never a guess.
 */

import path from "node:path";

import { classifyShellSafety } from "../tools/shell/shell-safety-policy.js";
import { splitPureAndChain } from "../tools/shell/shell-and-chain.js";
import { shellWords } from "../tools/shell/shell-words.js";

export type ContainerEngine = "docker" | "podman";
export type OwnedResourceKind = "container" | "network" | "volume";

export interface OwnedResource {
  engine: ContainerEngine;
  kind: OwnedResourceKind;
  name: string;
}

/** What one literal engine command does to the ledger. */
export type ResourceChange =
  | { change: "create"; resources: OwnedResource[] }
  | { change: "remove"; verb: "rm" | "kill" | "stop"; resources: OwnedResource[] };

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

/** Options of `run` / `create` that take a value, and the ones that do not. */
const RUN_VALUE_OPTIONS = new Set(
  (
    "--name --env -e --env-file --publish -p --volume -v --mount -w --workdir --network --net " +
    "--network-alias -u --user --hostname -h --entrypoint --restart --memory -m --cpus --label -l " +
    "--label-file --platform --add-host --cap-add --cap-drop --device --dns --health-cmd " +
    "--health-interval --health-retries --health-timeout --health-start-period --log-driver " +
    "--log-opt --pull --shm-size --tmpfs --ulimit --volumes-from --expose --attach -a --cidfile " +
    "--stop-signal --stop-timeout --security-opt --runtime --gpus --group-add --ip --ip6 --pid " +
    "--ipc --uts --userns --cgroupns --memory-swap --cpu-shares --cpuset-cpus --annotation " +
    "--domainname --link --mac-address --pids-limit --sysctl --storage-opt --isolation"
  ).split(" ")
);
const RUN_BOOLEAN_OPTIONS = new Set(
  (
    "--detach -d --interactive -i --tty -t --rm --privileged --read-only --init --publish-all -P " +
    "--no-healthcheck --sig-proxy --quiet -q --oom-kill-disable"
  ).split(" ")
);
const RUN_VALUE_SHORT = new Set("epvwuhmla".split(""));
const RUN_BOOLEAN_SHORT = new Set("ditPq".split(""));

const NETWORK_VALUE_OPTIONS = new Set(
  "--driver -d --subnet --gateway --ip-range --label --opt -o --ipam-driver --ipam-opt --aux-address --scope".split(
    " "
  )
);
const NETWORK_BOOLEAN_OPTIONS = new Set(
  "--attachable --internal --ipv6 --ingress --config-only".split(" ")
);
const VOLUME_VALUE_OPTIONS = new Set("--driver -d --label --opt -o --name".split(" "));

interface OptionSpec {
  values: ReadonlySet<string>;
  booleans: ReadonlySet<string>;
  shortValues?: ReadonlySet<string>;
  shortBooleans?: ReadonlySet<string>;
}

interface ParsedOptions {
  /** Option name -> every value given (booleans carry an empty string). */
  options: Map<string, string[]>;
  positionals: string[];
}

/**
 * Split `args` into options and positionals under a closed option set; null on
 * the first option the set does not know. With `stopAtFirstPositional`, the
 * rest after it (a container's own command line) is not read.
 */
function parseOptions(
  args: readonly string[],
  spec: OptionSpec,
  stopAtFirstPositional: boolean
): ParsedOptions | null {
  const options = new Map<string, string[]>();
  const positionals: string[] = [];
  const add = (name: string, value: string) =>
    options.set(name, [...(options.get(name) ?? []), value]);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--") {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (!arg.startsWith("-") || arg === "-") {
      positionals.push(arg);
      if (stopAtFirstPositional) break;
      continue;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      const name = eq === -1 ? arg : arg.slice(0, eq);
      if (spec.values.has(name)) {
        const value = eq === -1 ? args[(i += 1)] : arg.slice(eq + 1);
        if (value === undefined) return null;
        add(name, value);
      } else if (spec.booleans.has(name)) add(name, "");
      else return null;
      continue;
    }
    const letter = arg[1]!;
    if (spec.shortValues?.has(letter)) {
      const value = arg.length > 2 ? arg.slice(2) : args[(i += 1)];
      if (value === undefined) return null;
      add(`-${letter}`, value);
    } else if (spec.values.has(arg)) {
      const value = args[(i += 1)];
      if (value === undefined) return null;
      add(arg, value);
    } else if ([...arg.slice(1)].every((c) => spec.shortBooleans?.has(c))) {
      add(arg, "");
    } else return null;
  }
  return { options, positionals };
}

function createdContainer(args: readonly string[], engine: ContainerEngine): ResourceChange | null {
  const parsed = parseOptions(
    args,
    {
      values: RUN_VALUE_OPTIONS,
      booleans: RUN_BOOLEAN_OPTIONS,
      shortValues: RUN_VALUE_SHORT,
      shortBooleans: RUN_BOOLEAN_SHORT
    },
    true
  );
  // Without an image the command never creates anything.
  if (!parsed || parsed.positionals.length === 0) return null;
  const names = parsed.options.get("--name") ?? [];
  if (names.length === 0) return { change: "create", resources: [] };
  const [name] = names;
  if (names.length > 1 || !name || !NAME_RE.test(name)) return null;
  // `--rm` removes the container when it exits: the name outlives the thing.
  if (parsed.options.has("--rm")) return { change: "create", resources: [] };
  return { change: "create", resources: [{ engine, kind: "container", name }] };
}

function createdNamed(
  args: readonly string[],
  engine: ContainerEngine,
  kind: "network" | "volume"
): ResourceChange | null {
  const parsed = parseOptions(
    args,
    kind === "network"
      ? { values: NETWORK_VALUE_OPTIONS, booleans: NETWORK_BOOLEAN_OPTIONS }
      : { values: VOLUME_VALUE_OPTIONS, booleans: new Set() },
    false
  );
  if (!parsed) return null;
  const declared = parsed.options.get("--name") ?? [];
  const names = [...parsed.positionals, ...declared];
  if (names.length === 0) return { change: "create", resources: [] };
  const [name] = names;
  if (names.length > 1 || !name || !NAME_RE.test(name)) return null;
  return { change: "create", resources: [{ engine, kind, name }] };
}

/** Names a removal verb acts on: only `-f` / `--force` where the verb has them, every operand a plain name. */
function removedNames(args: readonly string[], allowForce: boolean): string[] | null {
  const names: string[] = [];
  for (const arg of args) {
    if (allowForce && (arg === "-f" || arg === "--force")) continue;
    if (!NAME_RE.test(arg)) return null;
    names.push(arg);
  }
  return names.length > 0 ? names : null;
}

function removal(
  verb: "rm" | "kill" | "stop",
  kind: "container" | "network",
  args: readonly string[],
  engine: ContainerEngine
): ResourceChange | null {
  const names = removedNames(args, verb === "rm");
  return names
    ? { change: "remove", verb, resources: names.map((name) => ({ engine, kind, name })) }
    : null;
}

/** What one segment's argv does to the ledger; null for anything not provably a plain engine command. */
function changeOfArgv(argv: readonly string[]): ResourceChange | null {
  const [binary, first, second] = argv;
  if (binary !== "docker" && binary !== "podman") return null;
  if (!first || first.startsWith("-")) return null;
  const engine = binary;
  const grouped = first === "container" || first === "network" || first === "volume";
  const verb = grouped ? second : first;
  const rest = argv.slice(grouped ? 3 : 2);
  if (!verb) return null;
  if (!grouped || first === "container") {
    if (verb === "run" || verb === "create") return createdContainer(rest, engine);
    if (verb === "rm" || verb === "kill" || verb === "stop")
      return removal(verb, "container", rest, engine);
    return null;
  }
  if (first === "network") {
    if (verb === "create") return createdNamed(rest, engine, "network");
    if (verb === "rm") return removal("rm", "network", rest, engine);
    return null;
  }
  return verb === "create" ? createdNamed(rest, engine, "volume") : null;
}

/** Trailing redirections that only drop or merge output; read off the raw text, so a quoted `">"` never passes for one. */
const TRAILING_OUTPUT_REDIRECTS = /(?:\s+(?:2>&1|(?:&|[12])?>\s*\/dev\/null))+\s*$/;

/** The argv of one plain simple command, or null when any word is unknown at read time. */
function literalArgv(part: string): string[] | null {
  const words = shellWords(part.replace(TRAILING_OUTPUT_REDIRECTS, ""));
  if (words.some((word) => word.expands || /[<>]/.test(word.text))) return null;
  return words.map((word) => word.text);
}

interface LiteralPart {
  text: string;
  argv: string[] | null;
}

/** The parts of a straight `a && b && c` command, each with its literal argv (null = unknown). */
function literalParts(command: string): LiteralPart[] | null {
  const parts = splitPureAndChain(command.replace(/\\\r?\n/g, " "));
  return parts ? parts.map((text) => ({ text, argv: literalArgv(text) })) : null;
}

/**
 * Every ledger-relevant change of a straight `&&` chain, in order. Only the
 * chain's full success makes them facts, so the caller applies them after an
 * exit code of 0 and never otherwise.
 */
export function resourceChangesOf(command: string): ResourceChange[] {
  const changes: ResourceChange[] = [];
  const parts = literalParts(command) ?? [];
  // A step that may have pointed the engine elsewhere makes every create of the chain unplaceable.
  if (ENDPOINT_ENV.test(command) || parts.some(movesEndpoint)) return changes;
  for (const part of parts) {
    const change = part.argv ? changeOfArgv(part.argv) : null;
    if (change) changes.push(change);
  }
  return changes;
}

/** Environment and endpoint selectors: a remove aimed at another daemon is not the one that was created. */
const ENDPOINT_ENV = /\b(?:DOCKER|PODMAN|CONTAINER|BUILDKIT|COMPOSE)_[A-Z0-9_]+/;
const ENV_BUILTINS = new Set([
  "export",
  "env",
  "set",
  "declare",
  "typeset",
  "unset",
  "local",
  "readonly",
  "alias",
  "unalias",
  "source",
  ".",
  "eval"
]);
const ENDPOINT_FLAGS = new Set([
  "-H",
  "--host",
  "--context",
  "-c",
  "--config",
  "--connection",
  "--url",
  "-r",
  "--remote"
]);

/** A leading `NAME=value`: an environment the part (or the rest of the chain) runs under. */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** A part that could move the engine endpoint for the resources the chain creates or removes. */
function movesEndpoint(part: LiteralPart): boolean {
  const words = shellWords(part.text).map((word) => word.text);
  const [binary] = words;
  if (!binary) return false;
  if (ENV_BUILTINS.has(binary) || ASSIGNMENT.test(binary)) return true;
  if (binary !== "docker" && binary !== "podman") return false;
  return words.some(
    (word) =>
      ENDPOINT_FLAGS.has(word) ||
      word.startsWith("--host=") ||
      word.startsWith("--context=") ||
      word.startsWith("--connection=") ||
      word === "context" ||
      word === "connection"
  );
}

function removesOnlyOwned(part: LiteralPart, owned: readonly OwnedResource[]): boolean {
  const change = part.argv ? changeOfArgv(part.argv) : null;
  if (change?.change !== "remove") return false;
  return change.resources.every((resource) =>
    owned.some(
      (entry) =>
        entry.engine === resource.engine &&
        entry.kind === resource.kind &&
        entry.name === resource.name
    )
  );
}

/**
 * Whether a flagged command is nothing but `rm` of paths inside THIS session's
 * scratch folder (`.mokun/tmp/<session>/`, created for it and cleared when it
 * closes), plus steps that would not themselves ask. Relative operands resolve
 * from the workspace root and each literal `cd` on the way; anything not
 * literal (an expansion, a glob the shell expands) keeps the ask.
 */
export function removesOnlyOwnScratch(
  command: string,
  scratchRel: string,
  workspaceRoot: string
): boolean {
  if (!scratchRel || !workspaceRoot) return false;
  const parts = literalParts(command);
  if (!parts) return false;
  const scratch = path.resolve(workspaceRoot, scratchRel);
  let cwd = path.resolve(workspaceRoot);
  const scratchParts: LiteralPart[] = [];
  for (const part of parts) {
    const argv = part.argv;
    if (argv?.[0] === "cd" && argv.length === 2) {
      cwd = path.resolve(cwd, argv[1]!);
      continue;
    }
    if (argv?.[0] !== "rm") continue;
    const operands = argv.slice(1).filter((word) => !word.startsWith("-"));
    const inside = (operand: string) => {
      if (/[*?[]/.test(operand)) return false;
      const relative = path.relative(scratch, path.resolve(cwd, operand));
      return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
    };
    if (operands.length > 0 && operands.every(inside)) scratchParts.push(part);
  }
  if (scratchParts.length === 0) return false;
  const residual = parts
    .filter((part) => !scratchParts.includes(part))
    .map((part) => part.text)
    .join(" && ");
  return residual === "" || classifyShellSafety(residual, workspaceRoot).level === "none";
}

/**
 * Whether a flagged command is nothing but removals of resources THIS session
 * created, plus steps that would not themselves ask. The caller has already
 * excluded `escalate` and forced asks. True demotes the command's safety flag
 * (standing consent then answers as for any unflagged command); anything
 * short of a provable match keeps the ask.
 */
export function removesOnlySessionOwned(
  command: string,
  session: { ownedResources?: readonly OwnedResource[]; ownScratchFolder?: string },
  workspaceRoot: string
): boolean {
  if (removesOnlyOwnScratch(command, session.ownScratchFolder ?? "", workspaceRoot)) return true;
  const owned = session.ownedResources ?? [];
  if (owned.length === 0 || ENDPOINT_ENV.test(command)) return false;
  const parts = literalParts(command);
  if (!parts) return false;
  const ownedParts = parts.filter((part) => removesOnlyOwned(part, owned));
  if (ownedParts.length === 0) return false;
  const others = parts.filter((part) => !ownedParts.includes(part));
  if (others.some(movesEndpoint)) return false;
  const residual = others.map((part) => part.text).join(" && ");
  return residual === "" || classifyShellSafety(residual, workspaceRoot).level === "none";
}
