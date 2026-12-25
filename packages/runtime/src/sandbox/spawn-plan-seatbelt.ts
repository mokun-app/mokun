/**
 * The macOS spawn plan: a Seatbelt profile around the shell, and the refusal
 * to launch an application the profile would abort.
 */

import os from "node:os";

import { posixShellCommandArgv, resolveAgentShellExecutable } from "./agent-shell-path.js";
import {
  ensureCacheRootParents,
  ensureSandboxSocketDir,
  systemSpelledTempPath
} from "./cache-paths.js";
import { credentialStoreStandInEnv } from "../workspace/credential-stores.js";
import { WITHHELD_LAUNCH_REFUSAL } from "./denial-signatures.js";
import { withInSandboxSwitch } from "./in-sandbox-switches.js";
import { quotePosixShellArg } from "./linux-bwrap.js";
import { sandboxProtectedLoopbackPorts } from "./network-policy.js";
import { buildSeatbeltProfile } from "./profile-generator.js";
import { registryProxyEnv, registryProxyPort } from "./registry-proxy.js";
import { isSandboxExecAvailable, SANDBOX_EXEC_PATH } from "./sandbox-platform.js";
import { socketPathsToPin } from "./socket-protection.js";
import {
  containmentOf,
  proxyIdentityOf,
  registryOfflineNote,
  type OsSpawnPlan,
  type ResolveShellSpawnPlanInput
} from "./spawn-plan-common.js";
import type {
  ShellContainment,
  ShellSandboxConfig,
  ShellSandboxProfileInput,
  ShellSpawnPlan
} from "./types.js";
import { launchesWithheldServiceClient } from "./withheld-service-clients.js";

/**
 * A command that would start an application under Seatbelt is not run: the
 * application aborts at launch and macOS shows the user a crash dialog per
 * attempt. Every transport gets the same refusal: the shell task manager turns
 * it into an ordinary failed command (`shell-task-launch.ts` `refusedLaunchTask`)
 * that carries the denial text, so the escalate hint attaches.
 */
export class WithheldLaunchRefusal extends Error {
  constructor(readonly containment: ShellContainment) {
    super(WITHHELD_LAUNCH_REFUSAL);
    this.name = "WithheldLaunchRefusal";
  }
}

function refuseWithheldLaunch(profileInput: ShellSandboxProfileInput): never {
  throw new WithheldLaunchRefusal(containmentOf("sandbox-exec", profileInput));
}

/**
 * The Seatbelt spawn. Offline profiles reach the package registries through the
 * local proxy: the profile admits loopback outbound, the env points proxy-aware
 * clients at the proxy port (with the chat's token, when it has one).
 */
function planSeatbeltSpawn(
  input: ResolveShellSpawnPlanInput,
  profileInput: ShellSandboxProfileInput,
  wrappedCommand: string
): ShellSpawnPlan {
  const proxyPort = profileInput.fullNetwork ? undefined : registryProxyPort();
  // Dev-tool IPC pipes live in the shell's own TMPDIR, the only socket scope.
  const socketDir = profileInput.localServers ? ensureSandboxSocketDir(input.workspaceRoot) : null;
  ensureCacheRootParents();
  const scoped = { ...profileInput, ...(socketDir ? { unixSocketDir: socketDir } : {}) };
  const pinnedSocketPaths = socketPathsToPin(scoped);
  const profile = buildSeatbeltProfile({
    ...scoped,
    ...(proxyPort === undefined ? {} : { registryProxyPort: proxyPort }),
    protectedLoopbackPorts: sandboxProtectedLoopbackPorts(),
    pinnedSocketPaths
  });
  const env = {
    ...input.env,
    ...(proxyPort === undefined
      ? {}
      : registryProxyEnv(proxyPort, proxyIdentityOf(input.widening).proxyToken)),
    ...(socketDir ? { TMPDIR: systemSpelledTempPath(socketDir) } : {}),
    ...credentialStoreStandInEnv(
      input.env,
      socketDir ? systemSpelledTempPath(socketDir) : os.tmpdir(),
      os.homedir()
    )
  };
  const sandboxedCommand =
    input.directArgv !== undefined && input.directArgv.length > 0
      ? withInSandboxSwitch(input.directArgv).map(quotePosixShellArg).join(" ")
      : wrappedCommand;
  const offlineNote = registryOfflineNote(profileInput, proxyPort);
  return {
    argv: [
      SANDBOX_EXEC_PATH,
      "-p",
      profile,
      ...posixShellCommandArgv(resolveAgentShellExecutable(), sandboxedCommand)
    ],
    env,
    sandboxed: true,
    containment: containmentOf("sandbox-exec", { ...profileInput, pinnedSocketPaths }),
    ...(offlineNote ? { networkNote: offlineNote } : {})
  };
}

/** The Seatbelt plan, or the reason to run unsandboxed; `require` without sandbox-exec throws. */
export function resolveSeatbeltSpawnPlan(
  input: ResolveShellSpawnPlanInput,
  config: ShellSandboxConfig,
  profileInput: ShellSandboxProfileInput,
  wrappedCommand: string
): OsSpawnPlan {
  if (!isSandboxExecAvailable()) {
    if (config.mode === "require") {
      throw new Error("OS shell sandbox is required but /usr/bin/sandbox-exec is unavailable");
    }
    return { passthrough: "sandbox-exec unavailable" };
  }
  if (
    launchesWithheldServiceClient(input.authoredCommand ?? input.command, {
      cwd: input.cwd ?? input.workspaceRoot,
      pathEnv: input.env.PATH
    })
  ) {
    refuseWithheldLaunch(profileInput);
  }
  return planSeatbeltSpawn(input, profileInput, wrappedCommand);
}
