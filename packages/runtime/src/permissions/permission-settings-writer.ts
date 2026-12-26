/**
 * The one writer of permission settings files: Settings adds or removes a rule
 * in a layer the user owns (`EDITABLE_PERMISSION_LAYERS` — their own file and
 * the workspace's personal `.local` file). Managed policy, the shared project
 * file and imported `.claude/` files are never written.
 *
 * Every rule goes through the rule parser before it is written; an allow rule
 * for a layer whose allows are ignored (`isAllowRuleTrusted`) is refused with
 * the reason rather than written as a dead rule. Other keys of the file are
 * kept; the write is atomic. The engine reloads on the changed mtime
 * (`ensurePermissionSettings`), the host may also invalidate explicitly.
 */

import { existsSync, readFileSync } from "node:fs";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { isAllowRuleTrusted, type PermissionRuleDecision } from "./permission-rules.js";
import { checkPermissionRule, describeRuleRejection } from "./permission-rule-parse.js";
import {
  EDITABLE_PERMISSION_LAYERS,
  permissionSettingsFiles,
  type EditablePermissionLayer
} from "./permission-settings.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export type PermissionRuleEditOp = "add" | "remove";

export interface PermissionRuleEdit {
  op: PermissionRuleEditOp;
  layer: string;
  decision: string;
  rule: string;
}

const DECISIONS: readonly PermissionRuleDecision[] = ["allow", "ask", "deny"];

export function isEditablePermissionLayer(value: unknown): value is EditablePermissionLayer {
  return (
    typeof value === "string" && (EDITABLE_PERMISSION_LAYERS as readonly string[]).includes(value)
  );
}

function readSettingsObject(filePath: string): Record<string, unknown> {
  if (!existsSync(filePath)) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(
      `${filePath} is not valid JSON (${unknownErrorMessage(error, "parse error")}) — fix it by hand before editing rules here`,
      { cause: error }
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${filePath} must contain a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

/**
 * Apply one edit. Returns whether the file changed (adding a present rule or
 * removing an absent one is a no-op). Throws a user-facing message when the
 * edit is refused.
 */
export function editPermissionSettingsRule(
  location: { configDir: string; workspaceRoot: string; homeDir?: string; managedPath?: string },
  edit: PermissionRuleEdit
): { changed: boolean; path: string } {
  if (!isEditablePermissionLayer(edit.layer)) {
    throw new Error(
      `Permission rules can be edited only in your user settings or the project-local file, not "${edit.layer}"`
    );
  }
  if (!(DECISIONS as readonly string[]).includes(edit.decision)) {
    throw new Error(`Permission rule kind must be allow, ask or deny, not "${edit.decision}"`);
  }
  const decision = edit.decision as PermissionRuleDecision;
  const raw = edit.rule.trim();
  if (!raw) throw new Error("Permission rule is empty");
  const file = permissionSettingsFiles(location).find((entry) => entry.source === edit.layer);
  if (!file) throw new Error(`No settings file for layer "${edit.layer}"`);

  if (edit.op === "add") {
    if (decision === "allow" && !isAllowRuleTrusted(edit.layer)) {
      throw new Error(
        "Allow rules in the project-local file are ignored — a workspace cannot grant itself access. Add the allow rule to your user settings instead."
      );
    }
    const checked = checkPermissionRule(raw, decision, edit.layer);
    if (checked === "public-suffix") throw new Error(describeRuleRejection(checked, raw));
    if (typeof checked === "string") {
      throw new Error(
        `Not a valid permission rule: ${JSON.stringify(raw)} (examples: Bash(npm test:*), Read(./secrets/**), mcp__github)`
      );
    }
  }

  const settings = readSettingsObject(file.path);
  const permissionsValue = settings.permissions;
  if (
    permissionsValue !== undefined &&
    (!permissionsValue || typeof permissionsValue !== "object" || Array.isArray(permissionsValue))
  ) {
    throw new Error(`${file.path}: "permissions" must be an object`);
  }
  const permissions = { ...((permissionsValue as Record<string, unknown> | undefined) ?? {}) };
  const current = Array.isArray(permissions[decision]) ? (permissions[decision] as unknown[]) : [];
  const present = current.some((entry) => typeof entry === "string" && entry.trim() === raw);

  let next: unknown[];
  if (edit.op === "add") {
    if (present) return { changed: false, path: file.path };
    next = [...current, raw];
  } else {
    if (!present) return { changed: false, path: file.path };
    next = current.filter((entry) => !(typeof entry === "string" && entry.trim() === raw));
  }
  permissions[decision] = next;
  writeFileAtomic(file.path, `${JSON.stringify({ ...settings, permissions }, null, 2)}\n`);
  return { changed: true, path: file.path };
}
