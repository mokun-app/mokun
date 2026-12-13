import {
  getShellSandboxRuntimeConfig,
  prepareShellSandboxForWorkspace,
  setupOsSandbox,
  type OsSandboxReadiness
} from "../../tools/shell-sandbox/index.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { OsSandboxStatus } from "../protocol.js";

function toOsSandboxStatus(readiness: OsSandboxReadiness): OsSandboxStatus {
  const mode = getShellSandboxRuntimeConfig().mode;
  return {
    platform: readiness.platform,
    helper: readiness.helper,
    helperPath: readiness.helperPath,
    mode,
    required: mode === "require",
    ready: readiness.ready,
    ...(readiness.reason ? { reason: readiness.reason } : {}),
    ...(readiness.remediation ? { remediation: readiness.remediation } : {}),
    canSetUp: readiness.canInstall,
    ...(readiness.loopbackClosed ? { loopbackClosed: true } : {}),
    checkedAt: readiness.checkedAt
  };
}

export async function getOsSandboxStatus(deps: IpcServerDeps, params: unknown) {
  const recheck = (params as { recheck?: boolean } | undefined)?.recheck === true;
  const readiness = await prepareShellSandboxForWorkspace(deps.workspaceRoot, { recheck });
  return toOsSandboxStatus(readiness);
}

export async function setupOsSandboxAction(deps: IpcServerDeps) {
  const outcome = await setupOsSandbox();
  // Start this process's session now that the machine may be ready.
  const readiness = await prepareShellSandboxForWorkspace(deps.workspaceRoot);
  return {
    status: toOsSandboxStatus(readiness),
    cancelled: outcome.cancelled,
    ...(outcome.error ? { error: outcome.error } : {})
  };
}

export function getProjectHooks(deps: IpcServerDeps) {
  if (!deps.getProjectHooks) throw new Error("Project hooks are not available in this runtime");
  return deps.getProjectHooks();
}

export async function updateProjectHooks(deps: IpcServerDeps, params: unknown) {
  const { json } = params as { json: string };
  if (!deps.updateProjectHooks) throw new Error("Project hooks are not available in this runtime");
  return await deps.updateProjectHooks(json);
}

export function getPermissionRules(deps: IpcServerDeps) {
  if (!deps.getPermissionRules) {
    throw new Error("Permission rules are not available in this runtime");
  }
  return deps.getPermissionRules();
}

export function editPermissionRule(deps: IpcServerDeps, method: string, params: unknown) {
  const input = params as { layer: string; decision: "allow" | "ask" | "deny"; rule: string };
  if (!deps.editPermissionRule) {
    throw new Error("Permission rules are not editable in this runtime");
  }
  return deps.editPermissionRule({
    op: method === "addPermissionRule" ? "add" : "remove",
    layer: input.layer,
    decision: input.decision,
    rule: input.rule
  });
}

export async function trustImportedHooks(deps: IpcServerDeps, params: unknown) {
  const hooksHash = (params as { hooksHash?: unknown } | undefined)?.hooksHash;
  if (typeof hooksHash !== "string" || !hooksHash) {
    throw new Error("trustImportedHooks requires hooksHash");
  }
  if (!deps.trustImportedHooks) throw new Error("Project hooks are not available in this runtime");
  return await deps.trustImportedHooks(hooksHash);
}

export function listSkillHookTrust(deps: IpcServerDeps) {
  if (!deps.listSkillHookTrust) throw new Error("Skill hooks are not available in this runtime");
  return deps.listSkillHookTrust();
}

export function revokeSkillHookTrust(deps: IpcServerDeps, params: unknown) {
  const { skillId } = (params ?? {}) as { skillId?: unknown };
  if (typeof skillId !== "string" || !skillId.trim()) {
    throw new Error("revokeSkillHookTrust requires a skillId");
  }
  if (!deps.revokeSkillHookTrust) throw new Error("Skill hooks are not available in this runtime");
  return deps.revokeSkillHookTrust(skillId);
}
