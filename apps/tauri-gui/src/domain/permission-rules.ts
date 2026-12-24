/**
 * Layered permission rules — IPC `getPermissionRules` (runtime
 * `permissions/permission-settings.ts` `PermissionRulesPayload`) and its
 * writes `addPermissionRule` / `removePermissionRule` (runtime
 * `permission-settings-writer.ts`). The runtime owns parsing, precedence
 * (deny > ask > allow regardless of order), which layers may grant and which
 * the user may edit (`editableLayers`); the client only lists what it reports
 * and mirrors the dead-allow refusal before sending. Tolerant: missing
 * or malformed fields read as empty, rows with an unknown source / decision
 * (newer runtime) are dropped.
 */

import { APPROVAL_MODES, type ApprovalMode } from "./approval-mode.js";
import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";

export type PermissionRuleSource =
  "managed" | "user" | "project" | "local" | "claude-import" | "session";

export type PermissionRuleDecision = "deny" | "ask" | "allow";

/** Display order: the strongest decision first. */
export const PERMISSION_RULE_DECISIONS: ReadonlyArray<PermissionRuleDecision> = [
  "deny",
  "ask",
  "allow"
];

const SOURCES: ReadonlyArray<PermissionRuleSource> = [
  "managed",
  "user",
  "project",
  "local",
  "claude-import",
  "session"
];

export interface PermissionRuleFileView {
  path: string;
  source: PermissionRuleSource;
  exists: boolean;
}

export interface PermissionRuleView {
  raw: string;
  decision: PermissionRuleDecision;
  source: PermissionRuleSource;
  /** A deny / ask rule gone from the project's file that stays in force until removed here. */
  kept?: true;
}

/** A layer the user edits from Settings (runtime `EDITABLE_PERMISSION_LAYERS`). */
export interface PermissionRuleEditableLayer {
  source: PermissionRuleSource;
  path: string;
  /** False when allow rules of this layer are ignored — the runtime refuses to write them. */
  allowHonored: boolean;
}

export type PermissionRuleEditOp = "add" | "remove";

export interface PermissionRulesView {
  files: PermissionRuleFileView[];
  editableLayers: PermissionRuleEditableLayer[];
  rules: PermissionRuleView[];
  ignoredAllowRules: string[];
  defaultMode?: ApprovalMode;
  errors: string[];
}

export const EMPTY_PERMISSION_RULES: PermissionRulesView = {
  files: [],
  editableLayers: [],
  rules: [],
  ignoredAllowRules: [],
  errors: []
};

function readSource(value: unknown): PermissionRuleSource | undefined {
  return SOURCES.find((source) => source === value);
}

function readStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

export function readPermissionRules(value: unknown): PermissionRulesView {
  if (!isRecord(value)) return EMPTY_PERMISSION_RULES;
  const files: PermissionRuleFileView[] = [];
  for (const entry of Array.isArray(value.files) ? value.files : []) {
    if (!isRecord(entry)) continue;
    const source = readSource(entry.source);
    if (typeof entry.path !== "string" || entry.path.length === 0 || !source) continue;
    files.push({ path: entry.path, source, exists: entry.exists === true });
  }
  const editableLayers: PermissionRuleEditableLayer[] = [];
  for (const entry of Array.isArray(value.editableLayers) ? value.editableLayers : []) {
    if (!isRecord(entry)) continue;
    const source = readSource(entry.source);
    if (typeof entry.path !== "string" || entry.path.length === 0 || !source) continue;
    editableLayers.push({ source, path: entry.path, allowHonored: entry.allowHonored === true });
  }
  const rules: PermissionRuleView[] = [];
  for (const entry of Array.isArray(value.rules) ? value.rules : []) {
    if (!isRecord(entry)) continue;
    const source = readSource(entry.source);
    const decision = PERMISSION_RULE_DECISIONS.find((known) => known === entry.decision);
    if (typeof entry.raw !== "string" || entry.raw.length === 0 || !source || !decision) continue;
    rules.push({
      raw: entry.raw,
      decision,
      source,
      ...(entry.kept === true ? { kept: true as const } : {})
    });
  }
  const defaultMode = APPROVAL_MODES.find((mode) => mode === value.defaultMode);
  return {
    files,
    editableLayers,
    rules,
    ignoredAllowRules: readStrings(value.ignoredAllowRules),
    ...(defaultMode ? { defaultMode } : {}),
    errors: readStrings(value.errors)
  };
}

export function permissionRuleSourceLabel(source: PermissionRuleSource): string {
  switch (source) {
    case "managed":
      return uiText("app.domain.permissionRules.source.managed");
    case "user":
      return uiText("app.domain.permissionRules.source.user");
    case "project":
      return uiText("app.domain.permissionRules.source.project");
    case "local":
      return uiText("app.domain.permissionRules.source.local");
    case "claude-import":
      return uiText("app.domain.permissionRules.source.claudeImport");
    case "session":
      return uiText("app.domain.permissionRules.source.session");
  }
}

/** Only managed / user layers may grant (allow rules, default mode). */
export function permissionRuleSourceMayGrant(source: PermissionRuleSource): boolean {
  return source === "managed" || source === "user";
}

export function permissionRuleDecisionLabel(decision: PermissionRuleDecision): string {
  switch (decision) {
    case "deny":
      return uiText("app.domain.permissionRules.decision.deny");
    case "ask":
      return uiText("app.domain.permissionRules.decision.ask");
    case "allow":
      return uiText("app.domain.permissionRules.decision.allow");
  }
}

/**
 * The rule can be removed here: it lives in a layer the user edits, or only this computer still
 * holds it. A rule still in a layer's file that is not edited here is read-only.
 */
export function isPermissionRuleRemovable(
  view: PermissionRulesView,
  rule: PermissionRuleView
): boolean {
  return rule.kept === true || view.editableLayers.some((layer) => layer.source === rule.source);
}

/** Name of an editable layer in the add-rule picker. */
export function permissionRuleLayerEditLabel(source: PermissionRuleSource): string {
  return source === "local"
    ? uiText("app.domain.permissionRules.projectLocal")
    : permissionRuleSourceLabel(source);
}

/** Why a draft cannot be written (an allow rule into a layer whose allows are ignored). */
export function permissionRuleDraftBlockedReason(
  view: PermissionRulesView,
  decision: PermissionRuleDecision,
  layer: PermissionRuleSource
): string | undefined {
  if (decision !== "allow") return undefined;
  const target = view.editableLayers.find((entry) => entry.source === layer);
  if (!target || target.allowHonored) return undefined;
  return uiText("app.domain.permissionRules.allowIgnored", { layer: layerInSentence(layer) });
}

/** A layer's name inside the "allow rules … are ignored" sentence. */
function layerInSentence(source: PermissionRuleSource): string {
  switch (source) {
    case "managed":
      return uiText("app.domain.permissionRules.inSentence.managed");
    case "user":
      return uiText("app.domain.permissionRules.inSentence.user");
    case "project":
      return uiText("app.domain.permissionRules.inSentence.project");
    case "local":
      return uiText("app.domain.permissionRules.inSentence.local");
    case "claude-import":
      return uiText("app.domain.permissionRules.inSentence.claudeImport");
    case "session":
      return uiText("app.domain.permissionRules.inSentence.session");
  }
}
