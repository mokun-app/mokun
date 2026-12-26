import { existsSync } from "node:fs";
import path from "node:path";

import {
  canonicalizeSandboxPath,
  resolveMokunStateProtection,
  resolveDeferredWriteDenials,
  rootsInsideMokunState,
  resolveSandboxSecretDenyPaths,
  resolveSandboxTempPaths,
  resolveToolchainCachePaths
} from "./cache-paths.js";
import { buildCredentialDenyRules, credentialRoots } from "./credential-deny.js";
import { readableCredentialFiles, replaceableCredentialFiles } from "./committed-credentials.js";
import { isDockerAuthConfigPath } from "./docker-socket.js";
import { buildHomeContainmentRules } from "./home-containment.js";
import { buildHomeReadConfinementRules } from "./home-read-confinement.js";
import {
  projectConsentPaths,
  checkpointStorePath,
  readOnlyFilePaths
} from "./project-protected-paths.js";
import { gitProtectedPaths } from "./git-protected-paths.js";
import {
  escapeSeatbeltPath,
  buildDockerAccessRules,
  buildFullNetworkRules,
  buildOfflineNetworkRules,
  buildLocalServerRules,
  buildUnixSocketRules
} from "./network-policy.js";
import { buildSocketPinRules } from "./socket-protection.js";
import type { ShellSandboxProfileInput } from "./types.js";

export { escapeSeatbeltPath };

/**
 * `(allow process*)` and `(allow sysctl-read)` let any same-uid process read
 * another's argv and environment (`kern.procargs2`): the terminal tabs and
 * `op run` children hold cloud and LLM keys there. The sysctl answers when the
 * name filter OR `process-info-pidinfo` allows it (measured: either deny alone
 * leaves it readable, and a `(target others)` filter is not honoured), so both
 * go, with pidinfo allowed back for the sandbox's own processes. Node, git,
 * npm, pnpm, python venvs, cargo, go and swift start normally; `ps`, `pgrep`
 * and `lsof` of foreign processes do not (they fail closed).
 */
export const PROCESS_ENV_ISOLATION_RULES: readonly string[] = [
  '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
  "(deny process-info-pidinfo)",
  "(allow process-info-pidinfo (target same-sandbox))"
];

/** Device nodes every real shell needs (zsh `2>/dev/null`, curl `-o /dev/null`). */
const SEATBELT_DEVICE_WRITE_PATHS = ["/dev/null", "/dev/zero", "/dev/dtracehelper"] as const;

function buildDeviceWriteRules(): string[] {
  const rules: string[] = [];
  for (const device of SEATBELT_DEVICE_WRITE_PATHS) {
    const literal = escapeSeatbeltPath(device);
    rules.push(`(allow file-write* (literal ${literal}))`);
    rules.push(`(allow file-ioctl (literal ${literal}))`);
  }
  return rules;
}

/**
 * Mach services a sandboxed shell may look up; everything else stays denied
 * under `(deny default)`. FSEvents backs every recursive watcher on macOS
 * (libuv `fs.watch`, chokidar, Vite, watchman): without it the watch throws
 * EMFILE and a dev server never sees an edit. The daemon delivers events for
 * paths the process can already open, and read confinement still applies to
 * the watched directory itself. The user-record lookup backs `getpwuid`:
 * without it a process cannot learn its own account, so `id -un` prints the
 * number and `git commit` stops with "unable to auto-detect name" wherever no
 * identity is configured. It answers with account and group records, which
 * carry no secret, and opens no file and no network. LaunchServices
 * (`open -a`) stays withheld: it starts the application outside this profile,
 * so granting it would be an unprompted sandbox escape — the escalate prompt
 * is the right gate. Name resolution (`com.apple.dnssd.service`) stays
 * withheld too: a lookup is a message to the network.
 */
const SEATBELT_MACH_SERVICES = [
  "com.apple.FSEvents",
  "com.apple.system.opendirectoryd.libinfo"
] as const;

/** Programs whose job is a service the profile withholds ({@link SEATBELT_MACH_SERVICES}). */
export const SEATBELT_WITHHELD_SERVICE_CLIENTS: ReadonlySet<string> = new Set(["open"]);

function buildMachServiceRules(): string[] {
  return SEATBELT_MACH_SERVICES.map((name) => `(allow mach-lookup (global-name "${name}"))`);
}

/**
 * Seatbelt prefers a rule that names an operation over a wildcard one whatever
 * their order (measured): a later `(deny file-read* …)` does not beat an earlier
 * `(allow file-read-data …)`, which the home and config re-allows use. The
 * secret denials therefore name `file-read-data` as well.
 */
const SECRET_DENY_OPS = "file-read* file-read-data file-write*";

/**
 * Deny rules for IPC secrets, emitted last so they win over the broad
 * `(allow file-read*)` and any writable subpath that contains them (workspace
 * = home). Ancestors lose `file-write-unlink`: otherwise renaming `~/.mokun`
 * away moves the leases out from under the `subpath` filter (measured —
 * rename-then-cat read the token). Creating siblings inside them still works.
 *
 * `dockerAccess` lifts the deny on `~/.docker/config.json` alone: the docker
 * CLI needs the registry auth, and last-match-wins means the allow can never
 * win from earlier in the profile.
 */
function buildSecretDenyRules(dockerAccess?: boolean): string[] {
  const secrets = resolveSandboxSecretDenyPaths();
  const rules: string[] = [];
  const ancestors = new Set<string>();
  const collectAncestors = (target: string): void => {
    for (let dir = path.dirname(target); dir !== path.dirname(dir); dir = path.dirname(dir)) {
      ancestors.add(dir);
    }
  };
  for (const dir of secrets.directories) {
    rules.push(`(deny ${SECRET_DENY_OPS} (subpath ${escapeSeatbeltPath(dir)}))`);
    collectAncestors(dir);
  }
  for (const file of secrets.files) {
    if (dockerAccess && isDockerAuthConfigPath(file)) continue;
    rules.push(`(deny ${SECRET_DENY_OPS} (literal ${escapeSeatbeltPath(file)}))`);
    collectAncestors(file);
  }
  for (const dir of ancestors) {
    rules.push(`(deny file-write-unlink (literal ${escapeSeatbeltPath(dir)}))`);
  }
  return rules;
}

/**
 * Every Seatbelt write operation but `file-write-unlink`: create (also a
 * rename onto the path), data (write, truncate), mode, owner, flags, times and
 * xattr. A path denied these can be deleted and never made or changed.
 */
const WRITE_OPS_EXCEPT_UNLINK =
  "file-write-create file-write-data file-write-mode file-write-owner file-write-setugid file-write-flags file-write-times file-write-xattr";

/**
 * Write denials for what runs later outside the sandbox ({@link gitProtectedPaths}).
 * Each `.git` entry, every control entry and every folder from a repository's
 * top level up to the workspace root loses `file-write-unlink`, so a rename
 * cannot move the repository (or its parent) aside and recreate it. Seatbelt
 * path patterns would also cover a repository not there yet, but they deny
 * the `.git/config` and `hooks/` a `git clone` or `git init` writes; denying
 * the rename of discovered repositories keeps both working. A workspace with no repository
 * yet must let `git init` write its hooks and config, so nothing is denied
 * until `.git` exists.
 */
function buildGitProtectionRules(workspaceRoot: string): string[] {
  const { gitEntries, ancestors, dirs, files, removable, pinned } =
    gitProtectedPaths(workspaceRoot);
  const keep = new Set(removable);
  const sealed = (list: readonly string[]) => list.filter((target) => !keep.has(target));
  const rule = (ops: string, filter: "subpath" | "literal", target: string) =>
    `(deny ${ops} (${filter} ${escapeSeatbeltPath(target)}))`;
  return [
    ...sealed(dirs).map((dir) => rule("file-write*", "subpath", dir)),
    ...sealed(files).map((file) => rule("file-write*", "literal", file)),
    ...removable.map((target) =>
      rule(WRITE_OPS_EXCEPT_UNLINK, dirs.includes(target) ? "subpath" : "literal", target)
    ),
    ...pinned.map((dir) => rule("file-write-create", "literal", dir)),
    ...sealed([...gitEntries, ...ancestors, ...dirs, ...files]).map((target) =>
      rule("file-write-unlink", "literal", target)
    )
  ];
}

/**
 * Project documents kept In context: no write, unlink or rename over them,
 * inside a writable folder too ({@link readOnlyFilePaths}). Emitted after the
 * write allows, so a folder's allow cannot win; the folder stays writable.
 */
function buildReadOnlyFileRules(files: readonly string[] | undefined): string[] {
  return readOnlyFilePaths(files).flatMap((file) => [
    `(deny file-write* (literal ${escapeSeatbeltPath(file)}))`,
    `(deny file-write-unlink (literal ${escapeSeatbeltPath(file)}))`
  ]);
}

/**
 * Mokun's own state is read-only to the shell and unreadable but for
 * `readableInside` ({@link resolveMokunStateProtection}); the write roots
 * inside it are allowed again, last-match-wins. Only `file-read-data` is
 * denied, so `stat` and `realpath` of a chat workspace inside it still work
 * while contents and listings do not. Roots the caller names as readable
 * (skill package copies, a language server's files) come back too.
 */
function buildMokunStateRules(writable: readonly string[], readable: readonly string[]): string[] {
  const { directories, writableInside, readableInside } = resolveMokunStateProtection(writable);
  const named = rootsInsideMokunState(directories, readable);
  const subpath = (root: string) => escapeSeatbeltPath(root);
  return [
    ...directories.map((dir) => `(deny file-write* (subpath ${subpath(dir)}))`),
    ...directories.map((dir) => `(deny file-read-data (subpath ${subpath(dir)}))`),
    ...[...new Set([...readableInside, ...named])].map(
      (root) => `(allow file-read-data (subpath ${subpath(root)}))`
    ),
    ...writableInside.map((root) => `(allow file-write* (subpath ${subpath(root)}))`)
  ];
}

/** The rewind store is denied even before it exists; its parent only when it does. */
function buildCheckpointStoreRules(workspaceRoot: string): string[] {
  const { harnessDir, store } = checkpointStorePath(workspaceRoot);
  return [
    `(deny file-write* (subpath ${escapeSeatbeltPath(store)}))`,
    ...(existsSync(harnessDir)
      ? [`(deny file-write-unlink (literal ${escapeSeatbeltPath(harnessDir)}))`]
      : [])
  ];
}

/**
 * Project consent files are denied even before they exist. Their parent folders
 * can be made as folders only (a link would take the writes to a path no rule
 * names), and an existing one cannot be unlinked. A missing one can still be
 * made by renaming a filled folder into place; no rule tells that from `mkdir`,
 * so the loaders' trust checks judge what such a folder holds.
 */
function buildProjectConsentRules(workspaceRoot: string): string[] {
  const { dirs, files, parents } = projectConsentPaths(workspaceRoot);
  return [
    ...dirs.map((dir) => `(deny file-write* (subpath ${escapeSeatbeltPath(dir)}))`),
    ...files.map((file) => `(deny file-write* (literal ${escapeSeatbeltPath(file)}))`),
    ...files.map((file) => `(deny file-write-unlink (literal ${escapeSeatbeltPath(file)}))`),
    ...parents.map(
      (parent) =>
        `(deny file-write-create (require-all (literal ${escapeSeatbeltPath(parent)}) (require-not (vnode-type DIRECTORY))))`
    ),
    ...parents
      .filter((parent) => existsSync(parent))
      .map((parent) => `(deny file-write-unlink (literal ${escapeSeatbeltPath(parent)}))`)
  ];
}

/** Where user data lives on macOS — unreadable when a profile declares read roots. */
export const DARWIN_USER_DATA_ROOTS = ["/Users", "/Volumes"] as const;

/**
 * Read confinement for a profile with `readRoots`: deny the user-data areas
 * after the broad `(allow file-read*)`, then re-allow the roots. SBPL applies
 * the LAST matching rule, so the carve-outs win (measured: a C-level `open()`
 * of a home file outside the roots returns -1, the roots stay readable).
 * Read subpath allow-lists alone are unreliable on modern macOS, which is why
 * this is a deny of the data areas, not an allow-list of the system.
 */
function buildReadConfinementRules(
  input: ShellSandboxProfileInput,
  writable: readonly string[]
): string[] {
  if (!input.readRoots) return [];
  const rules = DARWIN_USER_DATA_ROOTS.map(
    (root) => `(deny file-read* (subpath ${escapeSeatbeltPath(root)}))`
  );
  const allowed = new Set<string>();
  for (const root of [...input.readRoots, ...(input.extraReadOnlyPaths ?? []), ...writable]) {
    const canonical = canonicalizeSandboxPath(root);
    if (!canonical || allowed.has(canonical)) continue;
    allowed.add(canonical);
    rules.push(`(allow file-read* (subpath ${escapeSeatbeltPath(canonical)}))`);
  }
  return rules;
}

/**
 * Build an inline Seatbelt profile for sandbox-exec -p.
 *
 * Uses deny-default + explicit write allowlist. Reads stay broad — modern macOS
 * does not reliably enforce read subpath filters without a preceding allow-all.
 * Device nodes stay writable so the agent zsh preamble and ordinary redirects
 * are not themselves a deny. Outbound network is allowed only when `fullNetwork`
 * is set (Seatbelt cannot host-filter). Writes outside the workspace remain
 * fail-closed except for `extraWritablePaths` (Mokun skill-state — the wrap
 * injects `mkdir` there). `workspaceWritable: false` is Codex read-only: tmp
 * and toolchain caches stay writable, the project tree does not. Credential-named files
 * ({@link buildCredentialDenyRules}) and IPC secret files are denied last.
 */
export function buildSeatbeltProfile(input: ShellSandboxProfileInput): string {
  const workspace = canonicalizeSandboxPath(input.workspaceRoot);
  const writable = [
    ...(input.workspaceWritable === false ? [] : [workspace]),
    ...resolveSandboxTempPaths(),
    ...resolveToolchainCachePaths(),
    ...(input.extraWritablePaths ?? [])
  ];
  const lines: string[] = [
    "(version 1)",
    "(deny default)",
    "(allow process*)",
    "(allow sysctl-read)",
    ...PROCESS_ENV_ISOLATION_RULES,
    // Same-sandbox only: an unscoped allow lets a model command kill the
    // runtime, the local model server or the editor (same uid).
    "(allow signal (target same-sandbox))",
    "(allow file-read*)",
    ...buildMachServiceRules(),
    ...buildReadConfinementRules(input, writable),
    ...buildHomeReadConfinementRules({
      ...(input.pathEnv ? { pathEnv: input.pathEnv } : {}),
      toolchains: !input.readRoots,
      ...(input.dockerAccess ? { dockerAccess: true } : {}),
      grantedRoots: [
        workspace,
        ...writable,
        ...(input.readRoots ?? []),
        ...(input.extraReadOnlyPaths ?? [])
      ]
    }),
    ...(input.workspaceWritable === false
      ? []
      : [`(allow file-write* (subpath ${escapeSeatbeltPath(workspace)}))`]),
    ...buildDeviceWriteRules()
  ];

  for (const tempPath of resolveSandboxTempPaths()) {
    lines.push(`(allow file-write* (subpath ${escapeSeatbeltPath(tempPath)}))`);
  }

  for (const cachePath of resolveToolchainCachePaths()) {
    lines.push(`(allow file-write* (subpath ${escapeSeatbeltPath(cachePath)}))`);
  }

  for (const extra of input.extraWritablePaths ?? []) {
    const canonical = canonicalizeSandboxPath(extra);
    if (!canonical) continue;
    lines.push(`(allow file-write* (subpath ${escapeSeatbeltPath(canonical)}))`);
  }

  lines.push(
    ...(input.fullNetwork
      ? buildFullNetworkRules()
      : buildOfflineNetworkRules({
          registryProxyPort: input.registryProxyPort,
          protectedPorts: input.protectedLoopbackPorts,
          dockerAccess: input.dockerAccess
        }))
  );
  if (input.localServers) {
    lines.push(...buildLocalServerRules());
    lines.push(
      ...buildUnixSocketRules([
        ...(input.unixSocketDir ? [input.unixSocketDir] : []),
        ...(input.workspaceWritable === false ? [] : [workspace])
      ])
    );
  }
  if (input.dockerAccess) {
    lines.push(...buildDockerAccessRules(input.dockerSocketPaths));
    // Under read confinement /Users is denied above; this allow sits later and
    // wins (last-match-wins) — plus the secret deny is lifted for the file.
    // Only this user's file: the secret list already carries its resolved spellings.
    for (const file of resolveSandboxSecretDenyPaths().files) {
      if (isDockerAuthConfigPath(file)) {
        // `file-read-data` too: a rule naming the specific operation beats a
        // later wildcard allow, so the home read confinement above would win.
        lines.push(`(allow file-read* file-read-data (literal ${escapeSeatbeltPath(file)}))`);
      }
    }
  }
  lines.push(...buildHomeContainmentRules(writable));
  for (const location of resolveDeferredWriteDenials(writable)) {
    lines.push(`(deny file-write* (subpath ${escapeSeatbeltPath(location)}))`);
  }
  lines.push(
    ...buildMokunStateRules(writable, [
      workspace,
      ...(input.readRoots ?? []),
      ...(input.extraReadOnlyPaths ?? [])
    ]),
    ...buildCredentialDenyRules(
      credentialRoots(input),
      readableCredentialFiles(input),
      replaceableCredentialFiles(input)
    ),
    ...(input.workspaceWritable === false
      ? []
      : [
          ...buildGitProtectionRules(workspace),
          ...buildCheckpointStoreRules(workspace),
          ...buildProjectConsentRules(workspace)
        ]),
    ...buildReadOnlyFileRules(input.readOnlyFiles),
    ...buildSocketPinRules(input.pinnedSocketPaths),
    ...buildSecretDenyRules(input.dockerAccess)
  );
  return lines.join("");
}
