/**
 * Linux OS shell containment via bubblewrap (`bwrap`).
 *
 * Maps the same policy shape as Seatbelt (`ShellSandboxProfileInput`):
 * workspace + a private /tmp + toolchain caches + Mokun skill-state are writable;
 * everything else is
 * read-only bind of `/`. IPC secret files (`resolveSandboxSecretDenyPaths`)
 * are masked after every bind: an empty tmpfs over directories, `/dev/null`
 * over files. Network: fullNetwork keeps host net; otherwise
 * `--unshare-net`, plus — when the registry proxy listens on its Unix socket —
 * that socket bound in so the in-sandbox bridge (`linux-registry-bridge.ts`)
 * gives the shell the same package-registry allowlist macOS has.
 */

import { existsSync, lstatSync, readdirSync } from "node:fs";
import os from "node:os";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { closedReadRules } from "./closed-reads.js";
import { homeContainmentTargets } from "./home-containment.js";
import { isDirectory } from "./home-read-confinement.js";
import {
  canonicalizeSandboxPath,
  resolveMokunStateProtection,
  rootsInsideMokunState,
  type MokunStateProtection,
  resolveToolchainCachePaths
} from "./cache-paths.js";
import { buildSocketMaskArgs } from "./socket-protection.js";
import type { ReadClosure, ShellSandboxProfileInput } from "./types.js";
import { userFolderReadRules } from "./user-folder-reads.js";
import { buildProtectionMasks } from "./linux-bwrap-masks.js";

const BWRAP_CANDIDATES = ["/usr/bin/bwrap", "/bin/bwrap"];

/** Where user data lives on Linux — masked when a profile declares read roots. */
export const LINUX_USER_DATA_ROOTS = ["/home", "/root", "/media", "/mnt", "/run/media"] as const;

export function resolveBwrapExecutable(): string | null {
  const fromEnv = (process.env.MOKUN_BWRAP_PATH ?? "").trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  for (const candidate of BWRAP_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  // PATH fallback without shelling out — common user installs.
  const pathEnv = process.env.PATH ?? "";
  for (const dir of pathEnv.split(":")) {
    if (!dir) continue;
    const candidate = `${dir.replace(/\/$/, "")}/bwrap`;
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function isBwrapAvailable(): boolean {
  return resolveBwrapExecutable() !== null;
}

/**
 * Unix sockets reach across `--unshare-net`: `connect` on a filesystem path
 * needs only the file, and a read-only bind does not stop it. So the shell
 * never sees the host's /tmp (X11, tmux, an editor's or database's socket) —
 * it gets its workspace's private socket dir there, as macOS does through
 * `TMPDIR` — nor the host's `/run` (see {@link buildDaemonSocketMaskArgs}).
 * Sockets held elsewhere are covered one by one (`buildSocketMaskArgs`).
 */
export function buildPrivateSocketScopeArgs(input: ShellSandboxProfileInput): string[] {
  const tmp = input.unixSocketDir ? ["--bind", input.unixSocketDir, "/tmp"] : ["--tmpfs", "/tmp"];
  return [...tmp, ...buildDaemonSocketMaskArgs(input)];
}

/** NixOS keeps its whole PATH under /run; these are system state, not daemon endpoints. */
const RUN_SYSTEM_TREES = ["/run/current-system", "/run/booted-system", "/run/wrappers"] as const;
/** Where `/etc/resolv.conf` points on resolved / NetworkManager / resolvconf hosts. */
const RUN_RESOLVER_FILES = [
  "/run/systemd/resolve/stub-resolv.conf",
  "/run/systemd/resolve/resolv.conf",
  "/run/NetworkManager/resolv.conf",
  "/run/resolvconf/resolv.conf"
] as const;

/** What the mask builder asks of the host; a seam so the arguments are testable anywhere. */
export interface HostRunProbe {
  exists(target: string): boolean;
  /** A directory that is not a symlink (`/var/run` usually aliases `/run`). */
  isRealDirectory(target: string): boolean;
}

const HOST_RUN_PROBE: HostRunProbe = {
  exists: existsSync,
  isRealDirectory(target) {
    try {
      return lstatSync(target).isDirectory();
    } catch (error) {
      noteSuppressedError("linux-bwrap.isRealDirectory", error, "probe");
      return false;
    }
  }
};

/**
 * `--ro-bind / /` keeps every host daemon socket connectable (a filesystem
 * `connect` needs only the file): the Docker and containerd daemons, podman,
 * the system D-Bus, systemd's private sockets, WSL interop, and in the user's
 * runtime dir `/run/user/<uid>` the session bus (`systemd-run --user` turns it
 * into host execution), the agent and keyring sockets. They all live under
 * `/run` (`/var/run` is its alias), so the shell gets an empty `/run` and only
 * what a command legitimately reads comes back, read-only: the resolver files
 * and a NixOS system tree. The Docker opt-in binds back exactly the daemon
 * sockets it resolved.
 */
export function buildDaemonSocketMaskArgs(
  input: ShellSandboxProfileInput,
  host: HostRunProbe = HOST_RUN_PROBE
): string[] {
  const args: string[] = [];
  const masked = ["/run", ...(host.isRealDirectory("/var/run") ? ["/var/run"] : [])];
  for (const dir of masked) {
    if (host.exists(dir)) args.push("--tmpfs", dir);
  }
  for (const tree of RUN_SYSTEM_TREES) {
    if (host.exists(tree)) args.push("--ro-bind", tree, tree);
  }
  for (const file of RUN_RESOLVER_FILES) {
    if (host.exists(file)) args.push("--ro-bind", file, file);
  }
  if (input.dockerAccess) {
    for (const socket of input.dockerSocketPaths ?? []) {
      const underMask = masked.some((dir) => socket.startsWith(`${dir}/`));
      if (underMask && host.exists(socket)) args.push("--bind", socket, socket);
    }
  }
  return args;
}

/**
 * Read binds after the private /tmp: with `readRoots`, an empty tmpfs over the
 * user-data areas and the read roots bound back; `extraReadOnlyPaths` are bound
 * back either way, so a host path under the private /tmp stays readable. Paths
 * the user refused to open are covered here, ahead of every bind that opens a root in them.
 */
function buildReadBindArgs(input: ShellSandboxProfileInput): string[] {
  const args: string[] = [];
  if (input.readRoots) {
    for (const area of LINUX_USER_DATA_ROOTS) {
      if (existsSync(area)) args.push("--tmpfs", area);
    }
  }
  if (!input.readRoots) args.push(...readClosureArgs(userFolderReadRules(input), []));
  args.push(
    ...readClosureArgs(closedReadRules(input), [
      ...(input.readRoots ?? []),
      ...(input.extraReadOnlyPaths ?? [])
    ])
  );
  return args;
}

/**
 * An empty mount over each closed path, the opened roots bound back into it. The
 * empty folders end read-only: a file written there would vanish with the run.
 */
function readClosureArgs({ closed, open }: ReadClosure, named: readonly string[]): string[] {
  const masked = closed.filter((target) => existsSync(target));
  const folders = masked.filter(isDirectory);
  // The registry bridge runs this program inside the sandbox.
  const program = masked.some((dir) => process.execPath.startsWith(`${dir}/`))
    ? [process.execPath]
    : [];
  const bound = new Set(
    [...open, ...program, ...named].map(canonicalizeSandboxPath).filter((root) => existsSync(root))
  );
  return [
    ...masked.flatMap((target) =>
      folders.includes(target) ? ["--tmpfs", target] : ["--ro-bind", "/dev/null", target]
    ),
    ...[...bound].flatMap((root) => ["--ro-bind", root, root]),
    ...folders.flatMap((target) => ["--remount-ro", target])
  ];
}

/** Home containment as bind arguments: existing top-level dot-entries and `~/Library` read-only. */
export function buildHomeContainmentBindArgs(
  writable: readonly string[],
  homeDir?: string,
  listHome: (home: string) => string[] = (home) => {
    try {
      return readdirSync(home);
    } catch (error) {
      noteSuppressedError("linux-bwrap.listHome", error, "probe");
      return [];
    }
  }
): string[] {
  const home = canonicalizeSandboxPath(homeDir ?? os.homedir());
  return homeContainmentTargets(writable, listHome(home), home).flatMap((target) => [
    "--ro-bind",
    target,
    target
  ]);
}

/** The roots bound back into the state tmpfs: its readable entries, read roots named inside it, and its write roots. */
function mokunStateBoundBack(state: MokunStateProtection, readable: readonly string[]): string[] {
  return [
    ...new Set([...state.readableInside, ...rootsInsideMokunState(state.directories, readable)])
  ];
}

/**
 * Mounts for {@link resolveMokunStateProtection}: an empty tmpfs over each
 * existing state directory, the readable and writable roots bound back (the
 * writable ones with `--bind`), then the tmpfs remounted read-only so nothing
 * can be created beside them.
 */
export function buildMokunStateMountArgs(
  state: MokunStateProtection,
  readable: readonly string[],
  exists: (target: string) => boolean
): string[] {
  const args: string[] = [];
  const writableInside = new Set(state.writableInside);
  const back = mokunStateBoundBack(state, readable);
  for (const dir of state.directories) {
    if (!exists(dir)) continue;
    args.push("--tmpfs", dir);
    for (const root of back) {
      if (!root.startsWith(`${dir}/`) || !exists(root)) continue;
      args.push(writableInside.has(root) ? "--bind" : "--ro-bind", root, root);
    }
    args.push("--remount-ro", dir);
  }
  return args;
}

/** POSIX single-quote for embedding into an inner shell -c string. */
export function quotePosixShellArg(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/** The namespaces and base mounts every sandboxed command gets, the private /tmp included. */
function baseIsolationArgs(input: ShellSandboxProfileInput): string[] {
  return [
    "--die-with-parent",
    "--new-session",
    "--unshare-pid",
    // SysV shared memory, message queues and semaphores of the host stay out
    // of reach. Abstract unix sockets belong to the network namespace instead:
    // with `fullNetwork` (host net) the host's abstract sockets (a session
    // bus or X server listening on `@…`) stay connectable, which only
    // `--unshare-net` in the offline profile closes.
    "--unshare-ipc",
    // Read-only view of the host; writable binds override below.
    "--ro-bind",
    "/",
    "/",
    // After the root bind: the recursive host bind would otherwise cover
    // these mounts, and its nodev flag makes /dev/null unopenable for an
    // unprivileged user.
    "--proc",
    "/proc",
    "--dev",
    "/dev",
    ...buildPrivateSocketScopeArgs(input)
  ];
}

/** Toolchain caches and extra write roots; each one bound is added to `writable`. */
function buildWritableBindArgs(input: ShellSandboxProfileInput, writable: Set<string>): string[] {
  // Under a home-folder workspace the home's dot-entries and `~/Library` go
  // read-only before the cache and extra binds below put their roots back.
  const args = buildHomeContainmentBindArgs([...writable]);
  for (const cachePath of resolveToolchainCachePaths()) {
    if (!existsSync(cachePath)) continue;
    if (writable.has(cachePath)) continue;
    writable.add(cachePath);
    args.push("--bind", cachePath, cachePath);
  }

  for (const extra of input.extraWritablePaths ?? []) {
    const canonical = canonicalizeSandboxPath(extra);
    if (!canonical || !existsSync(canonical)) continue;
    if (writable.has(canonical)) continue;
    writable.add(canonical);
    args.push("--bind", canonical, canonical);
  }
  return args;
}

/**
 * Build `bwrap … -- <inner argv>` for child_process.spawn.
 * `innerArgv` is typically `[shell, "-c", command]`.
 */
export function buildBwrapArgv(
  input: ShellSandboxProfileInput,
  innerArgv: string[]
): { bwrap: string; argv: string[] } {
  const bwrap = resolveBwrapExecutable();
  if (!bwrap) {
    throw new Error("bubblewrap (bwrap) is not available");
  }
  if (innerArgv.length === 0) {
    throw new Error("bwrap inner argv is empty");
  }

  const workspace = canonicalizeSandboxPath(input.workspaceRoot);
  const argv: string[] = [bwrap, ...baseIsolationArgs(input)];
  // The writable binds below come after the read binds, so a writable path
  // inside a masked area is visible again too.
  argv.push(...buildReadBindArgs(input));
  if (input.workspaceWritable !== false) {
    argv.push("--bind", workspace, workspace);
  }

  const writable = new Set<string>(input.workspaceWritable === false ? [] : [workspace]);
  argv.push(...buildWritableBindArgs(input, writable));

  // Mokun's own state is replaced by an empty read-only tmpfs; only the
  // readable entries (skill packages, a language server's files) and the write
  // roots inside it (skill state, a chat workspace) are bound back, so MCP
  // credentials, databases and trust stores are neither readable nor writable.
  const state = resolveMokunStateProtection([...writable]);
  const readable = [workspace, ...(input.readRoots ?? []), ...(input.extraReadOnlyPaths ?? [])];
  argv.push(...buildMokunStateMountArgs(state, readable, existsSync));

  // Offline + registry allowlist: the proxy's socket at the same path, for
  // the in-sandbox bridge (`linux-registry-bridge.ts`).
  if (
    !input.fullNetwork &&
    input.registryProxySocketPath &&
    existsSync(input.registryProxySocketPath)
  ) {
    argv.push("--bind", input.registryProxySocketPath, input.registryProxySocketPath);
  }

  argv.push(
    ...buildProtectionMasks(input, workspace, writable, {
      directories: state.directories,
      boundBack: mokunStateBoundBack(state, readable)
    })
  );

  // Last, so no folder bind comes to lie over a mask.
  argv.push(...buildSocketMaskArgs(input.pinnedSocketPaths ?? [], argv));

  if (!input.fullNetwork) {
    // Own namespace: only the bound proxy socket leads out.
    argv.push("--unshare-net");
  }

  argv.push("--", ...innerArgv);
  return { bwrap, argv };
}
