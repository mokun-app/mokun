/** What Shell & security asks of the runtime, already addressed to the page's level (`app/shell-security-ports.ts`). */

import type {
  PermissionRuleDecision,
  PermissionRuleEditOp,
  PermissionRuleSource,
  PermissionRulesView
} from "../../domain/permission-rules.js";
import type { ProjectHooksPayload } from "../../domain/project-hooks.js";
import type { OsSandboxStatusView, SkillHookApprovalView } from "../../domain/settings-extras.js";
import type { ProjectShellOverrides } from "../../domain/shell-security.js";
import type { StandingGrant, StandingGrants } from "../../domain/standing-grants.js";
import type { SettingsRecordPort } from "./save-settings-patch.js";

export interface OsSandboxStatusActions {
  /** `recheck` measures again after the user changed the machine. */
  load: (recheck?: boolean) => Promise<OsSandboxStatusView | null>;
  setUp: () => Promise<{ status: OsSandboxStatusView | null; cancelled: boolean; error?: string }>;
}

export interface StandingGrantsActions {
  load: () => Promise<StandingGrants>;
  /** Takes the entries back and answers with the list that is left. */
  revoke: (grants: readonly StandingGrant[]) => Promise<StandingGrants>;
  allowCommands: (prefixes: readonly string[]) => Promise<void>;
}

export interface PermissionRulesActions {
  load: () => Promise<PermissionRulesView>;
  /** Resolves to the refreshed view; rejects with the runtime's refusal. */
  edit: (
    op: PermissionRuleEditOp,
    layer: PermissionRuleSource,
    decision: PermissionRuleDecision,
    rule: string
  ) => Promise<PermissionRulesView>;
}

export interface ProjectHooksActions {
  load: () => Promise<ProjectHooksPayload>;
  save: (json: string) => Promise<ProjectHooksPayload>;
  /** Approve the imported Claude hooks exactly as shown; rejects when they changed since. */
  trustImported: (hooksHash: string) => Promise<ProjectHooksPayload>;
  loadSkillApprovals: () => Promise<SkillHookApprovalView[]>;
  revokeSkillApproval: (skillId: string) => Promise<boolean>;
}

export interface ShellSecurityPort {
  settings: SettingsRecordPort;
  sandbox: OsSandboxStatusActions;
  /** The projects that decide a shell switch themselves; asked for by the app's page only. */
  loadOverrides: () => Promise<ProjectShellOverrides[]>;
  grants: StandingGrantsActions;
  rules: PermissionRulesActions;
  hooks: ProjectHooksActions;
}

/** Which switches the open project decides itself, and the way back. */
export interface OwnSwitches {
  keys: ReadonlySet<string>;
  followApp: (key: string) => Promise<void>;
}
