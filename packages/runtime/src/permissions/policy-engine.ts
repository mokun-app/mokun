import { posix } from "node:path";
import {
  deniedListingPredicate,
  evaluatePermissionRules,
  type ParsedPermissionRule,
  type PermissionCallFacts
} from "./permission-rules.js";
import { trimTrailing } from "../utils/char-trim.js";

/**
 * Static risk of a tool call: low runs, medium asks. Hard denials are not a
 * risk tier — they come from deny rules, plan mode, secret-write guards and
 * the shell safety policy (`ShellSafetyLevel`).
 */
export type RiskTier = "low" | "medium";
export type PolicyDecision = "allow" | "ask" | "deny";
/** Path-remember scope: a write remember covers reads too; a read never covers writes. */
export type PolicyAccess = "read" | "write";

export interface PolicyRule {
  id: string;
  decision: PolicyDecision;
  risk?: RiskTier;
  tool?: string;
  pathPrefix?: string;
  /** Remembered-folder scope; absent = covers both (settings rules). */
  access?: PolicyAccess;
  /** Project a remembered folder was answered in; absent = every project. */
  project?: string;
}

export interface PolicyAction {
  risk: RiskTier;
  tool: string;
  path?: string;
  /** Every path the call reads or writes; a folder rule covers the call only when it covers all of them. */
  paths?: readonly string[];
  /** Read or write intent of a path-bearing call (folder remembers). */
  access?: PolicyAccess;
  /** Command / paths / url of the call, for Claude-syntax rules. */
  facts?: PermissionCallFacts;
  /** Workspace the call runs in — selects that workspace's settings rules. */
  workspaceRoot?: string;
  /** Project the call runs in — rules scoped to another project do not apply. */
  project?: string;
  /** Session the call runs in — selects that session's grants (`setSessionRules`). */
  sessionId?: string;
}

export interface PolicyEvaluation {
  decision: PolicyDecision;
  matchedRuleId?: string;
  reason: string;
  /** The matched rule came from a settings file (`Bash(npm test:*)` …), not a dialog answer. */
  fromSettingsRule?: boolean;
  /**
   * The matched allow is a folder rule (a remembered folder, a settings path
   * pattern) that covered the call's paths, so it answers the path-boundary
   * question. A rule that matched another facet (domain, command, MCP server,
   * the bare tool) says nothing about where the call reads or writes.
   */
  coversPaths?: boolean;
  /** The ask is the session approval mode's alone: with no rule and no risk behind it, accept-edits runs the call. */
  byApprovalMode?: boolean;
}

const DEFAULT_BY_RISK: Record<RiskTier, PolicyDecision> = {
  low: "allow",
  medium: "ask"
};

const PRECEDENCE: Record<PolicyDecision, number> = { deny: 3, ask: 2, allow: 1 };

/** `/a/b` covers `/a/b` and `/a/b/…`, never `/a/bc` and never `/a/b/../c`. */
function pathWithinPrefix(candidate: string, prefix: string): boolean {
  const normalizedPrefix = trimTrailing(posix.normalize(prefix.replace(/\\/g, "/")), "/");
  const normalized = posix.normalize(candidate.replace(/\\/g, "/"));
  return normalized === normalizedPrefix || normalized.startsWith(`${normalizedPrefix}/`);
}

/** Whether an explicit policy rule's scope (risk, tool, folder, project, access) holds this action. */
function explicitRuleApplies(rule: PolicyRule, action: PolicyAction): boolean {
  if (rule.risk !== undefined && rule.risk !== action.risk) return false;
  if (rule.tool !== undefined && rule.tool !== action.tool) return false;
  if (rule.pathPrefix !== undefined) {
    const subjects = action.paths ?? (action.path !== undefined ? [action.path] : []);
    const prefix = rule.pathPrefix;
    const inside = (p: string): boolean => pathWithinPrefix(p, prefix);
    // A write also reaches the folder when its path is a folder above it (a recursive delete).
    const contains = (p: string): boolean => pathWithinPrefix(prefix, p);
    // An allow covers a call only when every path is inside; deny / ask fire on any.
    const covered =
      rule.decision === "allow"
        ? subjects.every(inside)
        : subjects.some((p) => inside(p) || (action.access === "write" && contains(p)));
    if (subjects.length === 0 || !covered) return false;
  }
  if (rule.project !== undefined && rule.project !== action.project) return false;
  // A read remember answers reads; a write remember answers both.
  if (rule.access === "read" && action.access !== "read") return false;
  return true;
}

export class PermissionPolicyEngine {
  /** Settings rules per workspace root (project layers differ per folder). */
  private readonly settingsRules = new Map<string, readonly ParsedPermissionRule[]>();
  /** Allow grants per session id; they join the workspace's settings rules for that session only. */
  private readonly sessionRules = new Map<string, readonly ParsedPermissionRule[]>();
  /** Owner of a bridged `mcp_*` tool (the live MCP bridge), for server-scoped rules. */
  private mcpServerIdOf:
    ((toolName: string, sessionId: string | undefined) => string | undefined) | undefined;

  /** Told which session grant allowed a call (a session-source allow rule won). */
  private sessionGrantObserver: ((sessionId: string, rule: string) => void) | undefined;

  constructor(private readonly rules: PolicyRule[]) {}

  /** One observer per engine; views made by `forProject` share it. */
  setSessionGrantObserver(observer: ((sessionId: string, rule: string) => void) | undefined): void {
    this.sessionGrantObserver = observer;
  }

  /**
   * Add a rule decided at runtime — today "always allow writes under this
   * folder", answered in the permission dialog. Idempotent by id.
   */
  addRule(rule: PolicyRule): void {
    const existing = this.rules.findIndex((entry) => entry.id === rule.id);
    if (existing >= 0) this.rules[existing] = rule;
    else this.rules.push(rule);
  }

  /** Replace one workspace's settings-file rules (`permission-settings.ts`); reloadable. */
  /**
   * This engine as one project sees it: same rules, settings and MCP resolver
   * (live — a rule added later applies), but rules remembered in another
   * project stay out of its calls. With a `sessionId` the view also applies
   * that session's grants.
   */
  forProject(project: string, sessionId?: string): PermissionPolicyEngine {
    const view = Object.create(this) as PermissionPolicyEngine;
    view.evaluate = (action) =>
      PermissionPolicyEngine.prototype.evaluate.call(this, {
        project,
        ...(sessionId !== undefined ? { sessionId } : {}),
        ...action
      });
    return view;
  }

  /**
   * Replace one session's grants. Only allow rules are kept: a grant widens
   * what runs unasked in that session and can never deny or ask, so deny and
   * ask rules of every other layer keep winning (`evaluate` takes the strongest).
   */
  setSessionRules(sessionId: string, rules: readonly ParsedPermissionRule[]): void {
    const grants = rules.filter((rule) => rule.decision === "allow");
    if (grants.length > 0) this.sessionRules.set(sessionId, grants);
    else this.sessionRules.delete(sessionId);
  }

  clearSessionRules(sessionId: string): void {
    this.sessionRules.delete(sessionId);
  }

  setSettingsRules(workspaceRoot: string, rules: readonly ParsedPermissionRule[]): void {
    this.settingsRules.set(workspaceRoot, [...rules]);
  }

  /**
   * Who owns a bridged MCP tool. Bridged names are `mcp_<server>_<tool>` and
   * server ids may contain `_`, so a server-wide ALLOW rule (`mcp__github`)
   * only grants when this resolves the call's server; deny / ask match by
   * prefix either way. The session says whose tool list answers: chats of
   * different projects have different MCP servers.
   */
  setMcpServerIdResolver(
    resolve: ((toolName: string, sessionId: string | undefined) => string | undefined) | undefined
  ): void {
    this.mcpServerIdOf = resolve;
  }

  private workspaceRulesOf(action: PolicyAction): ParsedPermissionRule[] {
    return [
      ...((action.workspaceRoot !== undefined
        ? this.settingsRules.get(action.workspaceRoot)
        : undefined) ?? []),
      ...((action.sessionId !== undefined ? this.sessionRules.get(action.sessionId) : undefined) ??
        [])
    ];
  }

  /**
   * Whether a deny or ask rule scoped to paths applies in this workspace. Such a
   * rule judges workspace tools by path; a shell read cannot be matched against
   * it, so without OS containment the shell read is asked instead.
   */
  guardsPaths(workspaceRoot: string): boolean {
    return (
      this.rules.some((rule) => rule.decision !== "allow" && rule.pathPrefix !== undefined) ||
      (this.settingsRules.get(workspaceRoot) ?? []).some(
        (rule) => rule.decision !== "allow" && rule.pattern?.kind === "path"
      )
    );
  }

  /**
   * Which files of a search or listing result the rules of `decision` keep from
   * the model, or undefined when none applies to this call (`deniedListingPredicate`).
   */
  deniedListing(
    action: PolicyAction,
    decision: "deny" | "ask" = "deny"
  ): ((listedPath: string) => boolean) | undefined {
    if (!action.facts || action.workspaceRoot === undefined) return undefined;
    return deniedListingPredicate(
      this.workspaceRulesOf(action),
      action.facts,
      action.workspaceRoot,
      process.platform,
      decision
    );
  }

  /**
   * Strongest matching rule wins — deny over ask over allow, independent of
   * order — across dialog-remembered rules and settings rules; no match falls
   * back to the risk default.
   */
  evaluate(action: PolicyAction): PolicyEvaluation {
    let best: PolicyEvaluation | undefined;
    let grantUsed: { sessionId: string; rule: string } | undefined;
    for (const rule of this.rules) {
      if (!explicitRuleApplies(rule, action)) continue;
      if (!best || PRECEDENCE[rule.decision] > PRECEDENCE[best.decision]) {
        best = {
          decision: rule.decision,
          matchedRuleId: rule.id,
          reason: `Matched explicit policy rule ${rule.id}`,
          ...(rule.decision === "allow" && rule.pathPrefix !== undefined
            ? { coversPaths: true }
            : {})
        };
      }
    }
    const workspaceRules = this.workspaceRulesOf(action);
    if (action.facts && action.workspaceRoot !== undefined && workspaceRules.length > 0) {
      const mcpServerId =
        action.facts.mcpServerId ??
        (action.facts.toolName.startsWith("mcp_")
          ? this.mcpServerIdOf?.(action.facts.toolName, action.sessionId)
          : undefined);
      const settingsRule = evaluatePermissionRules(
        workspaceRules,
        mcpServerId !== undefined ? { ...action.facts, mcpServerId } : action.facts,
        action.workspaceRoot
      );
      if (
        settingsRule &&
        (!best || PRECEDENCE[settingsRule.decision] > PRECEDENCE[best.decision])
      ) {
        if (
          settingsRule.decision === "allow" &&
          settingsRule.source === "session" &&
          action.sessionId !== undefined
        ) {
          grantUsed = { sessionId: action.sessionId, rule: settingsRule.raw };
        }
        best = {
          decision: settingsRule.decision,
          matchedRuleId: `${settingsRule.source}:${settingsRule.raw}`,
          reason: settingsRule.unverifiable
            ? `${settingsRule.pattern?.kind === "path" ? "Call scope" : "Command"} cannot be checked against ${settingsRule.source} permission rule ${settingsRule.raw}`
            : `Matched ${settingsRule.source} permission rule ${settingsRule.raw}`,
          fromSettingsRule: true,
          ...(settingsRule.decision === "allow" && settingsRule.pattern?.kind === "path"
            ? { coversPaths: true }
            : {})
        };
      }
    }
    if (best) {
      if (grantUsed && best.matchedRuleId === `session:${grantUsed.rule}`) {
        this.sessionGrantObserver?.(grantUsed.sessionId, grantUsed.rule);
      }
      return best;
    }

    return {
      decision: DEFAULT_BY_RISK[action.risk],
      reason: `Default decision for ${action.risk} risk`
    };
  }
}
