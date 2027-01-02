import type { OsSandboxHelper } from "./os-sandbox-readiness.js";

/**
 * OS-level shell containment mode.
 * Adapters: macOS Seatbelt (`sandbox-exec`), Linux bubblewrap (`bwrap`),
 * Windows `srt-win` when present.
 */
export type OsShellSandboxMode = "off" | "prefer" | "require";

/** Filesystem grant inside the OS sandbox (Codex workspace-write vs read-only). */
export type ShellSandboxFilesystem = "workspace-write" | "read-only";

export interface ShellSandboxConfig {
  /** When off, spawn is identical to today's unsandboxed shell. */
  mode: OsShellSandboxMode;
  /**
   * Allow outbound network inside the sandbox.
   * When false: macOS allows loopback only (minus SOCKS/Tor proxies, the Docker
   * TCP API, Mokun's own IPC port and the configured model servers' ports); Linux uses `--unshare-net` and
   * reaches the same proxy through a bound Unix socket + loopback bridge;
   * Windows passes `--offline` (the fence reaches loopback only when the machine install opened it). Anything else needs `escalate`.
   */
  fullNetwork: boolean;
  /**
   * Let sandboxed commands run local servers (listen on a port) — a dev
   * server the agent tests in the browser pane. Outbound stays as
   * `fullNetwork` says. macOS only: Linux `--unshare-net` keeps a private
   * loopback the host browser cannot reach; Windows follows the install's loopback mode.
   */
  localServers: boolean;
  /**
   * Opt-in: sandboxed commands reach the Docker daemon and read the registry
   * auth config (`~/.docker/config.json`). Off by default — the socket is
   * daemon-level power, so the user grants it like full network, once.
   */
  dockerAccess: boolean;
  /** Workspace writes vs tmp-only. Default workspace-write. */
  filesystem: ShellSandboxFilesystem;
}

export type ShellSpawnTransport = "pipe" | "file";

/** How a sandboxed spawn is contained: the adapter and whether outbound network is off. */
export interface ShellContainment {
  helper: OsSandboxHelper;
  /** The profile grants no outbound network (`!fullNetwork`). */
  offline: boolean;
  /** The sockets and folders this spawn may not move or remove; a denial naming one says why. */
  pinnedSocketPaths?: readonly string[];
  /** The user's folders this spawn cannot read (`user-folder-reads.ts`); a denial naming one says how to ask. */
  userFolders?: ReadClosure;
}

/** Folders a profile closes for reading, and the roots inside them it opens again. */
export interface ReadClosure {
  closed: readonly string[];
  open: readonly string[];
  /** Closed folders above an opened root whose entry names stay readable: a tool climbs through them. */
  listed?: readonly string[];
}

export interface ShellSpawnPlan {
  /** argv passed to child_process.spawn (first element is the binary). */
  argv: string[];
  env: NodeJS.ProcessEnv;
  /** True when an OS sandbox helper wraps the shell. */
  sandboxed: boolean;
  /** Present exactly when `sandboxed` is true. */
  containment?: ShellContainment;
  /** Human-readable reason when passthrough is used. */
  passthroughReason?: string;
  /**
   * Set when an offline sandboxed shell could not get the package-registry
   * allowlist and is fully offline instead (fail closed) — for the shell result.
   */
  networkNote?: string;
}

/**
 * What a chat's user widened the OS sandbox by, and the shape of what a denial
 * named: exact credential files inside the credential roots (readable, never
 * writable) and exact outbound host names (through the registry proxy only).
 */
export interface SandboxWidening {
  credentialFiles: string[];
  hosts: string[];
}

/** What one denial named, and whether it was for the user's sign-in, which nothing opened in the sandbox brings. */
export interface SandboxDenialFacts extends SandboxWidening {
  signInClosed?: true;
}

/** Paths outside the project the user refused to open for reading, and what they allowed again inside them. */
export interface ClosedReads {
  closed: readonly string[];
  reopened: readonly string[];
}

/** The widening state of a chat, or of one approved run; the spawn site reads it, a denial feeds it. */
export interface SandboxWideningStore {
  /** Everything the user allowed for this chat so far. */
  granted(): SandboxWidening;
  /** A denial of `command` named these; its next escalate ask may offer them. */
  noteDenied(facts: SandboxDenialFacts, command: string): void;
  /** Whether a denial of this chat already named `host`. */
  hostDenied(host: string): boolean;
  /** This chat's identity at the registry proxy (credentials of the proxy URL). */
  hostToken(): string;
  /** What the user refused to open for reading in this chat. */
  closedReads?(): ClosedReads;
  /** Paths outside the project the user opened for this one run. */
  openedReads?(): readonly string[];
  /** The process started under this store ended; only a store made for one run has it. */
  runEnded?(): void;
}

/** A spawn's view of the chat's store plus the roots a denied credential file must lie in. */
export interface SandboxWideningScope {
  store: SandboxWideningStore;
  roots: readonly string[];
  /** Folders and files attached to the chat; they open what an earlier answer closed. */
  attached?: readonly string[];
}

/** A file the shell may read but not change, with the name the model knows it by. */
export interface ReadOnlyDocument {
  path: string;
  name: string;
}

export interface ShellSandboxProfileInput {
  workspaceRoot: string;
  fullNetwork: boolean;
  /** Credential files (absolute) the chat's user allowed the shell to read; see `SandboxWidening`. */
  widenedCredentialFiles?: string[];
  /** Paths the chat's user refused to open for reading (`closed-reads.ts`). */
  closedReads?: ClosedReads;
  /** Paths among the user's folders the shell may read: attached, remembered or opened for this run. */
  openedReads?: string[];
  /** Seatbelt: allow listening sockets (`buildLocalServerRules`). */
  localServers?: boolean;
  /** Offline Seatbelt: the registry proxy's loopback port, never denied. */
  registryProxyPort?: number;
  /** Offline Seatbelt: Mokun's IPC port and the configured model servers' ports a command never reaches. */
  protectedLoopbackPorts?: number[];
  /**
   * The workspace's private socket dir (`sandboxSocketDirFor`). Seatbelt: the
   * only directory unix sockets may be bound/connected in; needs
   * `localServers`, absent = no unix-socket rule. bwrap: bound as the shell's
   * `/tmp`, absent = an empty tmpfs there.
   */
  unixSocketDir?: string;
  /**
   * Held sockets. Seatbelt: paths no command may rename or remove
   * (`socketPathsToPin`). bwrap: covered with `/dev/null` (`linuxHeldSocketPaths`).
   */
  pinnedSocketPaths?: string[];
  /**
   * Reach the Docker socket and read `~/.docker/config.json`. bwrap: the
   * daemon sockets in the user's runtime dir stay visible (rootless Docker).
   */
  dockerAccess?: boolean;
  /** With `dockerAccess`: the daemon sockets in force (`resolveDockerSocketPaths`). */
  dockerSocketPaths?: string[];
  extraWritablePaths?: string[];
  /**
   * Files (absolute) no command may write, unlink or rename over although a
   * writable root holds them — the project documents kept In context
   * (`readOnlyFilePaths` in project-protected-paths.ts).
   */
  readOnlyFiles?: string[];
  /** `PATH` of the shell: its directories under the home stay readable (`home-read-confinement.ts`). */
  pathEnv?: string;
  /** When false, the workspace is read-only (tmp/cache extras still writable). */
  workspaceWritable?: boolean;
  /**
   * When set, the user-data areas (macOS `/Users`, `/Volumes`; Linux `/home`,
   * `/root`, `/media`, `/mnt`, `/run/media`) are unreadable except these roots
   * and the writable paths. System files stay readable so interpreters run.
   * Enforced below the process (C-level reads included), not by the program.
   */
  readRoots?: string[];
  /**
   * Host paths the command reads but must not write (a skill hook's approved
   * package copy). bwrap binds them back over its private /tmp; with
   * `readRoots` they are read roots too.
   */
  extraReadOnlyPaths?: string[];
  /**
   * Offline Linux profiles: the registry proxy's Unix socket, bound into the
   * bwrap sandbox for the loopback bridge (`linux-registry-bridge.ts`).
   */
  registryProxySocketPath?: string;
}
