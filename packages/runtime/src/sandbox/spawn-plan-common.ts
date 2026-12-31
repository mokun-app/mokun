/**
 * What the per-OS spawn planners share: the resolver's input, the chat's proxy
 * identity, the containment record, the project-consent text check and the
 * offline-registry note.
 */

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";

import { PACKAGE_DOWNLOADS } from "./network-policy.js";
import { OFFLINE_NOTE_PREFIX } from "./linux-registry-bridge.js";
import { setProxyHostGrant } from "./registry-proxy-grants.js";
import { commandNamesProjectConsentFiles, projectConsentPaths } from "./project-protected-paths.js";
import type {
  SandboxWideningScope,
  ShellContainment,
  ShellSandboxConfig,
  ShellSandboxProfileInput,
  ShellSpawnPlan,
  ShellSpawnTransport
} from "./types.js";
import { userFolderReadRules } from "./user-folder-reads.js";

/** What a per-OS planner decides: a spawn plan, or the reason to run the command unsandboxed. */
export type OsSpawnPlan = ShellSpawnPlan | { passthrough: string };

export interface ResolveShellSpawnPlanInput {
  command: string;
  workspaceRoot: string;
  env: NodeJS.ProcessEnv;
  wrapCommand: (command: string) => string;
  transport: ShellSpawnTransport;
  /** Folder the command starts in; the workspace root when absent. */
  cwd?: string;
  /** The line the model wrote, when `command` is a runner script around it. */
  authoredCommand?: string;
  config?: Partial<ShellSandboxConfig>;
  /**
   * Direct argv for spawn sites that own a command + args array instead of a
   * shell command string (verification/build commands). Passthrough keeps the
   * direct argv; sandboxed spawns route through the profile with the args
   * shell-joined — the policy decision stays in this owner either way.
   */
  directArgv?: string[];
  /** Extra writable roots (a skill's own state dir, analysis plot dir, …); the skill-state root is never one. */
  extraWritablePaths?: string[];
  /** Confine reads of user-data areas to these roots (see ShellSandboxProfileInput.readRoots). */
  readRoots?: string[];
  /** Read-only host paths the command needs (see ShellSandboxProfileInput.extraReadOnlyPaths). */
  extraReadOnlyPaths?: string[];
  /** Files inside a writable root the command may not change (see ShellSandboxProfileInput.readOnlyFiles). */
  readOnlyFiles?: string[];
  /** User-approved leave-sandbox for this spawn only. */
  escalate?: boolean;
  /** The chat's sandbox widenings: what its user allowed beyond the profile, and the proxy identity. */
  widening?: SandboxWideningScope;
  /** Code the agent wrote, run outside a chat's shell: it downloads nothing. */
  withoutDownloads?: true;
}

/**
 * The proxy identity of what Mokun itself starts (checks, language servers,
 * hooks). An identity of its own, because a command can drop the credentials
 * from its proxy URL: a client without one downloads nothing.
 */
let ownIdentity: string | undefined;

/** The identity of this spawn at the proxy, with what it may reach: the chat's, or Mokun's own. */
export function proxyIdentityOf({
  widening,
  withoutDownloads
}: Pick<ResolveShellSpawnPlanInput, "widening" | "withoutDownloads">): { proxyToken?: string } {
  if (!widening) {
    if (withoutDownloads) return {};
    if (!ownIdentity) {
      ownIdentity = randomBytes(16).toString("hex");
      setProxyHostGrant(ownIdentity, [PACKAGE_DOWNLOADS]);
    }
    return { proxyToken: ownIdentity };
  }
  const proxyToken = widening.store.hostToken();
  setProxyHostGrant(proxyToken, widening.store.granted().hosts);
  return { proxyToken };
}

export function containmentOf(
  helper: ShellContainment["helper"],
  profileInput: ShellSandboxProfileInput
): ShellContainment {
  const pinned = profileInput.pinnedSocketPaths;
  const userFolders = profileInput.readRoots ? undefined : userFolderReadRules(profileInput);
  return {
    helper,
    offline: !profileInput.fullNetwork,
    ...(pinned?.length ? { pinnedSocketPaths: pinned } : {}),
    ...(userFolders?.closed.length ? { userFolders } : {})
  };
}

/**
 * Project consent files (see `projectConsentPaths`) hold grants, scripts and
 * rules that later runs trust. Where no OS rule encloses them (no sandbox, or an
 * entry bwrap / the Windows ACLs cannot bind) naming one is refused as a
 * courtesy only: `python -c`, `awk`, `tar -C`, `git -C` pass the text check. The
 * boundary is the content gates (settings seal, hook trust digest,
 * PermissionRuleFloor, agent trust); `escalate` is the user's way past.
 */
export function assertProjectConsentUntouched(
  command: string,
  workspaceRoot: string,
  enclosed: boolean
): void {
  if (enclosed || !commandNamesProjectConsentFiles(command)) return;
  throw new Error(
    "This command names a file Mokun trusts as consent or settings (an agent definition folder, .mokun/permissions*.json, .mokun/settings.json, hooks, .claude/settings*.json), which the shell may not change without an OS sandbox around it. Use Mokun's own editors, or ask the user to run it with escalate."
  );
}

/**
 * Whether the OS rules cover every project consent entry. bwrap and the Windows
 * ACLs can only bind an entry that exists. Nothing is created here (the editors
 * create them when they save), so a workspace missing any stays on the text check.
 */
export function projectConsentEnclosed(workspaceRoot: string): boolean {
  const { dirs, files } = projectConsentPaths(workspaceRoot);
  return [...dirs, ...files].every((entry) => existsSync(entry));
}

/**
 * Same honesty as the Linux bridge: an offline shell without its registry
 * proxy says so in the result instead of failing with no explanation.
 */
export function registryOfflineNote(
  profileInput: ShellSandboxProfileInput,
  proxyPort: number | undefined
): string | undefined {
  return !profileInput.fullNetwork && proxyPort === undefined
    ? `${OFFLINE_NOTE_PREFIX}: the registry proxy is not listening yet.`
    : undefined;
}
