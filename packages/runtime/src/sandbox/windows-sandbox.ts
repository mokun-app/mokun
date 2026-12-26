/**
 * Windows OS shell containment via Anthropic Sandbox Runtime (`srt-win`).
 *
 * The sandboxed command runs as the dedicated `srt-sandbox` account under a
 * WFP egress fence; it has no rights on the user's files except the explicit
 * ACEs a session grants (and the machine install's profile read grant, which
 * opens the user's profile for reading except the credential stores). The
 * library owns that security model — this module only maps Mokun's
 * `ShellSandboxProfileInput` onto it.
 *
 * The library starts the command with the sandbox account's own profile
 * environment (its USERPROFILE / APPDATA / LOCALAPPDATA / TEMP) and overlays
 * only what it is handed. So that per-user tools (R libraries, pip --user,
 * ~/.gitconfig, ~/.npmrc, JAVA_HOME) behave as on macOS / Linux, the user's
 * tool env is overlaid too, minus what the library or the account owns (PATH,
 * temp, proxy, account identity). The profile location variables follow the
 * user's real profile only while the profile read grant is current — an
 * environment variable grants no right, the ACLs decide — otherwise the
 * account's own profile stays in effect. The overlay travels as `--env` argv, so
 * a spawn past the command-line limit falls back to the profile variables
 * alone. The session:
 *
 *   - one `SandboxManager` session per runtime process, initialized with the
 *     workspace / temp / cache / extra writable roots (session ACL grants) and
 *     the IPC secret read-denies (DENY ACEs);
 *   - writable roots a later spawn needs are granted as kept grants too
 *     (`srt-win acl grant --persistent`), the only kind srt-win accepts once a
 *     session has kept one; later grants only add, never drop a deny;
 *   - the session proxy allows every host; a spawn gets network only when its
 *     profile asks for it (proxy env + auth token), otherwise the WFP fence
 *     keeps it offline — so per-spawn `fullNetwork` stays exact.
 *
 * Session setup is async (srt-win status probes, WFP verify, ACL grants) while
 * spawn sites are sync, so `prepareWindowsSandboxSession` runs ahead of spawns
 * (builtin tool executor, boot) and `buildWindowsSandboxArgv` only wraps.
 * A spawn before the session is ready fails closed with the readiness reason.
 *
 * One-time machine setup (sandbox account + WFP filters, one UAC prompt) is
 * `installWindowsSandbox`, offered to the user by the desktop client.
 */

import os from "node:os";
import { resolveToolchainCachePaths } from "./cache-paths.js";
import type { ShellSandboxProfileInput } from "./types.js";
import {
  lastingSecretExclusions,
  secretDenyReadPaths,
  withoutRecorded
} from "./windows-secret-exclusions.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { hasErrorCode } from "./windows-errors.js";
import {
  resolveSrtWinExecutable,
  loadModules,
  srtWinSpawn,
  firstLine
} from "./windows-sandbox-library.js";
import {
  windowsLoopbackClosed,
  clearWindowsSandboxSessionError,
  dropSession,
  windowsSandboxSession,
  windowsSandboxSessionError,
  windowsWritableRoots,
  extendGrantsSync
} from "./windows-sandbox-session.js";
import { windowsProjectDenies } from "./windows-project-denies.js";

/**
 * The loopback ports the egress fence lets the sandbox account connect to (the
 * library's `DEFAULT_WINDOWS_PROXY_PORT_RANGE`, which its session proxies take
 * from the bottom): the registry proxy listens in it from the top.
 * @provenance external
 */
const WINDOWS_PROXY_PORT_RANGE = [60080, 60089] as const;

/** Registry proxy ports an offline Windows shell can reach, highest first. */
export const WINDOWS_REGISTRY_PROXY_PORTS: readonly number[] = Array.from(
  { length: WINDOWS_PROXY_PORT_RANGE[1] - WINDOWS_PROXY_PORT_RANGE[0] + 1 },
  (_, offset) => WINDOWS_PROXY_PORT_RANGE[1] - offset
);

export interface WindowsSandboxProbe {
  helperPath: string | null;
  ready: boolean;
  reason?: string;
  remediation?: string;
  /** The one-time machine setup can be offered (helper present, not provisioned). */
  canInstall: boolean;
}

export const WINDOWS_SANDBOX_SETUP_HINT =
  "Set up the Windows sandbox once (one administrator prompt): Settings › Shell & security › Shell commands › Set up sandbox. " +
  "It creates the dedicated srt-sandbox account and its network fence; your own account and network are not changed.";

/**
 * Machine readiness: helper present, sandbox account provisioned, WFP filters
 * installed. This process's session state is separate
 * (`isWindowsSandboxSessionReady` / `windowsSandboxSessionError`).
 */
export async function probeWindowsSandbox(): Promise<WindowsSandboxProbe> {
  const helperPath = resolveSrtWinExecutable();
  if (!helperPath) {
    return {
      helperPath,
      ready: false,
      canInstall: false,
      reason: "The Windows sandbox helper (srt-win.exe) is missing from this installation.",
      remediation: "Reinstall Mokun, or set MOKUN_SRT_WIN to a trusted srt-win.exe."
    };
  }
  try {
    const { srt } = await loadModules();
    const check = await srt.checkWindowsDependenciesAsync({ srtWin: srtWinSpawn(helperPath) });
    if (check.errors.length > 0) {
      return {
        helperPath,
        ready: false,
        canInstall: true,
        reason: firstLine(check.errors[0] ?? "The Windows sandbox is not set up."),
        remediation: WINDOWS_SANDBOX_SETUP_HINT
      };
    }
    return { helperPath, ready: true, canInstall: false };
  } catch (error) {
    return {
      helperPath,
      ready: false,
      canInstall: true,
      reason: firstLine(unknownErrorMessage(error)),
      remediation: WINDOWS_SANDBOX_SETUP_HINT
    };
  }
}

export interface WindowsSandboxInstallOutcome {
  cancelled: boolean;
  error?: string;
}

/**
 * One-time machine setup (self-elevating, one UAC prompt). Idempotent. Loopback
 * is installed open. An install this session found closed is replaced
 * (`force`); with the mode unknown, a refusal for a differing configuration is
 * retried once with `force`. The running session, which the library would now
 * refuse, is dropped for a fresh one.
 */
export async function installWindowsSandbox(): Promise<WindowsSandboxInstallOutcome> {
  const helperPath = resolveSrtWinExecutable();
  if (!helperPath)
    return { cancelled: false, error: "srt-win.exe is missing from this installation." };
  try {
    const { srt } = await loadModules();
    const install = (force: boolean) =>
      srt.installWindowsSandboxAsync({
        srtWin: srtWinSpawn(helperPath),
        allowLoopback: true,
        ...(force ? { force: true } : {}),
        profileExclude: lastingSecretExclusions(
          os.homedir(),
          secretDenyReadPaths(),
          resolveToolchainCachePaths()
        )
      });
    const closed = windowsLoopbackClosed();
    const result = await install(closed).catch((error: unknown) =>
      !closed && hasErrorCode(error, "install_config_conflict")
        ? install(true)
        : Promise.reject(error)
    );
    clearWindowsSandboxSessionError();
    if (result.cancelled !== true) await dropSession(srt);
    return { cancelled: result.cancelled === true };
  } catch (error) {
    return { cancelled: false, error: unknownErrorMessage(error) };
  }
}

export function buildWindowsSandboxArgv(
  input: ShellSandboxProfileInput,
  command: string,
  shell: string,
  cwd?: string,
  /** Variables the sandboxed command sees (an offline shell's registry proxy). */
  childEnv?: Readonly<Record<string, string>>,
  /** `childEnv` without the user's tool env: the retry when the command line is too long. */
  leanEnv?: Readonly<Record<string, string>>
): { argv: string[]; env: NodeJS.ProcessEnv } {
  const current = windowsSandboxSession();
  if (!current) {
    throw new Error(
      `The Windows sandbox is not ready${windowsSandboxSessionError() ? `: ${windowsSandboxSessionError()}` : " yet"}. ${WINDOWS_SANDBOX_SETUP_HINT}`
    );
  }
  const writable = windowsWritableRoots(input);
  extendGrantsSync(current, writable);
  const { srt, wrapCommandWithSandboxWindows } = current.modules;
  const denies = withoutRecorded(windowsProjectDenies(input), current);
  const manager = srt.SandboxManager;
  // Offline spawns get no proxy env and no token: the WFP fence blocks every
  // direct connect, so they cannot reach the network at all.
  const httpProxyPort = input.fullNetwork ? manager.getProxyPort() : undefined;
  const socksProxyPort = input.fullNetwork ? manager.getSocksProxyPort() : undefined;
  const proxyAuthToken = input.fullNetwork ? manager.getProxyAuthToken() : undefined;
  const network = {
    ...(httpProxyPort !== undefined ? { httpProxyPort } : {}),
    ...(socksProxyPort !== undefined ? { socksProxyPort } : {}),
    ...(proxyAuthToken !== undefined ? { proxyAuthToken } : {})
  };
  const wrapWith = (setEnvVars: Readonly<Record<string, string>>) =>
    wrapCommandWithSandboxWindows({
      command,
      ...network,
      ...(cwd ? { cwd } : {}),
      // `granted` only records which ACEs exist (they persist on every root this
      // process ever granted). What a command may write is this spawn's set: the
      // `--write-root` capability SIDs in its token, so a root granted for another
      // project stays unwritable here, where this project's denies do not cover it.
      allowWrite: writable,
      writeRoots: writable,
      // `srt-win exec` launches nothing unless this is the installed mode.
      allowLoopback: current.loopbackOpen,
      ...(denies.denyRead.length > 0 ? { denyRead: denies.denyRead } : {}),
      ...(denies.denyWrite.length > 0 ? { denyWrite: denies.denyWrite } : {}),
      setEnvVars,
      binShell: srt.parseWindowsBinShell(shell),
      srtWin: srtWinSpawn(current.helperPath)
    });
  try {
    return wrapWith(childEnv ?? {});
  } catch (error) {
    if (!hasErrorCode(error, "argv_too_long") || !leanEnv) throw error;
    console.warn("[shell-sandbox] windows command line too long: user environment not passed");
    return wrapWith(leanEnv);
  }
}
