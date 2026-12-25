/**
 * The environment side of a harness-run test command: whether a package test
 * script would start long-lived external services on its own, and whether a
 * failed run failed for the environment (a taken port, an unreachable daemon,
 * a missing simulator runtime) rather than for the code. Both outcomes are
 * "not checked": the harness never starts services by itself, and nothing the
 * model edits turns an environmental failure into a pass.
 */

import {
  segmentCommandWord,
  splitShellCommandSegments
} from "../sandbox/shell/shell-command-segments.js";

/** Programs whose job is to start a container or VM the run leaves behind. */
const SERVICE_STARTING_PROGRAMS = new Set([
  "docker",
  "docker-compose",
  "podman",
  "podman-compose",
  "colima",
  "minikube"
]);

const SCRIPT_HOOKS = ["pre", "", "post"] as const;
/**
 * How deep `npm run x` chains are followed when looking for a service start.
 * @provenance cap
 */
const MAX_SCRIPT_DEPTH = 3;
const RUN_SCRIPT_RE = /^(?:npm|pnpm|yarn|bun)\s+(?:run(?:-script)?\s+)?([\w:.-]+)(?:\s|$)/;

/** Process, daemon and runtime failures that say nothing about the code under test. */
const ENVIRONMENT_FAILURE_SIGNATURES: ReadonlyArray<{ reason: string; pattern: RegExp }> = [
  {
    reason: "a host port is already in use",
    pattern: /port is already allocated|\bEADDRINUSE\b|address already in use/i
  },
  {
    reason: "the container daemon is not reachable",
    pattern:
      /cannot connect to the docker daemon|error during connect:.*docker|docker daemon is not running/i
  },
  {
    // A multi-targeted project runs each target on its own runtime; a target
    // whose runtime the machine lacks fails before one test runs.
    reason: "a target framework's runtime is not installed",
    pattern:
      /You must install or update \.NET to run this application|It was not possible to find any compatible framework version|The framework '[^'\n]+', version '[^'\n]+' (?:\([^)\n]*\) )?was not found/i
  },
  {
    reason: "the simulator runtime is not available",
    pattern:
      /CoreSimulatorService|unable to find a device matching the provided destination|no simulator runtime/i
  }
];

function scriptsOf(manifest: unknown): Record<string, string> {
  const raw = (manifest as { scripts?: unknown } | null)?.scripts;
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(
    Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === "string")
  );
}

function bodyStartsService(
  scripts: Record<string, string>,
  body: string,
  depth: number,
  seen: Set<string>
): boolean {
  for (const segment of splitShellCommandSegments(body)) {
    if (SERVICE_STARTING_PROGRAMS.has(segmentCommandWord(segment))) return true;
    const nested = RUN_SCRIPT_RE.exec(segment.trim())?.[1];
    if (
      nested &&
      depth < MAX_SCRIPT_DEPTH &&
      scriptStartsService(scripts, nested, depth + 1, seen)
    ) {
      return true;
    }
  }
  return false;
}

function scriptStartsService(
  scripts: Record<string, string>,
  name: string,
  depth: number,
  seen: Set<string>
): boolean {
  return SCRIPT_HOOKS.some((hook) => {
    const key = `${hook}${name}`;
    const body = scripts[key];
    if (body === undefined || seen.has(key)) return false;
    seen.add(key);
    return bodyStartsService(scripts, body, depth, seen);
  });
}

/** Whether running the manifest's `test` script (hooks and scripts it runs included) starts a container or VM. */
export function testScriptStartsExternalService(manifest: unknown): boolean {
  return scriptStartsService(scriptsOf(manifest), "test", 0, new Set());
}

/** Why a failed test run was environmental, or null when its output shows no such cause. */
export function environmentBlockedReason(output: string): string | null {
  return ENVIRONMENT_FAILURE_SIGNATURES.find((sig) => sig.pattern.test(output))?.reason ?? null;
}
