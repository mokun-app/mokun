/**
 * The Windows spawn plan: the srt-win sandbox around the shell.
 */

import { resolveAgentShellExecutable, isCmdShell, quoteCmdShellArg } from "./agent-shell-path.js";
import { quotePosixShellArg } from "./linux-bwrap.js";
import {
  getCachedOsSandboxReadiness,
  osSandboxUnavailableMessage
} from "./os-sandbox-readiness.js";
import { registryProxyEnv, registryProxyPort } from "./registry-proxy.js";
import {
  assertProjectConsentUntouched,
  containmentOf,
  projectConsentEnclosed,
  proxyIdentityOf,
  registryOfflineNote,
  type OsSpawnPlan,
  type ResolveShellSpawnPlanInput
} from "./spawn-plan-common.js";
import type { ShellSandboxConfig, ShellSandboxProfileInput, ShellSpawnPlan } from "./types.js";
import { buildWindowsSandboxArgv } from "./windows-sandbox.js";
import {
  isWindowsSandboxSessionReady,
  windowsProfileReadCurrent
} from "./windows-sandbox-session.js";

/**
 * Names the library or the sandbox account owns: PATH / PATHEXT (set from the
 * broker), temp (the account keeps its own writable one), proxy and git config
 * (library-generated), account identity (the process must not claim to be the user).
 */
const OWNED_ENV_NAME =
  /^(PATH|PATHEXT|TEMP|TMP|TMPDIR|USERNAME|USERDOMAIN|USERDOMAIN_ROAMINGPROFILE|HTTPS?_PROXY|ALL_PROXY|NO_PROXY|SOCKS[A-Z0-9_]*|NODE_USE_ENV_PROXY|GIT_HTTP_PROXY_AUTHMETHOD|GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+))$/i;

const PROFILE_LOCATION_ENV = new Set([
  "USERPROFILE",
  "HOME",
  "APPDATA",
  "LOCALAPPDATA",
  "HOMEDRIVE",
  "HOMEPATH"
]);

/**
 * The variables a sandboxed command gets: `full` (the user's tool env) and
 * `lean` (profile locations, curl backend and registry proxy only), the
 * fallback when `full` does not fit the command line.
 */
export function windowsSandboxChildEnv(
  userEnv: NodeJS.ProcessEnv | undefined,
  proxyEnv: Readonly<Record<string, string>> | undefined,
  profileRead: boolean
): { full: Record<string, string>; lean: Record<string, string> } {
  const forwarded: Record<string, string> = {};
  const profile: Record<string, string> = {};
  // Schannel cannot acquire credentials under the write-restricted token; libcurl builds that honor this switch use OpenSSL.
  const curl: Record<string, string> = { CURL_SSL_BACKEND: "openssl" };
  for (const [name, value] of Object.entries(userEnv ?? {})) {
    if (value === undefined) continue;
    const upper = name.toUpperCase();
    if (upper === "CURL_SSL_BACKEND") {
      delete curl.CURL_SSL_BACKEND;
      curl[name] = value;
    } else if (PROFILE_LOCATION_ENV.has(upper)) {
      if (profileRead) profile[name] = value;
    } else if (!OWNED_ENV_NAME.test(name)) {
      forwarded[name] = value;
    }
  }
  const lean = { ...curl, ...profile, ...proxyEnv };
  return { full: { ...forwarded, ...lean }, lean };
}

/** Join a direct argv into one command string for the agent shell. */
function joinArgvForShell(argv: readonly string[], shell: string): string {
  return argv.map(isCmdShell(shell) ? quoteCmdShellArg : quotePosixShellArg).join(" ");
}

/**
 * The srt-win spawn. Offline profiles reach the package registries through the
 * local proxy, which listens in the loopback ports the egress fence permits.
 */
function planWindowsSpawn(
  input: ResolveShellSpawnPlanInput,
  profileInput: ShellSandboxProfileInput,
  wrappedCommand: string
): ShellSpawnPlan {
  assertProjectConsentUntouched(
    input.command,
    input.workspaceRoot,
    projectConsentEnclosed(input.workspaceRoot)
  );
  const shell = resolveAgentShellExecutable();
  const command = input.directArgv?.length
    ? joinArgvForShell(input.directArgv, shell)
    : wrappedCommand;
  const proxyPort = profileInput.fullNetwork ? undefined : registryProxyPort();
  const proxyEnv =
    proxyPort === undefined
      ? undefined
      : registryProxyEnv(proxyPort, proxyIdentityOf(input).proxyToken);
  const childEnv = windowsSandboxChildEnv(input.env, proxyEnv, windowsProfileReadCurrent());
  const { argv, env } = buildWindowsSandboxArgv(
    profileInput,
    command,
    shell,
    undefined,
    childEnv.full,
    childEnv.lean
  );
  const networkNote = registryOfflineNote(profileInput, proxyPort);
  return {
    argv,
    env,
    sandboxed: true,
    containment: containmentOf("srt-win", profileInput),
    ...(networkNote ? { networkNote } : {})
  };
}

/** The srt-win plan, or the reason to run unsandboxed; `require` without a ready session throws. */
export function resolveWindowsSpawnPlan(
  input: ResolveShellSpawnPlanInput,
  config: ShellSandboxConfig,
  profileInput: ShellSandboxProfileInput,
  wrappedCommand: string
): OsSpawnPlan {
  // Session setup is async (`prepareShellSandboxForWorkspace`, run before
  // tools and at boot); a spawn before it finished fails closed here.
  if (!isWindowsSandboxSessionReady()) {
    if (config.mode === "require") {
      throw new Error(
        osSandboxUnavailableMessage(
          getCachedOsSandboxReadiness(),
          "OS shell sandbox is required but the Windows sandbox is not ready."
        )
      );
    }
    return { passthrough: "windows sandbox not ready" };
  }
  return planWindowsSpawn(input, profileInput, wrappedCommand);
}
