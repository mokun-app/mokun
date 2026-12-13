import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { isRecord } from "../../utils/unknown-record.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Where a plain Docker install links its daemon socket; the target is the real endpoint. */
const DEFAULT_SOCKET_LINKS = ["/var/run/docker.sock", "/run/docker.sock"] as const;

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    noteSuppressedError("docker-socket.readJson", error, "probe");
    return undefined;
  }
}

function unixSocketPathOf(host: unknown): string | null {
  if (typeof host !== "string" || !host.startsWith("unix://")) return null;
  const socketPath = host.slice("unix://".length);
  return path.isAbsolute(socketPath) ? socketPath : null;
}

/** The endpoint of the Docker context in force (`DOCKER_CONTEXT`, else `currentContext`). */
function contextSocketPath(env: NodeJS.ProcessEnv, configDir: string): string | null {
  const config = readJson(path.join(configDir, "config.json"));
  const fromConfig = isRecord(config) ? config.currentContext : undefined;
  const name = env.DOCKER_CONTEXT || (typeof fromConfig === "string" ? fromConfig : "");
  if (!name || name === "default") return null;
  const digest = createHash("sha256").update(name).digest("hex");
  const meta = readJson(path.join(configDir, "contexts", "meta", digest, "meta.json"));
  const endpoints = isRecord(meta) ? meta.Endpoints : undefined;
  const docker = isRecord(endpoints) ? endpoints.docker : undefined;
  return isRecord(docker) ? unixSocketPathOf(docker.Host) : null;
}

/**
 * Name of the Docker context in force (`DOCKER_CONTEXT`, else `currentContext`),
 * whatever endpoint it points at — an ssh or tcp context has no local socket
 * and would otherwise leave the daemon's identity unchanged.
 */
export function dockerContextName(
  env: NodeJS.ProcessEnv = process.env,
  homeDir = os.homedir()
): string {
  const configDir = env.DOCKER_CONFIG || path.join(homeDir, ".docker");
  const config = readJson(path.join(configDir, "config.json"));
  const fromConfig = isRecord(config) ? config.currentContext : undefined;
  return env.DOCKER_CONTEXT || (typeof fromConfig === "string" ? fromConfig : "");
}

/** The link target even while the daemon is down and the link dangles. */
function linkTarget(link: string): string | null {
  try {
    return realpathSync(link);
  } catch (error) {
    noteSuppressedError("docker-socket.realpath", error, "probe");
  }
  try {
    if (!lstatSync(link).isSymbolicLink()) return null;
    return path.resolve(path.dirname(link), readlinkSync(link));
  } catch (error) {
    noteSuppressedError("docker-socket.readlink", error, "probe");
    return null;
  }
}

function resolvedSocketPath(socketPath: string): string {
  try {
    return realpathSync(socketPath);
  } catch (error) {
    noteSuppressedError("docker-socket.resolve", error, "probe");
    return socketPath;
  }
}

/**
 * The Docker daemon sockets the opt-in admits, as the paths a connect resolves
 * to (Seatbelt matches the symlink target, never the link): `DOCKER_HOST`, the
 * active Docker context (OrbStack, Colima and Rancher Desktop register one),
 * and the target of `/var/run/docker.sock`. Exact paths only. A socket name must
 * end in `.sock`: the context file sits in the home folder, which a workspace
 * may cover, and an arbitrary path there would otherwise reach tmux or an agent
 * socket.
 */
export function resolveDockerSocketPaths(
  env: NodeJS.ProcessEnv = process.env,
  homeDir = os.homedir()
): string[] {
  const configDir = env.DOCKER_CONFIG || path.join(homeDir, ".docker");
  const declared = [unixSocketPathOf(env.DOCKER_HOST), contextSocketPath(env, configDir)];
  const found = new Set<string>();
  for (const socketPath of declared) {
    if (socketPath) found.add(resolvedSocketPath(socketPath));
  }
  for (const link of DEFAULT_SOCKET_LINKS) {
    const target = linkTarget(link);
    if (target) found.add(target);
  }
  return [...found].filter((socketPath) => socketPath.endsWith(".sock"));
}

/** The registry auth the docker CLI reads; hidden from the shell unless the opt-in is on. */
export function isDockerAuthConfigPath(file: string): boolean {
  return file.endsWith(path.join(".docker", "config.json"));
}
