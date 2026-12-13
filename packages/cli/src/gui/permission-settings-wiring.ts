/**
 * Keeps each workspace's settings-file permission rules loaded into the shared
 * engine. Re-reads only when one of the layered files
 * changed (mtime signature), so the per-call check stays a stat sweep. A reload
 * never drops a deny / ask rule the process already holds (`PermissionRuleFloor`).
 */

import { statSync } from "node:fs";

import {
  describePermissionSettings,
  editPermissionSettingsRule,
  loadPermissionSettings,
  noteSuppressedError,
  parsePermissionRule,
  PermissionRuleFloor,
  permissionSettingsFiles,
  type IpcServerDeps,
  type LoadedPermissionSettings,
  mcpBaselineRules,
  type ParsedPermissionRule,
  unknownErrorMessage
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";

const signatures = new Map<string, string>();
const ruleFloor = new PermissionRuleFloor();
const loadedByRoot = new Map<string, LoadedPermissionSettings>();
/** Rules of this process's invocation (`mokun exec --allowed-tools …`), source `session`. */
let sessionRules: readonly ParsedPermissionRule[] = [];

export function setSessionPermissionRules(rules: readonly ParsedPermissionRule[]): void {
  sessionRules = [...rules];
  signatures.clear();
}

/**
 * Replace the allow grants of one session (permission-rule syntax, e.g.
 * `mcp__linear__list_issues`, `Bash(git status:*)`); they apply to that
 * session only and end with it (`disposeSessionScope`). Returns the rules that
 * did not parse.
 */
export function setSessionPermissionGrants(
  ctx: Pick<GuiRuntimeContext, "permissionPolicy">,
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
  ctx.permissionPolicy.setSessionRules(sessionId, [...parsed, ...mcpBaselineRules(rawRules)]);
  return rejected;
}

export function clearSessionPermissionGrants(
  ctx: Pick<GuiRuntimeContext, "permissionPolicy">,
  sessionId: string
): void {
  ctx.permissionPolicy.clearSessionRules(sessionId);
}

function signatureOf(configDir: string, workspaceRoot: string): string {
  return permissionSettingsFiles({ configDir, workspaceRoot })
    .map((file) => {
      try {
        return `${file.path}:${statSync(file.path).mtimeMs}`;
      } catch (error) {
        noteSuppressedError("permission-settings-wiring.signature", error, "probe");
        return `${file.path}:-`;
      }
    })
    .join("|");
}

export function ensurePermissionSettings(
  ctx: Pick<GuiRuntimeContext, "configDir" | "permissionPolicy">,
  workspaceRoot: string
): LoadedPermissionSettings | undefined {
  if (!workspaceRoot) return undefined;
  const signature = signatureOf(ctx.configDir, workspaceRoot);
  if (signatures.get(workspaceRoot) === signature) return loadedByRoot.get(workspaceRoot);
  const read = loadPermissionSettings({ configDir: ctx.configDir, workspaceRoot });
  const loaded = { ...read, rules: ruleFloor.apply(workspaceRoot, read.rules) };
  ctx.permissionPolicy.setSettingsRules(workspaceRoot, [...loaded.rules, ...sessionRules]);
  signatures.set(workspaceRoot, signature);
  loadedByRoot.set(workspaceRoot, loaded);
  for (const error of loaded.errors) console.warn(`[permissions] ${error}`);
  if (loaded.ignoredAllowRules.length > 0) {
    console.warn(
      `[permissions] ignored ${loaded.ignoredAllowRules.length} allow rule(s) from project/imported files — only user or managed settings may grant: ${loaded.ignoredAllowRules.join("; ")}`
    );
  }
  return loaded;
}

/**
 * "Always allow" from the permission dialog for a rule the runtime offered
 * (`PermissionAskPrompt.rememberRule`, e.g. `browser(domain:example.com)`):
 * an allow rule in the user's own settings, listed and removable in Settings.
 * A failed write (a hand-broken settings file) leaves this one call allowed.
 */
export function rememberUserAllowRule(
  ctx: Pick<GuiRuntimeContext, "configDir" | "workspaceRoot">,
  rule: string
): void {
  try {
    editPermissionSettingsRule(
      { configDir: ctx.configDir, workspaceRoot: ctx.workspaceRoot },
      { op: "add", layer: "user", decision: "allow", rule }
    );
    signatures.clear();
  } catch (error) {
    console.warn(`[permissions] could not remember ${rule}: ${unknownErrorMessage(error)}`);
  }
}

/**
 * Settings › permission rules over IPC: the layered view, and add / remove in
 * a layer the user owns. An edit drops every cached signature — the user file
 * applies to every workspace — so the engine reloads before the view returns.
 */
export function permissionRulesIpcDeps(
  ctx: Pick<GuiRuntimeContext, "configDir" | "permissionPolicy" | "workspaceRoot">
): Pick<IpcServerDeps, "getPermissionRules" | "editPermissionRule"> {
  const describe = () =>
    describePermissionSettings(
      ensurePermissionSettings(ctx, ctx.workspaceRoot) ??
        loadPermissionSettings({ configDir: ctx.configDir, workspaceRoot: ctx.workspaceRoot })
    );
  return {
    getPermissionRules: describe,
    editPermissionRule: (edit) => {
      editPermissionSettingsRule(
        { configDir: ctx.configDir, workspaceRoot: ctx.workspaceRoot },
        edit
      );
      if (edit.op === "remove") {
        ruleFloor.release({ decision: edit.decision, raw: edit.rule, source: edit.layer });
      }
      signatures.clear();
      return describe();
    }
  };
}
