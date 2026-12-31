import { ensureRegistryProxy, ensureRegistryProxySocket } from "./registry-proxy.js";
import { commandNamesUserAgentDefinitions } from "./project-protected-paths.js";
import { linkedWorktreeCommonDir } from "./git-protected-paths.js";
import { resolveDockerSocketPaths } from "./docker-socket.js";
import {
  agentShellSpawnArgv,
  posixShellCommandArgv,
  resolveAgentShellExecutable
} from "./agent-shell-path.js";
import { quotePosixShellArg } from "./linux-bwrap.js";
import {
  getCachedOsSandboxReadiness,
  prepareOsShellSandbox,
  refreshOsSandboxReadiness,
  type OsSandboxReadiness
} from "./os-sandbox-readiness.js";
import { isDarwin, isLinux, isWindows } from "./sandbox-platform.js";
import { getShellSandboxRuntimeConfig } from "./sandbox-runtime-config.js";
import {
  assertProjectConsentUntouched,
  type OsSpawnPlan,
  type ResolveShellSpawnPlanInput
} from "./spawn-plan-common.js";
import { prepareLinuxSocketMasks, resolveLinuxSpawnPlan } from "./spawn-plan-bwrap.js";
import { resolveSeatbeltSpawnPlan } from "./spawn-plan-seatbelt.js";
import { resolveWindowsSpawnPlan } from "./spawn-plan-windows.js";
import { WINDOWS_REGISTRY_PROXY_PORTS } from "./windows-sandbox.js";
import type {
  SandboxWideningScope,
  ShellSandboxConfig,
  ShellSandboxProfileInput,
  ShellSpawnPlan
} from "./types.js";

function sandboxProfileInput(
  config: ShellSandboxConfig,
  workspaceRoot: string,
  extraWritablePaths: readonly string[] = [],
  readRoots?: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
  extraReadOnlyPaths: readonly string[] = [],
  widening?: SandboxWideningScope,
  readOnlyFiles: readonly string[] = []
): ShellSandboxProfileInput {
  const credentialFiles = widening?.store.granted().credentialFiles ?? [];
  const closedReads = widening?.store.closedReads?.();
  const openedReads = [
    ...(widening?.attached ?? []),
    ...(widening?.store.openedReads?.() ?? []),
    ...(closedReads?.reopened ?? [])
  ];
  // A linked worktree keeps its index, refs and objects in the main repository's git dir.
  const worktreeGitDir =
    config.filesystem === "read-only" ? undefined : linkedWorktreeCommonDir(workspaceRoot);
  return {
    workspaceRoot,
    ...(credentialFiles.length > 0 ? { widenedCredentialFiles: [...credentialFiles] } : {}),
    ...(closedReads?.closed.length
      ? {
          closedReads: {
            closed: closedReads.closed,
            reopened: [...closedReads.reopened, ...(widening?.attached ?? [])]
          }
        }
      : {}),
    ...(openedReads.length > 0 ? { openedReads } : {}),
    fullNetwork: config.fullNetwork,
    localServers: config.localServers,
    dockerAccess: config.dockerAccess,
    ...(config.dockerAccess ? { dockerSocketPaths: resolveDockerSocketPaths(env) } : {}),
    extraWritablePaths: [...extraWritablePaths, ...(worktreeGitDir ? [worktreeGitDir] : [])],
    workspaceWritable: config.filesystem !== "read-only",
    ...(readRoots ? { readRoots: [...readRoots] } : {}),
    ...(env.PATH ? { pathEnv: env.PATH } : {}),
    ...(extraReadOnlyPaths.length > 0 ? { extraReadOnlyPaths: [...extraReadOnlyPaths] } : {}),
    ...(readOnlyFiles.length > 0 ? { readOnlyFiles: [...readOnlyFiles] } : {})
  };
}

/**
 * Ready the OS sandbox for spawns in `workspaceRoot` (async; spawn sites are
 * sync): measures readiness and, on Windows, prepares the session and its
 * ACL grants. Called before tool execution and at boot; `recheck` re-probes
 * after the user fixed the machine (installed bubblewrap, ran the setup).
 */
export function prepareShellSandboxForWorkspace(
  workspaceRoot: string,
  options: { recheck?: boolean } = {}
): Promise<OsSandboxReadiness> {
  const config = getShellSandboxRuntimeConfig();
  // The registry proxy (offline profiles) — started once, never awaited by spawns.
  if (config.mode !== "off" && isDarwin()) void ensureRegistryProxy();
  if (config.mode !== "off" && isLinux()) void ensureRegistryProxySocket();
  if (config.mode !== "off" && isWindows()) void ensureRegistryProxy(WINDOWS_REGISTRY_PROXY_PORTS);
  if (config.mode === "off") {
    const cached = getCachedOsSandboxReadiness();
    return options.recheck || !cached ? refreshOsSandboxReadiness() : Promise.resolve(cached);
  }
  const profileInput = sandboxProfileInput(config, workspaceRoot);
  const prepared = prepareOsShellSandbox(profileInput, options);
  if (!isLinux()) return prepared;
  return Promise.all([prepared, prepareLinuxSocketMasks(profileInput)]).then(
    ([readiness]) => readiness
  );
}

function resolveInnerArgv(input: ResolveShellSpawnPlanInput, wrappedCommand: string): string[] {
  if (input.directArgv !== undefined && input.directArgv.length > 0) {
    // Linux/Windows keep the argv array intact inside the wrapper.
    // macOS Seatbelt historically shell-joins into `zsh -c`; keep that.
    if (isDarwin()) {
      return posixShellCommandArgv(
        resolveAgentShellExecutable(),
        input.directArgv.map(quotePosixShellArg).join(" ")
      );
    }
    return input.directArgv;
  }
  return agentShellSpawnArgv(wrappedCommand);
}

/** The user's own agent folders are named by no command, sandboxed or not. */
function assertUserAgentDefinitionsUntouched(command: string): void {
  if (!commandNamesUserAgentDefinitions(command)) return;
  throw new Error(
    "This command names the user's agent folder (<config>/agents or ~/.claude/agents), which the shell may not change. Use the Agents editor, or ask the user to run it with escalate."
  );
}

/** The plan that runs the command as is. */
function passthroughPlan(
  input: ResolveShellSpawnPlanInput,
  wrappedCommand: string,
  reason: string
): ShellSpawnPlan {
  return {
    argv:
      input.directArgv !== undefined && input.directArgv.length > 0
        ? input.directArgv
        : agentShellSpawnArgv(wrappedCommand),
    env: input.env,
    sandboxed: false,
    passthroughReason: reason
  };
}

/** The platform's planner decides; a platform without an adapter has none. */
function planForPlatform(
  input: ResolveShellSpawnPlanInput,
  config: ShellSandboxConfig,
  profileInput: ShellSandboxProfileInput,
  wrappedCommand: string
): OsSpawnPlan {
  if (isDarwin()) return resolveSeatbeltSpawnPlan(input, config, profileInput, wrappedCommand);
  if (isLinux()) {
    const innerArgv = resolveInnerArgv(input, wrappedCommand);
    return resolveLinuxSpawnPlan(input, config, profileInput, innerArgv);
  }
  if (isWindows()) return resolveWindowsSpawnPlan(input, config, profileInput, wrappedCommand);
  if (config.mode === "require") {
    throw new Error(`OS shell sandbox is required but platform ${process.platform} has no adapter`);
  }
  return { passthrough: "unsupported platform" };
}

/**
 * Resolve argv for child_process.spawn. Passthrough is identical to today's
 * unsandboxed shell when sandbox is off or unavailable (mode prefer).
 * Stdio MCP must not call this — user-consented MCP spawn lives in
 * `resolveStdioMcpChildSpawn` (env filter, no Seatbelt wrap).
 */
export function resolveShellSpawnPlan(input: ResolveShellSpawnPlanInput): ShellSpawnPlan {
  const config: ShellSandboxConfig = {
    ...getShellSandboxRuntimeConfig(),
    ...input.config
  };
  const wrappedCommand = input.wrapCommand(input.command);

  if (input.escalate) {
    return passthroughPlan(input, wrappedCommand, "user-approved escalate");
  }
  assertUserAgentDefinitionsUntouched(input.command);

  const refusedPassthrough = (reason: string): ShellSpawnPlan => {
    assertProjectConsentUntouched(input.command, input.workspaceRoot, false);
    return passthroughPlan(input, wrappedCommand, reason);
  };

  if (config.mode === "off") {
    return refusedPassthrough("sandbox mode off");
  }

  const profileInput = sandboxProfileInput(
    config,
    input.workspaceRoot,
    input.extraWritablePaths,
    input.readRoots,
    input.env,
    input.extraReadOnlyPaths,
    input.widening,
    input.readOnlyFiles
  );
  const planned = planForPlatform(input, config, profileInput, wrappedCommand);
  return "passthrough" in planned ? refusedPassthrough(planned.passthrough) : planned;
}
