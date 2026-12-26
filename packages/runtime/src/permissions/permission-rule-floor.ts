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
 * not remembered: editing them by hand stays a way to lift a rule. A removal is
 * recorded there too, so every runtime sharing the folder lets the rule go. Managed
 * policy and fail-closed placeholders are never held; the organization's file
 * may legitimately shrink and a fixed file must stop asking.
 */

import path from "node:path";

import {
  readTrustStoreFile,
  workspaceTrustKey,
  writeTrustStoreFile
} from "../utils/trust-store-file.js";
import { linkedWorktreeCommonDir } from "../sandbox/git-protected-paths.js";
import { canonicalizeSandboxPath } from "../workspace/sandbox-canonical-path.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { checkPermissionRule } from "./permission-rule-parse.js";
import { type ParsedPermissionRule } from "./permission-rules.js";

const MEMORY_FILE = "project-permission-rules-accepted.json";
/** The record's entry for the user's own file, which every project reads; no project key has this shape. */
const USER_KEY = "user";

export interface PermissionRuleLocation {
  configDir: string;
  workspaceRoot: string;
}

type RuleRef = Pick<ParsedPermissionRule, "decision" | "raw" | "source">;
/** `removed`: the user lifted the rule in Mokun; a file that carries it again clears the mark. */
type RecordedRule = RuleRef & { removed?: true };
type RememberedRules = Record<string, RecordedRule[]>;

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

/** The record a runtime watches to learn of another runtime's removals. */
export function permissionRuleMemoryPath(configDir: string): string {
  return path.join(configDir, MEMORY_FILE);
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

/**
 * Note the restrictions the files carry: a removal mark on one of them ends,
 * and those of the repository's shared files are remembered under the last key.
 */
function remember(
  configDir: string,
  keys: readonly string[],
  restrictions: readonly ParsedPermissionRule[]
): RememberedRules {
  const memory = readMemory(configDir);
  const present = new Set(restrictions.map(ruleKey));
  let changed = false;
  for (const key of [USER_KEY, ...keys]) {
    const entries = memory[key] ?? [];
    const standing = entries.filter((ref) => !(ref.removed && present.has(ruleKey(ref))));
    if (standing.length === entries.length) continue;
    memory[key] = standing;
    changed = true;
  }
  const target = keys[keys.length - 1]!;
  const known = new Set((memory[target] ?? []).map(ruleKey));
  const added = restrictions
    .filter((rule) => rule.shared && !known.has(ruleKey(rule)))
    .map(({ decision, raw, source }) => ({ decision, raw, source }));
  if (added.length > 0) memory[target] = [...(memory[target] ?? []), ...added];
  if (changed || added.length > 0) writeMemory(configDir, memory);
  return memory;
}

function markRemoved(configDir: string, keys: readonly string[], rule: RuleRef): void {
  const memory = readMemory(configDir);
  const { decision, raw, source } = rule;
  for (const key of keys) {
    const others = (memory[key] ?? []).filter((ref) => ruleKey(ref) !== ruleKey(rule));
    memory[key] = [...others, { decision, raw, source, removed: true }];
  }
  writeMemory(configDir, memory);
}

function recall(refs: readonly RecordedRule[]): ParsedPermissionRule[] {
  return refs.flatMap((ref) => {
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
    const keys = projectKeys(location.workspaceRoot);
    const memory = remember(location.configDir, keys, restrictions);
    const recorded = [USER_KEY, ...keys].flatMap((key) => memory[key] ?? []);
    for (const ref of recorded) if (ref.removed) held.delete(ruleKey(ref));
    for (const rule of restrictions) held.set(ruleKey(rule), rule);

    const present = new Set(loaded.map(ruleKey));
    const standing = recall(recorded.filter((ref) => !ref.removed));
    const inForce = new Map(standing.map((rule) => [ruleKey(rule), rule]));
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
    markRemoved(location.configDir, ref.source === "user" ? [USER_KEY] : keys, ref);
  }
}
