// ── Agent run grants ────────────────────────────────────────────────────────
// An unattended run (schedule, folder) may use exactly the tools its agent's
// `grants` name; everything else asks and waits. The grants live in the
// permission policy per session and end with the scope, so they are applied
// when the run starts and again whenever its scope is opened from disk.
import path from "node:path";
import { isTerminalStatus, isUnattendedStart } from "./run-policy.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { type ParsedPermissionRule } from "../../permissions/permission-rules.js";
import type { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import type { SessionRunOrigin } from "../../sessions/session-run-origin.js";
import type { SkillService } from "../../skills/service.js";

import { findAgentEntry, loadProjectAgents } from "./agent-catalog.js";
import { agentTrustOf } from "./agent-consent.js";
import { allowedFolderPaths } from "./agent-folder-scan.js";
import { setRunReadFolders } from "./agent-run-read-folders.js";

/** What run grants read of their host: the permission policy and where agents are defined. */
export interface GrantsHost {
  permissionPolicy: PermissionPolicyEngine;
  configDir: string;
  workspaceRoot: string;
  isChatMode: boolean;
  skillService?: SkillService;
}

export function isUnattendedTrigger(trigger: SessionRunOrigin["trigger"]): boolean {
  return isUnattendedStart(trigger);
}

/**
 * Replace the allow grants of one session (permission-rule syntax, e.g.
 * `mcp__linear__list_issues`, `Bash(git status:*)`); they apply to that
 * session only and end with it (`disposeSessionScope`). Returns the rules that
 * did not parse.
 */
export function setSessionPermissionGrants(
  ctx: Pick<GrantsHost, "permissionPolicy">,
  sessionId: string,
  rawRules: readonly string[]
): string[] {
  const parsed: ParsedPermissionRule[] = [];
  const rejected: string[] = [];
  for (const raw of rawRules) {
    const rule = parsePermissionRule(raw, "allow", "session");
    if (rule) parsed.push(rule);
    else rejected.push(raw);
  }
  ctx.permissionPolicy.setSessionRules(sessionId, parsed);
  return rejected;
}

export function applyAgentGrants(
  ctx: Pick<GrantsHost, "permissionPolicy">,
  sessionId: string,
  grants: readonly string[]
): void {
  const rejected = setSessionPermissionGrants(ctx, sessionId, grants);
  if (rejected.length > 0) {
    console.warn(`[agents] grants that do not parse were ignored: ${rejected.join("; ")}`);
  }
}

/** The run is over: its chat keeps neither the agent's grants nor its trigger folder. */
export function clearRunPowers(ctx: GrantsHost, sessionId: string): void {
  applyAgentGrants(ctx, sessionId, []);
  setRunReadFolders(ctx, sessionId, []);
}

/**
 * A saved run chat opens again (restart, released while idle, answered from a
 * notification): while the run is still going, hand its scope the agent's
 * current grants. A settled run (or one the ledger does not know) gets none:
 * the user's own turns in that chat, whose history holds what the run fetched,
 * ask like any other chat. An agent that no longer exists leaves the run with none.
 */
export function reapplyRunGrants(
  ctx: GrantsHost,
  sessionId: string,
  record: { origin?: SessionRunOrigin; workspaceRoot?: string },
  run: { status: Parameters<typeof isTerminalStatus>[0] } | undefined
): void {
  const origin = record.origin;
  if (!origin || !isUnattendedTrigger(origin.trigger)) return;
  if (!run || isTerminalStatus(run.status)) {
    clearRunPowers(ctx, sessionId);
    return;
  }
  const root = path.resolve(record.workspaceRoot ?? ctx.workspaceRoot);
  const project = { projectId: "", root };
  const entry = findAgentEntry(loadProjectAgents(ctx, project), origin.agent);
  // A definition awaiting the user's consent grants nothing, not even to a run it started earlier.
  const trust = entry ? agentTrustOf(ctx, project, entry) : undefined;
  const trusted = !trust || trust.state === "trusted";
  applyAgentGrants(ctx, sessionId, trusted ? (entry?.grants ?? []) : []);
  // A folder run opens again from disk: its agent's current folders are granted anew.
  if (origin.trigger === "folder") {
    setRunReadFolders(ctx, sessionId, trusted ? allowedFolderPaths(entry?.triggers) : []);
  }
}
