/**
 * Destructive-command rules for docker, podman, compose, kubectl and helm.
 */
import {
  DOCKER_GLOBAL_VALUE_OPTIONS,
  KUBECTL_GLOBAL_VALUE_OPTIONS,
  HELM_GLOBAL_VALUE_OPTIONS
} from "./shell-global-options.js";
import type { Reason } from "./shell-safety-commands.js";

type FlagSet = ReadonlySet<string>;

const flags = (...names: string[]): FlagSet => new Set(names);

const DOCKER_VALUE_FLAGS = DOCKER_GLOBAL_VALUE_OPTIONS;
const COMPOSE_VALUE_FLAGS = flags(
  "-f",
  "--file",
  "-p",
  "--project-name",
  "--project-directory",
  "--env-file",
  "--profile",
  "--ansi",
  "--parallel",
  "--progress",
  "-H",
  "--host",
  "--context"
);
const KUBECTL_VALUE_FLAGS = KUBECTL_GLOBAL_VALUE_OPTIONS;
const HELM_VALUE_FLAGS = HELM_GLOBAL_VALUE_OPTIONS;

/** Operands of `args` (flags and the values of known value-flags stepped over), with their positions. */
function operands(args: readonly string[], valueFlags: FlagSet, from = 0): Array<[string, number]> {
  const found: Array<[string, number]> = [];
  for (let i = from; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--") {
      args.slice(i + 1).forEach((rest, k) => found.push([rest, i + 1 + k]));
      break;
    }
    if (arg.startsWith("-") && arg !== "-") {
      if (!arg.includes("=") && valueFlags.has(arg)) i += 1;
      continue;
    }
    found.push([arg, i]);
  }
  return found;
}

const isVolumesFlag = (arg: string): boolean => /^(?:-v|--volumes(?:=true)?)$/.test(arg);

export function composeReason(args: readonly string[], from: number): Reason | null {
  const [verb] = operands(args, COMPOSE_VALUE_FLAGS, from);
  const rest = verb ? args.slice(verb[1] + 1) : [];
  if (verb?.[0] === "rm" && rest.some(isRecursiveOrForceFlag)) {
    return "ask.safety_reason.rm_recursive_or_forced";
  }
  if (verb?.[0] !== "down") return null;
  return rest.some(isVolumesFlag) ? "ask.safety_reason.docker_compose_down_volumes" : null;
}

const DOCKER_PRUNABLE = new Set(["system", "container", "image", "network", "builder", "buildx"]);

/** `docker <group> <verb>` object groups: `container rm` is `rm` for containers. */
const DOCKER_OBJECT_GROUPS = new Set([
  "buildx",
  "container",
  "image",
  "network",
  "volume",
  "service",
  "secret",
  "config",
  "plugin",
  "context",
  "node",
  "stack"
]);

/** A flag the generic delete pattern read as recursive or forced: a short cluster with `r` or `f`, or the long forms. */
const isRecursiveOrForceFlag = (arg: string): boolean =>
  /^(?:-[a-zA-Z]*[rf][a-zA-Z]*|--force(?:=true)?|--recursive)$/.test(arg);

/** The verb a docker / podman argv runs, with its object group (`container rm` → group `container`) and its index in `args`. */
function dockerVerb(
  args: readonly string[]
): { group?: string; verb: string; at: number; rest: string[] } | null {
  const [first, second] = operands(args, DOCKER_VALUE_FLAGS, 0);
  if (!first) return null;
  if (second && DOCKER_OBJECT_GROUPS.has(first[0])) {
    return { group: first[0], verb: second[0], at: second[1], rest: args.slice(second[1] + 1) };
  }
  return { verb: first[0], at: first[1], rest: args.slice(first[1] + 1) };
}

export function dockerReason(args: readonly string[]): Reason | null {
  const [verb, sub] = operands(args, DOCKER_VALUE_FLAGS, 0);
  if (!verb) return null;
  if (verb[0] === "compose") return composeReason(args, verb[1] + 1);
  if (verb[0] === "volume" && sub && ["rm", "remove", "prune"].includes(sub[0])) {
    return "ask.safety_reason.docker_volume_rm";
  }
  if (DOCKER_PRUNABLE.has(verb[0]) && sub?.[0] === "prune")
    return "ask.safety_reason.docker_system_prune";
  const run = dockerVerb(args);
  if (!run) return null;
  const ofContainers = run.group === undefined || run.group === "container";
  if (ofContainers && run.verb === "kill") return "ask.safety_reason.docker_container_remove";
  if (run.verb === "rm" && run.rest.some(isRecursiveOrForceFlag)) {
    return ofContainers
      ? "ask.safety_reason.docker_container_remove"
      : "ask.safety_reason.rm_recursive_or_forced";
  }
  return null;
}

export function kubectlReason(args: readonly string[]): Reason | null {
  return operands(args, KUBECTL_VALUE_FLAGS)[0]?.[0] === "delete"
    ? "ask.safety_reason.kubectl_delete"
    : null;
}

export function helmReason(args: readonly string[]): Reason | null {
  const verb = operands(args, HELM_VALUE_FLAGS)[0]?.[0];
  return verb === "uninstall" || verb === "delete" ? "ask.safety_reason.helm_uninstall" : null;
}
