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
import { readableCredentialFiles } from "./committed-credentials.js";
import {
  credentialRoots,
  findCredentialFiles,
  findUnscannedCredentialDirectories
} from "./credential-deny.js";
import { isDockerAuthConfigPath } from "./docker-socket.js";
import {
  projectConsentPaths,
  checkpointStorePath,
  readOnlyFilePaths
} from "./project-protected-paths.js";
import { gitProtectedPaths } from "./git-protected-paths.js";
import { homeContainmentTargets } from "./home-containment.js";
import { homeReadMaskTargets, isDirectory } from "./home-read-confinement.js";
import {
  canonicalizeSandboxPath,
  resolveMokunStateProtection,
  rootsInsideMokunState,
  type MokunStateProtection,
  resolveDeferredWriteDenials,
  resolveSandboxSecretDenyPaths,
  resolveToolchainCachePaths
} from "./cache-paths.js";
import { buildSocketMaskArgs } from "./socket-protection.js";
import type { ShellSandboxProfileInput } from "./types.js";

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
 * back either way, so a host path under the private /tmp stays readable.
 */
function buildReadBindArgs(input: ShellSandboxProfileInput): string[] {
  const args: string[] = [];
  if (input.readRoots) {
    for (const area of LINUX_USER_DATA_ROOTS) {
      if (existsSync(area)) args.push("--tmpfs", area);
    }
  }
  const bound = new Set<string>();
  for (const root of [...(input.readRoots ?? []), ...(input.extraReadOnlyPaths ?? [])]) {
    const canonical = canonicalizeSandboxPath(root);
    if (!canonical || bound.has(canonical) || !existsSync(canonical)) continue;
    bound.add(canonical);
    args.push("--ro-bind", canonical, canonical);
  }
  return args;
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

/**
 * Home entries masked by default: every top-level dot-entry nothing opened
 * (`home-read-confinement.ts`), so an unknown secret store is hidden. The Docker
 * opt-in opens the registry auth file it asks for.
 */
function buildHomeReadMasks(input: ShellSandboxProfileInput, roots: readonly string[]): string[] {
  const dockerAuth = input.dockerAccess
    ? resolveSandboxSecretDenyPaths().files.filter(isDockerAuthConfigPath)
    : [];
  return homeReadMaskTargets({
    ...(input.pathEnv ? { pathEnv: input.pathEnv } : {}),
    toolchains: !input.readRoots,
    ...(input.dockerAccess ? { dockerAccess: true } : {}),
    grantedRoots: [
      ...roots,
      ...dockerAuth,
      ...(input.readRoots ?? []),
      ...(input.extraReadOnlyPaths ?? [])
    ]
  });
}

/** POSIX single-quote for embedding into an inner shell -c string. */
export function quotePosixShellArg(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/**
 * Masks and read-only rebinds placed after every writable bind, so they also
 * cover a protected path inside a writable root (workspace = home). A missing
 * path has nothing to leak, and bwrap cannot create a mount point on the
 * read-only `/` view.
 */
function buildProtectionMasks(
  input: ShellSandboxProfileInput,
  workspace: string,
  writable: ReadonlySet<string>,
  state: { directories: readonly string[]; boundBack: readonly string[] }
): string[] {
  const argv: string[] = [];
  const secrets = resolveSandboxSecretDenyPaths();
  const masked = new Set<string>();
  const within = (target: string, root: string) => target === root || target.startsWith(`${root}/`);
  // Mokun's state is an empty read-only tmpfs (buildMokunStateMountArgs): a mask
  // or rebind laid on a host path inside it cannot create its mount point, and
  // one on the directory itself would wipe what was bound back. A root bound
  // back into it (readable or writable) is a mount of its own and keeps every
  // protection mount inside it.
  const hiddenByState = (target: string) =>
    state.directories.some((dir) => within(target, dir)) &&
    !state.boundBack.some((root) => within(target, root));
  for (const target of buildHomeReadMasks(input, [...writable, workspace])) {
    if (hiddenByState(target)) continue;
    masked.add(target);
    argv.push(...(isDirectory(target) ? ["--tmpfs", target] : ["--ro-bind", "/dev/null", target]));
  }
  // The walk into a closed folder stops at a depth: a root named below a mask
  // comes back over it, ahead of the secret and credential masks.
  for (const root of input.extraReadOnlyPaths ?? []) {
    const canonical = canonicalizeSandboxPath(root);
    if ([...masked].some((dir) => canonical.startsWith(`${dir}/`)) && existsSync(canonical)) {
      argv.push("--ro-bind", canonical, canonical);
    }
  }
  for (const dir of secrets.directories) {
    const canonical = canonicalizeSandboxPath(dir);
    if (masked.has(canonical) || hiddenByState(canonical) || !existsSync(canonical)) continue;
    masked.add(canonical);
    argv.push("--tmpfs", canonical);
  }
  for (const file of secrets.files) {
    if (input.dockerAccess && isDockerAuthConfigPath(file)) {
      // Lifted from the masks; under read confinement /home is empty again.
      if (input.readRoots && existsSync(file)) argv.push("--ro-bind", file, file);
      continue;
    }
    const canonical = canonicalizeSandboxPath(file);
    if (masked.has(canonical) || hiddenByState(canonical) || !existsSync(canonical)) continue;
    masked.add(canonical);
    argv.push("--ro-bind", "/dev/null", canonical);
  }

  // bwrap has no path patterns: a credential file that exists now is masked
  // with /dev/null. One created during the run is not (the mask is a mount,
  // set up before the command starts).
  const widened = readableCredentialFiles(input);
  for (const root of credentialRoots(input)) {
    const canonicalRoot = canonicalizeSandboxPath(root);
    if (!canonicalRoot || !existsSync(canonicalRoot)) continue;
    for (const file of findCredentialFiles(canonicalRoot)) {
      if (masked.has(file) || widened.has(file) || hiddenByState(file)) continue;
      masked.add(file);
      argv.push("--ro-bind", "/dev/null", file);
    }
    // A walk cut short cannot list the credential files below it: close those directories whole.
    for (const dir of findUnscannedCredentialDirectories(canonicalRoot)) {
      if (masked.has(dir) || hiddenByState(dir)) continue;
      masked.add(dir);
      argv.push("--tmpfs", dir, "--remount-ro", dir);
    }
  }

  // The git control entries run later outside the sandbox and the rewind
  // store is trusted by /rewind; a mounted path cannot be renamed or replaced
  // either (a store that does not exist yet cannot be bound).
  if (input.workspaceWritable !== false) {
    const { dirs, files } = gitProtectedPaths(workspace);
    const consent = projectConsentPaths(workspace);
    for (const target of [
      ...dirs,
      ...files,
      checkpointStorePath(workspace).store,
      ...consent.dirs,
      ...consent.files
    ]) {
      if (masked.has(target) || hiddenByState(target) || !existsSync(target)) continue;
      masked.add(target);
      argv.push("--ro-bind", target, target);
    }
  }

  // Project documents kept In context sit inside a writable folder; a
  // read-only bind of the file over itself also stops unlink and rename.
  for (const file of readOnlyFilePaths(input.readOnlyFiles)) {
    if (masked.has(file) || hiddenByState(file) || !existsSync(file)) continue;
    masked.add(file);
    argv.push("--ro-bind", file, file);
  }

  // A read-only rebind of a deferred-execution location inside a writable
  // root (workspace = home); a path that does not exist yet cannot be bound.
  for (const location of resolveDeferredWriteDenials([...writable])) {
    if (masked.has(location) || hiddenByState(location) || !existsSync(location)) continue;
    masked.add(location);
    argv.push("--ro-bind", location, location);
  }
  return argv;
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
  const argv: string[] = [
    bwrap,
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
  // The writable binds below come after the read binds, so a writable path
  // inside a masked area is visible again too.
  argv.push(...buildReadBindArgs(input));
  if (input.workspaceWritable !== false) {
    argv.push("--bind", workspace, workspace);
  }

  const writable = new Set<string>(input.workspaceWritable === false ? [] : [workspace]);
  // Under a home-folder workspace the home's dot-entries and `~/Library` go
  // read-only before the cache and extra binds below put their roots back.
  argv.push(...buildHomeContainmentBindArgs([...writable]));
  for (const cachePath of resolveToolchainCachePaths()) {
    if (!existsSync(cachePath)) continue;
    if (writable.has(cachePath)) continue;
    writable.add(cachePath);
    argv.push("--bind", cachePath, cachePath);
  }

  for (const extra of input.extraWritablePaths ?? []) {
    const canonical = canonicalizeSandboxPath(extra);
    if (!canonical || !existsSync(canonical)) continue;
    if (writable.has(canonical)) continue;
    writable.add(canonical);
    argv.push("--bind", canonical, canonical);
  }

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
