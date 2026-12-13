/**
 * Layered permission settings. Mokun's own files use the
 * Claude Code rule syntax; `.claude/settings*.json` are imported read-only.
 *
 *   managed  machine-wide, writable by administrators only (`managedPermissionsPath`)
 *   user     <configDir>/permissions.json
 *   project  <workspace>/.mokun/permissions.json
 *   local    <workspace>/.mokun/permissions.local.json
 *   claude   ~/.claude/settings.json, <workspace>/.claude/settings.json,
 *            <workspace>/.claude/settings.local.json   (permissions only)
 *
 * Shape: `{ "permissions": { "allow": [], "ask": [], "deny": [], "defaultMode": "accept-edits" } }`.
 * Allow rules and the default mode are honored only from user / managed files
 * (`isAllowRuleTrusted`) — a cloned repository cannot grant itself access.
 */

import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { isRecord } from "../utils/unknown-record.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { parseApprovalMode, type ApprovalMode } from "./approval-mode.js";
import {
  isAllowRuleTrusted,
  checkPermissionRule,
  describeRuleRejection,
  type ParsedPermissionRule,
  type PermissionRuleDecision,
  type PermissionRuleSource,
  UNREADABLE_RULE_TOOLS
} from "./permission-rules.js";

export interface PermissionSettingsFile {
  path: string;
  source: PermissionRuleSource;
}

export interface LoadedPermissionSettings {
  rules: ParsedPermissionRule[];
  /** Allow rules found in untrusted layers and ignored (shown in diagnostics). */
  ignoredAllowRules: string[];
  defaultMode?: ApprovalMode;
  errors: string[];
  files: PermissionSettingsFile[];
}

/**
 * The administrator's policy file: macOS `/Library/Application Support`, Windows
 * `%ProgramFiles%` (not `%ProgramData%`, where any user may create the folder),
 * Linux `/etc`. A path users can write would let anyone ship "managed" allow rules.
 */
export function managedPermissionsPath(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): string {
  if (platform === "win32") {
    return path.win32.join(
      env.ProgramFiles || "C:\\Program Files",
      "Mokun",
      "managed-permissions.json"
    );
  }
  if (platform === "darwin") return "/Library/Application Support/Mokun/managed-permissions.json";
  return "/etc/mokun/managed-permissions.json";
}

export function permissionSettingsFiles(input: {
  configDir: string;
  workspaceRoot: string;
  managedPath?: string;
  homeDir?: string;
}): PermissionSettingsFile[] {
  const home = input.homeDir ?? os.homedir();
  return [
    { path: input.managedPath ?? managedPermissionsPath(), source: "managed" },
    { path: path.join(input.configDir, "permissions.json"), source: "user" },
    { path: path.join(input.workspaceRoot, ".mokun", "permissions.json"), source: "project" },
    { path: path.join(input.workspaceRoot, ".mokun", "permissions.local.json"), source: "local" },
    { path: path.join(home, ".claude", "settings.json"), source: "claude-import" },
    { path: path.join(input.workspaceRoot, ".claude", "settings.json"), source: "claude-import" },
    {
      path: path.join(input.workspaceRoot, ".claude", "settings.local.json"),
      source: "claude-import"
    }
  ];
}

/** Claude Code `defaultMode` names → Mokun approval modes. */
function mapMode(value: unknown): ApprovalMode | undefined {
  if (value === "default") return "ask";
  if (value === "acceptEdits") return "accept-edits";
  if (value === "bypassPermissions") return "full-auto";
  return parseApprovalMode(value);
}

/**
 * What an unreadable restriction costs: its content is unknown, so shell,
 * file-edit and network calls ask (managed policy refuses) until the file is
 * fixed. A rule that named an MCP server (`mcp__…`) also covers every MCP tool.
 * The load error says which file and why.
 */
function failClosedRules(file: PermissionSettingsFile, raw?: string): ParsedPermissionRule[] {
  const base = {
    raw: `unreadable permission settings: ${file.path}`,
    decision: file.source === "managed" ? ("deny" as const) : ("ask" as const),
    source: file.source,
    failClosed: true
  };
  const rules: ParsedPermissionRule[] = [
    { ...base, tools: [...UNREADABLE_RULE_TOOLS], editFamily: true }
  ];
  if (raw?.trim().toLowerCase().startsWith("mcp__")) {
    rules.push({ ...base, tools: [], mcpPrefix: "mcp_" });
  }
  return rules;
}

/**
 * The `permissions` object of a parsed file. A shape that cannot carry rules
 * (top-level non-object, non-object `permissions`, `deny` / `ask` beside no
 * wrapper) is reported and fails closed rather than reading as "no rules".
 * A file without `permissions` (an imported settings file) is simply empty.
 */
function permissionsBlock(
  parsed: unknown,
  file: PermissionSettingsFile,
  errors: string[],
  rules: ParsedPermissionRule[]
): Record<string, unknown> | undefined {
  const tail = "; shell, edit and network calls need approval until it is fixed";
  if (!isRecord(parsed)) {
    errors.push(`${file.path}: top level must be a JSON object${tail}`);
    if (file.source === "managed") rules.push(...failClosedRules(file));
    return undefined;
  }
  if (!("permissions" in parsed)) {
    if ("deny" in parsed || "ask" in parsed) {
      errors.push(`${file.path}: "deny" / "ask" belong inside "permissions"${tail}`);
      rules.push(...failClosedRules(file));
    }
    return undefined;
  }
  if (!isRecord(parsed.permissions)) {
    errors.push(`${file.path}: "permissions" must be an object${tail}`);
    rules.push(...failClosedRules(file));
    return undefined;
  }
  return parsed.permissions;
}

export function loadPermissionSettings(input: {
  configDir: string;
  workspaceRoot: string;
  managedPath?: string;
  homeDir?: string;
}): LoadedPermissionSettings {
  const files = permissionSettingsFiles(input);
  const rules: ParsedPermissionRule[] = [];
  const ignoredAllowRules: string[] = [];
  const errors: string[] = [];
  // Managed policy is the organization's: a user file never overrides its mode.
  let managedMode: ApprovalMode | undefined;
  let userMode: ApprovalMode | undefined;
  for (const file of files) {
    if (!existsSync(file.path)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file.path, "utf8"));
    } catch (error) {
      errors.push(
        `${file.path}: ${unknownErrorMessage(error)}; shell, edit and network calls need approval until it is fixed`
      );
      rules.push(...failClosedRules(file));
      continue;
    }
    const permissions = permissionsBlock(parsed, file, errors, rules);
    if (!permissions) continue;
    for (const decision of ["deny", "ask", "allow"] as PermissionRuleDecision[]) {
      const list = permissions[decision];
      if (list !== undefined && !Array.isArray(list) && decision !== "allow") {
        errors.push(`${file.path}: "${decision}" must be a list of rules`);
        rules.push(...failClosedRules(file));
      }
      if (!Array.isArray(list)) continue;
      for (const raw of list) {
        if (typeof raw !== "string") {
          if (decision !== "allow") {
            errors.push(`${file.path}: ${decision} entry is not a string`);
            rules.push(...failClosedRules(file));
          }
          continue;
        }
        if (decision === "allow" && !isAllowRuleTrusted(file.source)) {
          ignoredAllowRules.push(`${raw} (${file.path})`);
          continue;
        }
        const rule = checkPermissionRule(raw, decision, file.source);
        if (typeof rule !== "string") rules.push(rule);
        else {
          errors.push(`${file.path}: ${describeRuleRejection(rule, raw)}`);
          if (decision !== "allow") rules.push(...failClosedRules(file, raw));
        }
      }
    }
    if (file.source === "managed") {
      managedMode = mapMode(permissions.defaultMode) ?? managedMode;
    } else if (isAllowRuleTrusted(file.source)) {
      userMode = mapMode(permissions.defaultMode) ?? userMode;
    }
  }
  const defaultMode = managedMode ?? userMode;
  return { rules, ignoredAllowRules, ...(defaultMode ? { defaultMode } : {}), errors, files };
}

/**
 * Layers the user edits from Settings (`permission-settings-writer.ts`): their
 * own file and the workspace's personal `.local` file. Managed policy, the
 * shared project file and imported `.claude/` files stay read-only.
 */
export const EDITABLE_PERMISSION_LAYERS = ["user", "local"] as const;
export type EditablePermissionLayer = (typeof EDITABLE_PERMISSION_LAYERS)[number];

export interface EditablePermissionLayerInfo {
  source: EditablePermissionLayer;
  path: string;
  /** False when allow rules of this layer are ignored (`isAllowRuleTrusted`). */
  allowHonored: boolean;
}

/** What a client's rules view shows (IPC `getPermissionRules`). */
export interface PermissionRulesPayload {
  files: Array<PermissionSettingsFile & { exists: boolean }>;
  editableLayers: EditablePermissionLayerInfo[];
  rules: Array<{ raw: string; decision: PermissionRuleDecision; source: PermissionRuleSource }>;
  ignoredAllowRules: string[];
  defaultMode?: ApprovalMode;
  errors: string[];
}

export function describePermissionSettings(
  loaded: LoadedPermissionSettings
): PermissionRulesPayload {
  return {
    files: loaded.files.map((file) => ({ ...file, exists: existsSync(file.path) })),
    editableLayers: loaded.files.flatMap((file) =>
      (EDITABLE_PERMISSION_LAYERS as readonly string[]).includes(file.source)
        ? [
            {
              source: file.source as EditablePermissionLayer,
              path: file.path,
              allowHonored: isAllowRuleTrusted(file.source)
            }
          ]
        : []
    ),
    rules: loaded.rules
      .filter((rule) => !rule.failClosed)
      .map(({ raw, decision, source }) => ({ raw, decision, source })),
    ignoredAllowRules: loaded.ignoredAllowRules,
    ...(loaded.defaultMode ? { defaultMode: loaded.defaultMode } : {}),
    errors: loaded.errors
  };
}

/**
 * The deny / ask rules a workspace has loaded in this process. A settings file
 * is hot-reloaded, so a command that rewrites it could drop a restriction and
 * use the gap on the next call. A reload may add or tighten rules, never lose
 * one: a held rule leaves only through {@link release} (the user removing it in
 * Mokun's own editor) or a runtime restart. Managed policy and fail-closed
 * placeholders are not held; the organization's file may legitimately shrink and
 * a fixed file must stop asking.
 */
export class PermissionRuleFloor {
  private readonly held = new Map<string, Map<string, ParsedPermissionRule>>();

  private static key(rule: Pick<ParsedPermissionRule, "decision" | "raw" | "source">): string {
    return `${rule.decision}\u0000${rule.source}\u0000${rule.raw.trim()}`;
  }

  /** The freshly loaded rules plus every held restriction the files no longer carry. */
  apply(workspaceRoot: string, loaded: readonly ParsedPermissionRule[]): ParsedPermissionRule[] {
    let held = this.held.get(workspaceRoot);
    if (!held) this.held.set(workspaceRoot, (held = new Map<string, ParsedPermissionRule>()));
    const present = new Set<string>();
    for (const rule of loaded) {
      const key = PermissionRuleFloor.key(rule);
      present.add(key);
      if (rule.decision !== "allow" && rule.source !== "managed" && !rule.failClosed) {
        held.set(key, rule);
      }
    }
    return [...loaded, ...[...held].filter(([key]) => !present.has(key)).map(([, rule]) => rule)];
  }

  /** The user removed this rule through Mokun's editor: stop holding it, in every workspace. */
  release(rule: { decision: string; raw: string; source: string }): void {
    const key = PermissionRuleFloor.key(
      rule as Pick<ParsedPermissionRule, "decision" | "raw" | "source">
    );
    for (const held of this.held.values()) held.delete(key);
  }
}
