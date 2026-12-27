export type {
  OsShellSandboxMode,
  ShellContainment,
  ShellSandboxConfig,
  ShellSandboxFilesystem,
  ShellSpawnPlan,
  ShellSpawnTransport,
  ShellSandboxProfileInput
} from "./types.js";

export {
  canonicalizeSandboxPath,
  isSandboxSecretPath,
  overlapsDeferredExecution,
  resolveDeferredExecutionPaths,
  resolveSandboxSecretDenyPaths,
  resolveSandboxTempPaths,
  resolveToolchainCachePaths,
  withSandboxTempOf,
  type DeferredExecutionInput,
  type SandboxSecretDenyInput,
  type SandboxSecretDenyPaths
} from "./cache-paths.js";

export {
  PACKAGE_REGISTRY_HOSTS,
  buildFullNetworkRules,
  buildOfflineNetworkRules
} from "./network-policy.js";

export { buildSeatbeltProfile, escapeSeatbeltPath } from "./profile-generator.js";

export {
  buildBwrapArgv,
  isBwrapAvailable,
  quotePosixShellArg,
  resolveBwrapExecutable
} from "./linux-bwrap.js";

export { buildWindowsSandboxArgv } from "./windows-sandbox.js";
export { isWindowsSandboxSessionReady } from "./windows-sandbox-session.js";
export { resolveSrtWinExecutable } from "./windows-sandbox-library.js";

export {
  getCachedOsSandboxReadiness,
  refreshOsSandboxReadiness,
  setupOsSandbox,
  type OsSandboxHelper,
  type OsSandboxReadiness,
  type OsSandboxSetupOutcome
} from "./os-sandbox-readiness.js";

export {
  applyShellSandboxSettings,
  defaultOsShellSandboxMode,
  getShellSandboxRuntimeConfig,
  resetShellSandboxRuntimeConfig,
  resolveSandboxFloor,
  setShellSandboxRuntimeConfig
} from "./sandbox-runtime-config.js";
export {
  isDarwin,
  isInUserDataArea,
  isLinux,
  isOsSandboxHelperAvailable,
  isOsShellSandboxActive,
  isOsShellSandboxClosed,
  isSandboxExecAvailable,
  isWindows,
  shellSandboxSettingsAreClosed
} from "./sandbox-platform.js";
export {
  prepareShellSandboxForWorkspace,
  resolveShellSpawnPlan
} from "./resolve-shell-spawn-plan.js";
export type { ResolveShellSpawnPlanInput } from "./spawn-plan-common.js";
export { protectSandboxLoopbackPort, protectSandboxLoopbackUrl } from "./network-policy.js";

export {
  agentShellSpawnArgv,
  isCmdShell,
  resolveAgentShellExecutable,
  resolveWindowsAgentShell,
  resetAgentShellExecutableCache,
  wrapAgentShellCommand
} from "./agent-shell-path.js";
