import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { checkToolchainVersions, type ToolchainProbe } from "./workspace-toolchain-versions.js";

export interface EnvironmentFinding {
  severity: "error" | "warning";
  rule: string;
  message: string;
  file?: string;
}

export interface EnvironmentCheckResult {
  success: boolean;
  summary: string;
  findings: EnvironmentFinding[];
}

export interface EnvironmentCheckDeps {
  /** Test seam — production runs the toolchain in the agent shell. Version of a toolchain as the agent shell resolves it, or null when it cannot run. */
  toolchainVersion?: ToolchainProbe;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homedir?: string;
}

const ENV_EXAMPLE_CANDIDATES = [".env.example", ".env.sample", ".env.template"] as const;

/** `.env`, `.env.local`, `.env.development`, … — any real (non-example) env file. */
function hasRealEnvFile(workspaceRoot: string): boolean {
  try {
    return readdirSync(workspaceRoot).some(
      (name) =>
        (name === ".env" || name.startsWith(".env.")) &&
        !(ENV_EXAMPLE_CANDIDATES as readonly string[]).includes(name)
    );
  } catch (error) {
    noteSuppressedError("workspace-environment-check.hasRealEnvFile", error, "probe");
    return false;
  }
}

function checkMissingEnv(workspaceRoot: string, findings: EnvironmentFinding[]): void {
  const example = ENV_EXAMPLE_CANDIDATES.find((name) => existsSync(path.join(workspaceRoot, name)));
  if (!example || hasRealEnvFile(workspaceRoot)) return;
  findings.push({
    severity: "warning",
    rule: "missing-env-file",
    message: `${example} exists but no .env file does — copy it and fill in the values before running.`,
    file: example
  });
}

const DOCKER_COMPOSE_CANDIDATES = [
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml"
] as const;

const DOCKER_WINDOWS_PIPE = "//./pipe/docker_engine";

/** Colima keeps one socket per profile under `~/.colima/<profile>/`. */
function colimaSockets(home: string): string[] {
  try {
    return readdirSync(path.join(home, ".colima")).map((profile) =>
      path.join(home, ".colima", profile, "docker.sock")
    );
  } catch (error) {
    noteSuppressedError("workspace-environment-check.colimaSockets", error, "probe");
    return [];
  }
}

function dockerSocketCandidates(
  deps: Required<Omit<EnvironmentCheckDeps, "toolchainVersion">>
): string[] {
  const { env, platform, homedir: home } = deps;
  return [
    "/var/run/docker.sock",
    "/run/docker.sock",
    ...(env.XDG_RUNTIME_DIR ? [path.join(env.XDG_RUNTIME_DIR, "docker.sock")] : []),
    path.join(home, ".docker/run/docker.sock"),
    path.join(home, ".docker/desktop/docker.sock"),
    path.join(home, ".orbstack/run/docker.sock"),
    path.join(home, ".rd/docker.sock"),
    ...colimaSockets(home),
    ...(platform === "win32" ? [DOCKER_WINDOWS_PIPE] : [])
  ];
}

/**
 * A daemon the user pointed DOCKER_HOST at: a unix socket must exist, any
 * other transport (tcp, ssh, npipe) is a remote daemon this check cannot probe.
 */
function dockerHostReachable(host: string | undefined): boolean | null {
  const value = host?.trim();
  if (!value) return null;
  if (value.startsWith("unix://")) return existsSync(value.slice("unix://".length));
  return true;
}

function checkDockerSocket(
  workspaceRoot: string,
  findings: EnvironmentFinding[],
  deps: Required<Omit<EnvironmentCheckDeps, "toolchainVersion">>
): void {
  const hasDockerfile = existsSync(path.join(workspaceRoot, "Dockerfile"));
  const composeFile = DOCKER_COMPOSE_CANDIDATES.find((name) =>
    existsSync(path.join(workspaceRoot, name))
  );
  if (!hasDockerfile && !composeFile) return;
  const configured = dockerHostReachable(deps.env.DOCKER_HOST);
  if (configured === true) return;
  if (configured === null && dockerSocketCandidates(deps).some((p) => p && existsSync(p))) return;
  const file = hasDockerfile ? "Dockerfile" : composeFile;
  findings.push({
    severity: "warning",
    rule: "docker-socket-unavailable",
    message:
      "A Dockerfile or compose file exists but no Docker socket was found — Docker may not be running.",
    ...(file ? { file } : {})
  });
}

export async function workspaceEnvironmentCheck(
  workspaceRoot: string,
  deps: EnvironmentCheckDeps = {}
): Promise<string> {
  const findings: EnvironmentFinding[] = [];
  findings.push(...(await checkToolchainVersions(workspaceRoot, deps.toolchainVersion)));
  checkMissingEnv(workspaceRoot, findings);
  checkDockerSocket(workspaceRoot, findings, {
    env: deps.env ?? process.env,
    platform: deps.platform ?? process.platform,
    homedir: deps.homedir ?? os.homedir()
  });
  const errorCount = findings.filter((f) => f.severity === "error").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;
  return JSON.stringify({
    success: errorCount === 0,
    summary:
      findings.length === 0
        ? "Environment preflight passed — toolchain versions match, .env and Docker prerequisites are satisfied."
        : `${errorCount} error(s), ${warningCount} warning(s) in environment preflight.`,
    findings
  } satisfies EnvironmentCheckResult);
}
