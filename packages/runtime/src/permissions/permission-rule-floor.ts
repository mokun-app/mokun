/**
 * The deny / ask rules in force for a workspace beyond what its files say now.
 * A settings file is hot-reloaded and a repository's shared files are writable
 * by shell commands, so a rewrite could drop a restriction. A reload may add or
 * tighten rules, never lose one: a held rule leaves only through
 * {@link PermissionRuleFloor.release} (the user removing it in Mokun).
 *
 * Every restriction is held for the process. Those of the repository's shared
 * files are also remembered per project in Mokun's config folder, which the
 * shell cannot write, so they outlast a restart. Files only the user writes are
 * not remembered: editing them by hand stays a way to lift a rule. Managed
 * policy and fail-closed placeholders are never held; the organization's file
 * may legitimately shrink and a fixed file must stop asking.
 */

import path from "node:path";

import {
  readTrustStoreFile,
  workspaceTrustKey,
  writeTrustStoreFile
} from "../mcp/project-trust.js";
import { linkedWorktreeCommonDir } from "../tools/shell-sandbox/git-protected-paths.js";
import { canonicalizeSandboxPath } from "../tools/shell-sandbox/sandbox-canonical-path.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { checkPermissionRule, type ParsedPermissionRule } from "./permission-rules.js";

const MEMORY_FILE = "project-permission-rules-accepted.json";

export interface PermissionRuleLocation {
  configDir: string;
  workspaceRoot: string;
}

type RuleRef = Pick<ParsedPermissionRule, "decision" | "raw" | "source">;
type RememberedRules = Record<string, RuleRef[]>;

function ruleKey(rule: RuleRef): string {
  return `${rule.decision}\u0000${rule.source}\u0000${rule.raw.trim()}`;
}

/**
 * The workspace's own key and, for a linked git worktree, the repository's
 * last: new rules are remembered there, and both are read.
 */
function projectKeys(workspaceRoot: string): string[] {
  const root = canonicalizeSandboxPath(workspaceRoot);
  const gitDir = linkedWorktreeCommonDir(root);
  const keys = [workspaceTrustKey(root)];
  if (gitDir && path.basename(gitDir) === ".git") {
    keys.push(workspaceTrustKey(path.dirname(gitDir)));
  }
  return keys;
}

function readMemory(configDir: string): RememberedRules {
  return readTrustStoreFile<RememberedRules>(configDir, MEMORY_FILE, () => ({}));
}

function writeMemory(configDir: string, memory: RememberedRules): void {
  try {
    writeTrustStoreFile(configDir, MEMORY_FILE, memory);
  } catch (error) {
    // The rules stay held by this process.
    noteSuppressedError("permission-rule-floor.writeMemory", error, "best-effort");
  }
}

function remember(configDir: string, key: string, rules: readonly ParsedPermissionRule[]): void {
  const memory = readMemory(configDir);
  const known = new Set((memory[key] ?? []).map(ruleKey));
  const added = rules.filter((rule) => !known.has(ruleKey(rule)));
  if (added.length === 0) return;
  const refs = added.map(({ decision, raw, source }) => ({ decision, raw, source }));
  writeMemory(configDir, { ...memory, [key]: [...(memory[key] ?? []), ...refs] });
}

function forget(configDir: string, key: string, rule: RuleRef): void {
  const memory = readMemory(configDir);
  const kept = (memory[key] ?? []).filter((ref) => ruleKey(ref) !== ruleKey(rule));
  if (kept.length === (memory[key] ?? []).length) return;
  writeMemory(configDir, { ...memory, [key]: kept });
}

function recall(configDir: string, keys: readonly string[]): ParsedPermissionRule[] {
  const memory = readMemory(configDir);
  return keys
    .flatMap((key) => memory[key] ?? [])
    .flatMap((ref) => {
      const rule = checkPermissionRule(ref.raw, ref.decision, ref.source);
      return typeof rule === "string" ? [] : [{ ...rule, shared: true as const }];
    });
}

export class PermissionRuleFloor {
  private readonly held = new Map<string, Map<string, ParsedPermissionRule>>();

  /** The freshly loaded rules plus every held or remembered restriction absent from the files, marked `kept`. */
  apply(
    location: PermissionRuleLocation,
    loaded: readonly ParsedPermissionRule[]
  ): ParsedPermissionRule[] {
    let held = this.held.get(location.workspaceRoot);
    if (!held)
      this.held.set(location.workspaceRoot, (held = new Map<string, ParsedPermissionRule>()));
    const restrictions = loaded.filter(
      (rule) => rule.decision !== "allow" && rule.source !== "managed" && !rule.failClosed
    );
    for (const rule of restrictions) held.set(ruleKey(rule), rule);

    const keys = projectKeys(location.workspaceRoot);
    remember(
      location.configDir,
      keys[keys.length - 1]!,
      restrictions.filter((rule) => rule.shared)
    );

    const present = new Set(loaded.map(ruleKey));
    const inForce = new Map(recall(location.configDir, keys).map((rule) => [ruleKey(rule), rule]));
    for (const [key, rule] of held) inForce.set(key, rule);
    const kept = [...inForce]
      .filter(([key]) => !present.has(key))
      .map(([, rule]) => ({ ...rule, kept: true as const }));
    return [...loaded, ...kept];
  }

  /**
   * The user removed this rule in Mokun. A rule of their own layers stops being
   * held in every workspace; a repository's rule only in this project.
   */
  release(
    location: PermissionRuleLocation,
    rule: { decision: string; raw: string; source: string }
  ): void {
    const ref = rule as RuleRef;
    const keys = projectKeys(location.workspaceRoot);
    const everywhere = ref.source === "user" || ref.source === "local";
    for (const [root, held] of this.held) {
      if (everywhere || projectKeys(root).some((key) => keys.includes(key))) {
        held.delete(ruleKey(ref));
      }
    }
    for (const key of keys) forget(location.configDir, key, ref);
  }
}
