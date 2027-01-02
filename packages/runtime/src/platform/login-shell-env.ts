/**
 * User-tool environment plane.
 *
 * A macOS app launched from the Dock inherits launchd's environment, not the
 * login shell's — so `process.env.PATH` is roughly `/usr/bin:/bin:/usr/sbin:/sbin`.
 * Homebrew, nvm, fnm, cargo, etc. are missing. Every spawn that needs user CLIs
 * (`shell_exec`, LSP install, codegraph) must go through this plane.
 *
 * Failure class this prevents: treating a "successful" `zsh -lc env` that only
 * reproduced the launchd baseline as good enough, then caching it forever so
 * pinned `npm install` dies with `command not found: npm`.
 */

import { execFileSync, type StdioOptions } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * A login shell that produces fewer than this many vars did not really run.
 * @provenance design
 */
const MIN_PLAUSIBLE_VAR_COUNT = 5;

const LOGIN_SHELL_TIMEOUT_MS = 8_000;

/** Dock/launchd PATH entries — enrichment must introduce something else. */
const LAUNCHD_BASELINE_DIRS = new Set(["/usr/bin", "/bin", "/usr/sbin", "/sbin"]);

let cached: NodeJS.ProcessEnv | undefined;

export interface LoginShellEnvDeps {
  /** Test seam — production runs the user's login shell. */
  execLoginEnv?: (zshArgs: string[]) => string;
  homedir?: () => string;
  pathExists?: (p: string) => boolean;
  /** Test seam — production reads `process.env`. */
  processEnv?: NodeJS.ProcessEnv;
  execPath?: string;
}

/**
 * In a session of its own: an interactive shell makes itself the foreground group of the terminal it
 * was started from, and after it ends no Ctrl+C reaches Mokun there. Node hands `detached` through to
 * a synchronous start as well; its types do not list it. What a profile prints is not ours to show.
 */
export function runLoginShell(zshArgs: string[]): string {
  const options = {
    timeout: LOGIN_SHELL_TIMEOUT_MS,
    encoding: "utf8" as const,
    stdio: ["ignore", "pipe", "ignore"] satisfies StdioOptions,
    detached: true
  };
  return execFileSync("/bin/zsh", zshArgs, options);
}

/** Parse `env` stdout into a ProcessEnv map. */
export function parseEnvOutput(raw: string): NodeJS.ProcessEnv {
  const parsed: NodeJS.ProcessEnv = {};
  for (const line of raw.split("\n")) {
    const eq = line.indexOf("=");
    if (eq > 0) parsed[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return parsed;
}

function splitPath(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(path.delimiter).filter((entry) => entry.length > 0);
}

/** True when PATH is empty or only Dock/launchd system dirs. */
export function isLaunchdBaselinePath(pathValue: string | undefined): boolean {
  const parts = splitPath(pathValue);
  if (parts.length === 0) return true;
  return parts.every((entry) => LAUNCHD_BASELINE_DIRS.has(entry));
}

/**
 * Merge PATH values: preserve login order first, then append any dirs from
 * `extra` that are not already present. Never drops a real existing bin dir.
 */
export function mergePathValues(...values: Array<string | undefined>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    for (const entry of splitPath(value)) {
      if (seen.has(entry)) continue;
      seen.add(entry);
      out.push(entry);
    }
  }
  return out.join(path.delimiter);
}

/**
 * Discover bin directories for common user toolchains. Generic roots only —
 * not a single-package or single-project hardcoded PATH.
 */
export function discoverUserToolPathPrefixes(
  deps: Pick<LoginShellEnvDeps, "homedir" | "pathExists"> = {}
): string[] {
  const home = (deps.homedir ?? os.homedir)();
  const exists = deps.pathExists ?? existsSync;
  const candidates: string[] = [
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    path.join(home, ".local", "bin"),
    path.join(home, ".cargo", "bin"),
    path.join(home, ".bun", "bin"),
    path.join(home, ".yarn", "bin"),
    path.join(home, "Library", "pnpm"),
    path.join(home, ".fnm", "current", "bin"),
    path.join(home, ".local", "share", "fnm", "aliases", "default", "bin"),
    path.join(home, ".volta", "bin"),
    path.join(home, ".asdf", "shims")
  ];

  // nvm: prefer the default alias when present, else the newest installed version.
  const nvmVersions = path.join(home, ".nvm", "versions", "node");
  const nvmDefault = path.join(home, ".nvm", "alias", "default");
  if (exists(nvmDefault)) {
    try {
      const alias = readFileSync(nvmDefault, "utf8").trim();
      if (alias) {
        candidates.push(path.join(nvmVersions, alias.startsWith("v") ? alias : `v${alias}`, "bin"));
      }
    } catch (error) {
      noteSuppressedError("login-shell-env.discoverUserToolPathPrefixes#1", error, "probe");
    }
  }
  if (exists(nvmVersions)) {
    try {
      const versions = readdirSync(nvmVersions)
        .filter((name) => name.startsWith("v"))
        .sort()
        .reverse();
      if (versions[0]) candidates.push(path.join(nvmVersions, versions[0], "bin"));
    } catch (error) {
      noteSuppressedError("login-shell-env.discoverUserToolPathPrefixes#2", error, "probe");
    }
  }

  return candidates.filter((dir) => exists(dir));
}

function scorePathEnrichment(
  pathValue: string | undefined,
  pathExists: (p: string) => boolean
): number {
  let score = 0;
  for (const entry of splitPath(pathValue)) {
    if (LAUNCHD_BASELINE_DIRS.has(entry)) continue;
    if (!pathExists(entry)) continue;
    score += 1;
    // Prefer dirs that actually host common CLIs.
    if (pathExists(path.join(entry, "npm")) || pathExists(path.join(entry, "node"))) {
      score += 5;
    }
  }
  return score;
}

function probeLoginShell(zshArgs: string[], deps: LoginShellEnvDeps): NodeJS.ProcessEnv | null {
  const execLogin = deps.execLoginEnv ?? runLoginShell;
  try {
    const parsed = parseEnvOutput(execLogin(zshArgs));
    if (Object.keys(parsed).length < MIN_PLAUSIBLE_VAR_COUNT) return null;
    return parsed;
  } catch (error) {
    noteSuppressedError("login-shell-env.probeLoginShell", error, "probe");
    return null;
  }
}

/**
 * Resolve the best user-tool environment.
 *
 * Prefers interactive-login semantics (`zsh -ilc`) so `.zshrc`-only setups
 * match Terminal, falls back to `-lc`, then process.env. Always unions
 * discovered toolchain prefixes and the running Node's bin dir. Never treats
 * a launchd-baseline PATH as a successful final answer without enrichment.
 */
export function resolveLoginShellEnv(deps: LoginShellEnvDeps = {}): NodeJS.ProcessEnv {
  const processEnv = deps.processEnv ?? process.env;
  const pathExists = deps.pathExists ?? existsSync;
  const execPath = deps.execPath ?? process.execPath;

  // Interactive login first: Terminal-equivalent (loads .zshrc). Plain login
  // next: .zprofile-only setups. Both may still return path_helper baseline.
  const probes = [
    probeLoginShell(["-ilc", "env"], deps),
    probeLoginShell(["-lc", "env"], deps)
  ].filter((env): env is NodeJS.ProcessEnv => env !== null);

  let best: NodeJS.ProcessEnv = { ...processEnv };
  let bestScore = scorePathEnrichment(best.PATH, pathExists);

  for (const probed of probes) {
    const merged: NodeJS.ProcessEnv = {
      ...processEnv,
      ...probed,
      PATH: mergePathValues(probed.PATH, processEnv.PATH)
    };
    const score = scorePathEnrichment(merged.PATH, pathExists);
    if (score > bestScore) {
      best = merged;
      bestScore = score;
    }
  }

  const discovered = discoverUserToolPathPrefixes({
    pathExists,
    ...(deps.homedir ? { homedir: deps.homedir } : {})
  });
  const nodeDir = path.dirname(execPath);
  const prefixes = [...(pathExists(nodeDir) ? [nodeDir] : []), ...discovered];

  best = {
    ...best,
    PATH: mergePathValues(...prefixes, best.PATH, processEnv.PATH)
  };

  return best;
}

/**
 * The merged environment for spawning user-facing tools. Callers that spawn
 * child processes should strip IPC-oriented descriptors themselves (see
 * `buildShellEnv` in the shell task manager).
 */
export function getLoginShellEnv(deps?: LoginShellEnvDeps): NodeJS.ProcessEnv {
  // Tests pass deps → resolve without touching the process cache.
  if (deps) return resolveLoginShellEnv(deps);
  cached ??= resolveLoginShellEnv();
  return cached;
}

/** Test hook — forces the next call to re-resolve. */
export function resetLoginShellEnvCache(): void {
  cached = undefined;
}
