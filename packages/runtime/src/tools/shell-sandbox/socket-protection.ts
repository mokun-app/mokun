/**
 * Keeps other programs' Unix sockets where they are under Seatbelt. A connect
 * is judged by the path the socket has at that moment (`buildUnixSocketRules`),
 * and the temp dirs and caches are writable, so a command could move a socket,
 * or a folder holding one, into the workspace and connect to it there.
 *
 * Each socket a process holds when a command starts is pinned by path, with
 * every folder above it. A socket file no process holds refuses a connect, so
 * it stays free to remove. A socket bound later, or by a relative path, or
 * beyond the caps can still be moved.
 *
 * Under bubblewrap the host is bound read-only, which does not stop a connect,
 * so there each held socket the shell would see is covered with `/dev/null`.
 * A socket bound after the command starts, or bound again by its owner, is not.
 */

import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  canonicalizeSandboxPath,
  resolveSandboxTempPaths,
  resolveToolchainCachePaths
} from "./cache-paths.js";
import { escapeSeatbeltPath } from "./network-policy.js";
import type { ShellSandboxProfileInput } from "./types.js";

export interface SocketPinLimits {
  sockets: number;
  /** Summed length of the pinned paths. */
  pathBytes: number;
}

// @provenance cap
const PINNED_SOCKETS = 256;
// Seatbelt refuses a profile whose compiled path set grows too large, and the
// profile travels in the argument list.
// @provenance cap
const PINNED_PATH_BYTES = 32 * 1024;
// @provenance cap
const LIST_TIMEOUT_MS = 2_000;
// @provenance cap
const LIST_MAX_BYTES = 8 * 1024 * 1024;

const LIMITS: SocketPinLimits = { sockets: PINNED_SOCKETS, pathBytes: PINNED_PATH_BYTES };

/**
 * The paths in `netstat -anf unix` output: eight columns, then the address a
 * socket is bound to, which may hold spaces. Connected ends have none.
 */
export function parseBoundSocketPaths(listing: string): string[] {
  const row = /^[0-9a-f]+ +[a-z]+(?: +[0-9a-f]+){6} (\/.+)$/;
  return listing.split("\n").flatMap((line) => row.exec(line)?.[1] ?? []);
}

/** Ask the kernel which socket paths are bound now; a few milliseconds, no file walk. */
function listBoundSocketPaths(): string[] {
  const result = spawnSync("/usr/sbin/netstat", ["-anf", "unix"], {
    encoding: "utf8",
    env: {},
    timeout: LIST_TIMEOUT_MS,
    maxBuffer: LIST_MAX_BYTES
  });
  if (result.status !== 0) {
    noteSuppressedError(
      "socket-protection.listBoundSocketPaths",
      result.error ?? new Error(`netstat exited with ${result.status}`),
      "best-effort"
    );
    return [];
  }
  return parseBoundSocketPaths(result.stdout);
}

function within(inner: string, outer: string): boolean {
  return inner === outer || inner.startsWith(outer.endsWith(path.sep) ? outer : outer + path.sep);
}

function isSocketFile(file: string): boolean {
  try {
    return lstatSync(file).isSocket();
  } catch (error) {
    noteSuppressedError("socket-protection.isSocketFile", error, "probe");
    return false;
  }
}

/**
 * The paths to pin for the `bound` sockets that lie under `writable` and not
 * under `exempt`: each socket and every folder above it, since a rename of any
 * of them carries the socket along. The caps count only those, taken in path
 * order: a socket elsewhere cannot be moved and must not use one up.
 */
export function socketPinPaths(
  bound: readonly string[],
  writable: readonly string[],
  exempt: readonly string[],
  limits: SocketPinLimits = LIMITS,
  isSocket: (file: string) => boolean = isSocketFile
): string[] {
  const sockets = [...new Set(bound.map(canonicalizeSandboxPath))]
    .filter(
      (file) =>
        writable.some((root) => within(file, root)) &&
        !exempt.some((root) => within(file, root)) &&
        isSocket(file)
    )
    .sort();
  const pinned = new Set<string>();
  let bytes = 0;
  for (const socket of sockets.slice(0, limits.sockets)) {
    const chain: string[] = [];
    for (let at = socket; at !== path.dirname(at); at = path.dirname(at)) {
      if (!pinned.has(at)) chain.push(at);
    }
    bytes += chain.reduce((sum, at) => sum + Buffer.byteLength(at), 0);
    if (bytes > limits.pathBytes) break;
    for (const at of chain) pinned.add(at);
  }
  return [...pinned];
}

/**
 * The paths a command may not move. The shell's socket dir and a writable
 * workspace are left out: connecting there is allowed as it is.
 */
export function socketPathsToPin(input: ShellSandboxProfileInput): string[] {
  const writable = [
    ...resolveSandboxTempPaths(),
    ...(input.extraWritablePaths ?? []).map(canonicalizeSandboxPath),
    ...resolveToolchainCachePaths()
  ];
  const exempt = [
    ...(input.unixSocketDir ? [input.unixSocketDir] : []),
    ...(input.workspaceWritable === false ? [] : [canonicalizeSandboxPath(input.workspaceRoot)])
  ];
  return socketPinPaths(listBoundSocketPaths(), writable, exempt);
}

/**
 * `file-write-unlink` is what a rename or a swap asks of its source and of an
 * existing target, so denying it holds a socket and its folders in place.
 */
export function buildSocketPinRules(paths: readonly string[] = []): string[] {
  return paths.map((at) => `(deny file-write-unlink (literal ${escapeSeatbeltPath(at)}))`);
}

// @provenance cap
const MASKED_SOCKETS = 256;
// @provenance cap
const MASK_PROBE_TIMEOUT_MS = 5_000;
/** The daemon a multi-user Nix install builds through; a build in the shell needs it. */
const NIX_DAEMON_SOCKETS = "/nix/var/nix/daemon-socket";

/**
 * The paths in `/proc/net/unix`: seven columns, then the path a socket is bound
 * to, if any. Abstract names (`@…`) belong to the network namespace.
 */
export function parseProcNetUnix(content: string): string[] {
  const row = /^[0-9a-f]+:(?: +[0-9a-f]+){5} +\d+ (\/.*)$/i;
  return content.split("\n").flatMap((line) => row.exec(line)?.[1] ?? []);
}

/**
 * The host sockets to cover: held by a process, and not one the shell is meant
 * to use (the workspace's, its own socket dir, the registry proxy, the Docker
 * opt-in, the Nix daemon).
 */
export function linuxHeldSocketPaths(
  input: ShellSandboxProfileInput,
  readListing: () => string = () => readFileSync("/proc/net/unix", "utf8")
): string[] {
  let listing: string;
  try {
    listing = readListing();
  } catch (error) {
    noteSuppressedError("socket-protection.linuxHeldSocketPaths", error, "best-effort");
    return [];
  }
  const exempt = [
    input.workspaceRoot,
    NIX_DAEMON_SOCKETS,
    ...(input.unixSocketDir ? [input.unixSocketDir] : []),
    ...(input.registryProxySocketPath ? [input.registryProxySocketPath] : []),
    ...(input.dockerAccess ? (input.dockerSocketPaths ?? []) : [])
  ].map(canonicalizeSandboxPath);
  return [...new Set(parseProcNetUnix(listing).map(canonicalizeSandboxPath))]
    .filter((file) => !exempt.some((root) => within(file, root)) && isSocketFile(file))
    .sort();
}

/** Whether the host path `target` shows through the mounts in `argv`: the last one covering it decides. */
function shownByMounts(argv: readonly string[], target: string): boolean {
  let shown = false;
  for (let i = 0; i < argv.length && argv[i] !== "--"; i++) {
    const flag = argv[i];
    if (flag === "--bind" || flag === "--ro-bind") {
      const [from, to] = [argv[i + 1]!, argv[i + 2]!];
      if (within(target, to)) shown = from === to;
      i += 2;
    } else if (flag === "--tmpfs" || flag === "--dev" || flag === "--proc") {
      if (within(target, argv[i + 1]!)) shown = false;
      i += 1;
    }
  }
  return shown;
}

/**
 * `/dev/null` over every held socket the mounts so far would show. A hidden one
 * gets no mount: there is nothing to cover, and bubblewrap cannot make a mount
 * point in a folder it has sealed.
 */
export function buildSocketMaskArgs(
  held: readonly string[],
  mounts: readonly string[],
  cap: number = MASKED_SOCKETS
): string[] {
  return held
    .filter((socket) => shownByMounts(mounts, socket))
    .slice(0, cap)
    .flatMap((socket) => ["--ro-bind", "/dev/null", socket]);
}

function runsUnderBwrap(argv: readonly string[]): boolean {
  const result = spawnSync(argv[0]!, argv.slice(1), {
    encoding: "utf8",
    env: {},
    timeout: MASK_PROBE_TIMEOUT_MS
  });
  if (result.status === 0) return true;
  noteSuppressedError(
    "socket-protection.socketMasksAccepted",
    result.error ?? new Error(result.stderr.trim() || `bwrap exited with ${result.status}`),
    "best-effort"
  );
  return false;
}

const probedMasks = new Map<string, boolean>();

/**
 * Whether bubblewrap can set up the mounts of `argv`: one mount it refuses
 * fails every command, so a set of masks is tried once before it is used.
 */
export function socketMasksAccepted(
  argv: readonly string[],
  run: (probe: readonly string[]) => boolean = runsUnderBwrap
): boolean {
  const masks = argv.filter((_, i) => argv[i - 1] === "/dev/null" && argv[i - 2] === "--ro-bind");
  const key = masks.join("\0");
  const known = probedMasks.get(key);
  if (known !== undefined) return known;
  const accepted = run([...argv.slice(0, argv.indexOf("--")), "--", "/bin/sh", "-c", ":"]);
  probedMasks.set(key, accepted);
  return accepted;
}
