/**
 * User consent for a workspace's `.mokun/hooks.json`.
 *
 * Project hooks run shell commands unsandboxed with the user's full
 * environment, and the file lives in the repository: a clone can ship one and
 * the model can write one. Being in the workspace is therefore never consent.
 * Consent is:
 *  - stored OUTSIDE the workspace, in Mokun's global config dir
 *    (`project-hooks-trust.json`, 0600, keyed by `workspaceTrustKey` of the real
 *    workspace root), written through the same `writeTrustStoreFile` as the MCP
 *    and skill-hook trust stores;
 *  - pinned to `computeProjectHooksHash` of the normalized config AND the
 *    content of every workspace script its commands run (`hook-script-refs.ts`),
 *    so any edit (a new command, a changed matcher or timeout, a rewritten
 *    `.claude/hooks/check.sh`) needs consent again;
 *  - given only by the user on Mokun's Hooks page: by saving the config
 *    (`saveTrustedProjectHooksJson`) or by allowing the hooks they were shown
 *    (`trustHookSource`, which echoes their hash), so a concurrent disk edit
 *    cannot slip in between.
 * Skill hooks are consented separately, per skill package
 * (`skills/skill-hook-trust-store.ts`), beside this store.
 */

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  readTrustStoreFile,
  workspaceTrustKey,
  writeTrustStoreFile
} from "../utils/trust-store-file.js";
import { canonicalJson } from "../utils/canonical-json.js";
import { configHookCommands, hookScriptDigests } from "./hook-script-refs.js";
import type { MokunHookGroupsByEvent, MokunProjectHooksConfig } from "./hook-config-types.js";
import { MOKUN_HOOK_EVENTS } from "./hooks-config-normalize.js";

const STORE_FILE = "project-hooks-trust.json";
/**
 * Consent to hooks imported read-only from Claude settings files
 * and plugins (`agent/hooks/imported-hooks-consent.ts`) — its own store, so
 * approving the project file never approves them.
 */
const IMPORTED_HOOKS_TRUST_STORE = "imported-hooks-trust.json";

interface ProjectHooksTrustEntry {
  workspaceRoot: string;
  hooksHash: string;
  trustedAt: string;
  /** Imported hooks only: the approved hash of each source. */
  sources?: Record<string, string>;
}

interface ProjectHooksTrustStore {
  trustedByWorkspace: Record<string, ProjectHooksTrustEntry>;
}

/**
 * - `inactive` — nothing would run (no file, disabled, no hooks): no consent needed.
 * - `untrusted` — runnable config the user never approved for this workspace.
 * - `changed` — the user approved an earlier version; this one differs.
 * - `trusted` — the user approved exactly this config.
 */
export type ProjectHooksTrustState = "inactive" | "untrusted" | "changed" | "trusted";

export interface ProjectHooksTrustStatus {
  state: ProjectHooksTrustState;
  /** Hash of the current config; absent when `inactive`. */
  hooksHash?: string;
}

/**
 * `sha256:<hex>` of the normalized config plus, with a workspace, the digests
 * of the workspace scripts it runs — the value the user consents to. A config
 * that runs no workspace script hashes as before.
 */
export function computeProjectHooksHash(
  config: MokunProjectHooksConfig,
  workspaceRoot?: string
): string {
  const scripts = workspaceRoot ? pinnedHookScripts(config, workspaceRoot) : {};
  const approved = withoutDisplayFields(config);
  return digestOf(Object.keys(scripts).length > 0 ? { config: approved, scripts } : approved);
}

function withoutDisplayFields(config: MokunProjectHooksConfig): MokunProjectHooksConfig {
  if (!config.hooks) return config;
  const hooks: MokunHookGroupsByEvent = { ...config.hooks };
  for (const event of MOKUN_HOOK_EVENTS) {
    const groups = hooks[event];
    if (groups) hooks[event] = groups.map(({ declaredMatcher: _shown, ...group }) => group);
  }
  return { ...config, hooks };
}

function digestOf(subject: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalJson(subject)).digest("hex")}`;
}

/** Relative path → digest of the workspace scripts `config` runs. */
export function pinnedHookScripts(
  config: MokunProjectHooksConfig,
  workspaceRoot: string
): Record<string, string> {
  return hookScriptDigests(configHookCommands(config), workspaceRoot);
}

/** Whether the config could run anything: enabled, with at least one command hook. */
export function projectHooksNeedConsent(config: MokunProjectHooksConfig): boolean {
  if (config.enabled !== true) return false;
  return Object.values(config.hooks ?? {}).some((groups) =>
    (groups ?? []).some((group) => group.hooks.length > 0)
  );
}

/** Real workspace root, so a symlinked checkout keys the same consent. */
export function hooksWorkspaceKey(workspaceRoot: string): { key: string; root: string } {
  let root = path.resolve(workspaceRoot);
  try {
    root = fs.realpathSync(root);
  } catch {
    // unresolvable: keyed by spelling, which trusts nothing yet
    root = path.resolve(workspaceRoot);
  }
  return { key: workspaceTrustKey(root), root };
}

function readStore(configDir: string, storeFile: string): ProjectHooksTrustStore {
  const raw = readTrustStoreFile<unknown>(configDir, storeFile, () => undefined);
  const byWorkspace =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>)["trustedByWorkspace"] : null;
  const out: ProjectHooksTrustStore = { trustedByWorkspace: {} };
  if (!byWorkspace || typeof byWorkspace !== "object") return out;
  for (const [key, value] of Object.entries(byWorkspace)) {
    const entry = value as Partial<ProjectHooksTrustEntry> | null;
    if (typeof entry?.hooksHash !== "string" || typeof entry.workspaceRoot !== "string") continue;
    out.trustedByWorkspace[key] = {
      workspaceRoot: entry.workspaceRoot,
      hooksHash: entry.hooksHash,
      trustedAt: typeof entry.trustedAt === "string" ? entry.trustedAt : "",
      ...(entry.sources && typeof entry.sources === "object" ? { sources: entry.sources } : {})
    };
  }
  return out;
}

/** Consent state of `config` for `workspaceRoot`. Unreadable store → not trusted. */
export function resolveProjectHooksTrust(
  configDir: string,
  workspaceRoot: string,
  config: MokunProjectHooksConfig,
  storeFile: string = STORE_FILE
): ProjectHooksTrustStatus {
  if (!projectHooksNeedConsent(config)) return { state: "inactive" };
  const hooksHash = computeProjectHooksHash(config, workspaceRoot);
  const { key, root } = hooksWorkspaceKey(workspaceRoot);
  const entry = readStore(configDir, storeFile).trustedByWorkspace[key];
  if (!entry || entry.workspaceRoot !== root) return { state: "untrusted", hooksHash };
  return { state: entry.hooksHash === hooksHash ? "trusted" : "changed", hooksHash };
}

/**
 * Record the user's consent to exactly `config`. Only a user action may call
 * this (the Hooks page) — never the model or a file watcher.
 */
export function recordProjectHooksTrust(
  configDir: string,
  workspaceRoot: string,
  config: MokunProjectHooksConfig,
  storeFile: string = STORE_FILE
): ProjectHooksTrustStatus {
  const store = readStore(configDir, storeFile);
  const { key, root } = hooksWorkspaceKey(workspaceRoot);
  if (!projectHooksNeedConsent(config)) {
    if (store.trustedByWorkspace[key]) {
      delete store.trustedByWorkspace[key];
      writeTrustStoreFile(configDir, storeFile, store);
    }
    return { state: "inactive" };
  }
  const hooksHash = computeProjectHooksHash(config, workspaceRoot);
  store.trustedByWorkspace[key] = {
    workspaceRoot: root,
    hooksHash,
    trustedAt: new Date().toISOString()
  };
  writeTrustStoreFile(configDir, storeFile, store);
  return { state: "trusted", hooksHash };
}

/** What the user approved of this workspace's imported hooks. */
export type ImportedHooksConsent = Pick<ProjectHooksTrustEntry, "hooksHash" | "sources">;

/**
 * Hash of one imported source: its commands, the workspace scripts they run
 * and, for a plugin, the digest of its files.
 */
export function importedHooksHash(
  part: { config: MokunProjectHooksConfig; contentDigest?: string },
  workspaceRoot: string
): string {
  const hash = computeProjectHooksHash(part.config, workspaceRoot);
  return part.contentDigest ? digestOf({ hash, contentDigest: part.contentDigest }) : hash;
}

export function readImportedHooksConsent(
  configDir: string,
  workspaceRoot: string
): ImportedHooksConsent | undefined {
  const { key, root } = hooksWorkspaceKey(workspaceRoot);
  const entry = readStore(configDir, IMPORTED_HOOKS_TRUST_STORE).trustedByWorkspace[key];
  return entry?.workspaceRoot === root ? entry : undefined;
}

/** Only a user action may call this, like {@link recordProjectHooksTrust}. */
export function recordImportedHooksConsent(
  configDir: string,
  workspaceRoot: string,
  consent: ImportedHooksConsent
): void {
  const store = readStore(configDir, IMPORTED_HOOKS_TRUST_STORE);
  const { key, root } = hooksWorkspaceKey(workspaceRoot);
  store.trustedByWorkspace[key] = {
    workspaceRoot: root,
    ...consent,
    trustedAt: new Date().toISOString()
  };
  writeTrustStoreFile(configDir, IMPORTED_HOOKS_TRUST_STORE, store);
}
