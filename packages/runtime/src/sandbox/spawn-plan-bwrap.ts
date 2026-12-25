/**
 * The Linux spawn plan: bubblewrap around the shell.
 */

import os from "node:os";

import { credentialStoreStandInEnv } from "../workspace/credential-stores.js";
import { ensureSandboxSocketDir } from "./cache-paths.js";
import { buildBwrapArgv, isBwrapAvailable, resolveBwrapExecutable } from "./linux-bwrap.js";
import { planLinuxRegistryAccess, resolveLinuxRegistryBridge } from "./linux-registry-bridge.js";
import {
  LINUX_BWRAP_INSTALL_HINT,
  getCachedOsSandboxReadiness,
  osSandboxUnavailableMessage
} from "./os-sandbox-readiness.js";
import { registryProxySocketPath } from "./registry-proxy.js";
import { linuxBwrapMeasuredBroken } from "./sandbox-platform.js";
import {
  linuxHeldSocketPaths,
  provenSocketMasks,
  proveSocketMasks,
  untriedSocketMasks
} from "./socket-protection.js";
import {
  assertProjectConsentUntouched,
  containmentOf,
  projectConsentEnclosed,
  proxyIdentityOf,
  type OsSpawnPlan,
  type ResolveShellSpawnPlanInput
} from "./spawn-plan-common.js";
import type { ShellSandboxConfig, ShellSandboxProfileInput, ShellSpawnPlan } from "./types.js";

/**
 * The bwrap spawn: the registry bridge for an offline shell, and the workspace's
 * private socket dir as the shell's `/tmp` (`TMPDIR` says so: the host's own
 * value names a path the shell no longer sees).
 */
function planBwrapSpawn(
  input: ResolveShellSpawnPlanInput,
  profileInput: ShellSandboxProfileInput,
  innerArgv: string[]
): ShellSpawnPlan {
  const socketPath = profileInput.fullNetwork ? undefined : registryProxySocketPath();
  const registry = planLinuxRegistryAccess({
    fullNetwork: profileInput.fullNetwork,
    socketPath,
    bridge: socketPath ? resolveLinuxRegistryBridge() : null,
    innerArgv,
    ...proxyIdentityOf(input.widening)
  });
  const socketDir = ensureSandboxSocketDir(input.workspaceRoot);
  const scoped = {
    ...profileInput,
    ...(registry.bindSocket ? { registryProxySocketPath: registry.bindSocket } : {}),
    ...(socketDir ? { unixSocketDir: socketDir } : {})
  };
  const held = linuxHeldSocketPaths(scoped);
  // This plan is sync: it covers what preparation proved, and has the rest
  // tried for the next command.
  const untried = untriedSocketMasks(held);
  const bwrap = resolveBwrapExecutable();
  if (bwrap && untried.length > 0) void proveSocketMasks(bwrap, untried);
  const { argv } = buildBwrapArgv(
    { ...scoped, pinnedSocketPaths: provenSocketMasks(held) },
    registry.innerArgv
  );
  return {
    argv,
    env: {
      ...input.env,
      ...registry.env,
      TMPDIR: "/tmp",
      ...credentialStoreStandInEnv(input.env, "/tmp", os.homedir())
    },
    sandboxed: true,
    containment: containmentOf("bwrap", profileInput),
    ...(registry.networkNote ? { networkNote: registry.networkNote } : {})
  };
}

/** Try the socket covers the next spawn will want, off the event loop. */
export async function prepareLinuxSocketMasks(
  profileInput: ShellSandboxProfileInput
): Promise<void> {
  const bwrap = resolveBwrapExecutable();
  if (!bwrap || linuxBwrapMeasuredBroken()) return;
  await proveSocketMasks(bwrap, linuxHeldSocketPaths(profileInput));
}

/** The bwrap plan, or the reason to run unsandboxed; `require` without a working bwrap throws. */
export function resolveLinuxSpawnPlan(
  input: ResolveShellSpawnPlanInput,
  config: ShellSandboxConfig,
  profileInput: ShellSandboxProfileInput,
  innerArgv: string[]
): OsSpawnPlan {
  const present = isBwrapAvailable();
  if (!present || linuxBwrapMeasuredBroken()) {
    if (config.mode === "require") {
      throw new Error(
        osSandboxUnavailableMessage(
          getCachedOsSandboxReadiness(),
          `OS shell sandbox is required but bubblewrap (bwrap) is unavailable. ${LINUX_BWRAP_INSTALL_HINT}`
        )
      );
    }
    return { passthrough: present ? "bwrap not functional" : "bwrap unavailable" };
  }
  assertProjectConsentUntouched(
    input.command,
    input.workspaceRoot,
    projectConsentEnclosed(input.workspaceRoot)
  );
  return planBwrapSpawn(input, profileInput, innerArgv);
}
