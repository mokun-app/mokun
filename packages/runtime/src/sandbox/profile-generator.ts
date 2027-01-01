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
import { closedReadRules } from "./closed-reads.js";
import { buildHomeContainmentRules } from "./home-containment.js";
import { buildHomeReadConfinementRules } from "./home-read-confinement.js";
import {
  escapeSeatbeltPath,
  buildDockerAccessRules,
  buildFullNetworkRules,
  buildOfflineNetworkRules,
  buildLocalServerRules,
  buildUnixSocketRules
} from "./network-policy.js";
import { buildSocketPinRules } from "./socket-protection.js";
import type { ReadClosure, ShellSandboxProfileInput } from "./types.js";
import { userFolderReadRules } from "./user-folder-reads.js";
import {
  buildGitProtectionRules,
  buildCheckpointStoreRules,
  buildProjectConsentRules,
  buildReadOnlyFileRules
} from "./seatbelt-protection-rules.js";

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
 * Contents and listings only, so `realpath` of a project below a closed folder
 * still works. The secret and credential rules come later and win over the roots
 * opened again here.
 */
function buildReadClosureRules({ closed, open, listed = [] }: ReadClosure): string[] {
  const rule = (
    verdict: "allow" | "deny",
    target: string,
    reach: "subpath" | "literal" = "subpath"
  ) => `(${verdict} file-read-data (${reach} ${escapeSeatbeltPath(target)}))`;
  return [
    ...closed.map((target) => rule("deny", target)),
    ...open.map((target) => rule("allow", target)),
    ...listed.map((target) => rule("allow", target, "literal"))
  ];
}

/** Deny-default, the process rules, reads (confined when the profile says so) and device writes. */
function buildBaseRules(
  input: ShellSandboxProfileInput,
  workspace: string,
  writable: readonly string[]
): string[] {
  return [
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
    ...(input.readRoots ? [] : buildReadClosureRules(userFolderReadRules(input))),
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
    ...buildReadClosureRules(closedReadRules(input)),
    ...(input.workspaceWritable === false
      ? []
      : [`(allow file-write* (subpath ${escapeSeatbeltPath(workspace)}))`]),
    ...buildDeviceWriteRules()
  ];
}

/** Write allows for the temp dirs, toolchain caches and extra roots. */
function buildExtraWriteRules(input: ShellSandboxProfileInput): string[] {
  const rules: string[] = [];
  for (const tempPath of resolveSandboxTempPaths()) {
    rules.push(`(allow file-write* (subpath ${escapeSeatbeltPath(tempPath)}))`);
  }

  for (const cachePath of resolveToolchainCachePaths()) {
    rules.push(`(allow file-write* (subpath ${escapeSeatbeltPath(cachePath)}))`);
  }

  for (const extra of input.extraWritablePaths ?? []) {
    const canonical = canonicalizeSandboxPath(extra);
    if (!canonical) continue;
    rules.push(`(allow file-write* (subpath ${escapeSeatbeltPath(canonical)}))`);
  }
  return rules;
}

/** The network fence, plus local servers when the profile allows them. */
function buildNetworkRules(input: ShellSandboxProfileInput, workspace: string): string[] {
  const rules = input.fullNetwork
    ? buildFullNetworkRules()
    : buildOfflineNetworkRules({
        registryProxyPort: input.registryProxyPort,
        protectedPorts: input.protectedLoopbackPorts,
        dockerAccess: input.dockerAccess
      });
  if (!input.localServers) return rules;
  return [
    ...rules,
    ...buildLocalServerRules(),
    ...buildUnixSocketRules([
      ...(input.unixSocketDir ? [input.unixSocketDir] : []),
      ...(input.workspaceWritable === false ? [] : [workspace])
    ])
  ];
}

/** The Docker opt-in: its sockets, and the registry auth file the CLI needs. */
function buildDockerOptInRules(input: ShellSandboxProfileInput): string[] {
  if (!input.dockerAccess) return [];
  const rules = [...buildDockerAccessRules(input.dockerSocketPaths)];
  // Under read confinement /Users is denied above; this allow sits later and
  // wins (last-match-wins) — plus the secret deny is lifted for the file.
  // Only this user's file: the secret list already carries its resolved spellings.
  for (const file of resolveSandboxSecretDenyPaths().files) {
    if (isDockerAuthConfigPath(file)) {
      // `file-read-data` too: a rule naming the specific operation beats a
      // later wildcard allow, so the home read confinement above would win.
      rules.push(`(allow file-read* file-read-data (literal ${escapeSeatbeltPath(file)}))`);
    }
  }
  return rules;
}

/** Everything denied after the allows; the order within it decides which rule wins. */
function buildDenyRules(
  input: ShellSandboxProfileInput,
  workspace: string,
  writable: readonly string[]
): string[] {
  const rules = [...buildHomeContainmentRules(writable)];
  for (const location of resolveDeferredWriteDenials(writable)) {
    rules.push(`(deny file-write* (subpath ${escapeSeatbeltPath(location)}))`);
  }
  rules.push(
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
  return rules;
}

/**
 * Build an inline Seatbelt profile for sandbox-exec -p.
 *
 * Uses deny-default + explicit write allowlist. Reads start from an allow-all —
 * modern macOS does not reliably enforce read subpath filters without one — and
 * the user's folders, hidden home entries and refused paths are closed after it.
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
    ...buildBaseRules(input, workspace, writable),
    ...buildExtraWriteRules(input),
    ...buildNetworkRules(input, workspace),
    ...buildDockerOptInRules(input),
    ...buildDenyRules(input, workspace, writable)
  ];
  return lines.join("");
}
