/**
 * Which approved hooks the user switched off in a project, one by one or all
 * of them. Kept in Mokun's own config dir: the file that declares a hook
 * (the repository's, Claude Code's) is never written, and nothing in the
 * workspace can switch a check off. A switch belongs to what the hook runs, so
 * an edited command starts switched on and waits for the approval again.
 */

import { createHash } from "node:crypto";

import { canonicalJson } from "../../utils/canonical-json.js";
import { readTrustStoreFile, writeTrustStoreFile } from "../../utils/trust-store-file.js";
import { hooksWorkspaceKey } from "../../hooks/project-hooks-trust.js";
import { asRecord } from "../../utils/unknown-record.js";
import type { MokunHookEvent } from "../../hooks/hooks-config-normalize.js";
import type {
  MokunHookMatcherGroup,
  MokunProjectHooksConfig
} from "../../hooks/hook-config-types.js";

const STORE_FILE = "hook-switches.json";

export interface HookSwitches {
  /** No hook of the project runs, except those the organization manages. */
  allOff: boolean;
  off: ReadonlySet<string>;
}

/** The name a hook's switch is filed under. */
export function hookSwitchId(
  sourceId: string,
  event: string,
  matcher: string | undefined,
  command: string
): string {
  const subject = canonicalJson([sourceId, event, matcher ?? "", command]);
  return createHash("sha256").update(subject).digest("hex");
}

function readStore(configDir: string): Record<string, unknown> {
  return asRecord(readTrustStoreFile<unknown>(configDir, STORE_FILE, () => ({}))) ?? {};
}

export function readHookSwitches(configDir: string, workspaceRoot: string): HookSwitches {
  const entry = asRecord(readStore(configDir)[hooksWorkspaceKey(workspaceRoot).key]);
  const off = Array.isArray(entry?.off) ? entry.off : [];
  return {
    allOff: entry?.allOff === true,
    off: new Set(off.filter((id): id is string => typeof id === "string"))
  };
}

/** Switch one hook, or every hook of the project when `hookId` is absent. Only a user action may call this. */
export function setHookSwitch(
  configDir: string,
  workspaceRoot: string,
  change: { hookId?: string | undefined; on: boolean }
): void {
  const { allOff, off } = readHookSwitches(configDir, workspaceRoot);
  const next = new Set(off);
  if (change.hookId !== undefined) {
    if (change.on) next.delete(change.hookId);
    else next.add(change.hookId);
  }
  const isAllOff = change.hookId === undefined ? !change.on : allOff;
  const store = readStore(configDir);
  const { key, root } = hooksWorkspaceKey(workspaceRoot);
  if (!isAllOff && next.size === 0) delete store[key];
  else store[key] = { workspaceRoot: root, allOff: isAllOff, off: [...next] };
  writeTrustStoreFile(configDir, STORE_FILE, store);
}

/** `config` without the hooks that are switched off. */
export function withoutSwitchedOff(
  config: MokunProjectHooksConfig,
  sourceId: string,
  { allOff, off }: HookSwitches
): MokunProjectHooksConfig {
  if (allOff) return { ...config, enabled: false, hooks: {} };
  if (off.size === 0) return config;
  const hooks: Partial<Record<MokunHookEvent, MokunHookMatcherGroup[]>> = {};
  for (const [event, groups] of Object.entries(config.hooks ?? {})) {
    const left = (groups ?? [])
      .map((group) => ({
        ...group,
        hooks: group.hooks.filter(
          ({ command }) => !off.has(hookSwitchId(sourceId, event, group.matcher, command))
        )
      }))
      .filter((group) => group.hooks.length > 0);
    if (left.length > 0) hooks[event as MokunHookEvent] = left;
  }
  return { ...config, hooks };
}
