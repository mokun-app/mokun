/**
 * Confirming or dropping the folder grants a restore held back. A confirmed
 * grant goes back through the same call the user's own settings use, with its
 * checks and its reload of the running project.
 */

import {
  dropRestoredWorkingFolder,
  grantStoredChatFolder,
  hasOtherWorkingFolder,
  removePendingFolderGrants,
  type PendingFolderGrant
} from "../../backup/restored-grant-store.js";
import { listPendingFolderGrants } from "../../backup/restored-grant-withhold.js";
import {
  loadAllowedPathEntries,
  saveAllowedPathEntries
} from "../../permissions/path-allowlist.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

const UNAVAILABLE = "Projects are not available in this runtime.";

/** Why the call failed, else null. */
function refusal(result: { success: boolean; error?: string } | undefined): string | null {
  if (!result) return UNAVAILABLE;
  return result.success ? null : (result.error ?? "The folder was not granted.");
}

function grantMemoryLink(deps: IpcServerDeps, grant: PendingFolderGrant): string | null {
  const current = deps.getChatProject?.(grant.ownerId);
  if (!current || !deps.updateChatProject) return UNAVAILABLE;
  const links = current.memoryLinks ?? [];
  const next = links.includes(grant.path) ? links : [...links, grant.path];
  const updated = deps.updateChatProject({ id: grant.ownerId, memoryLinks: next });
  return updated ? null : "That project no longer exists.";
}

function grantChatFolder(
  deps: IpcServerDeps,
  configDir: string,
  grant: PendingFolderGrant
): string | null {
  // A chat in memory holds its folder itself and writes it back on save.
  const live = deps.sessionDeps?.(grant.ownerId);
  if (!live?.setChatWorkingFolder) {
    return grantStoredChatFolder(configDir, grant.ownerId, grant.path);
  }
  const own = live.getWorkingFolderOrigin?.() === "chat" ? live.getWorkingFolder?.() : null;
  if (own && own !== grant.path) return "That chat has another working folder now.";
  return refusal(live.setChatWorkingFolder(grant.path));
}

function grantAllowedPath(configDir: string, grant: PendingFolderGrant): null {
  saveAllowedPathEntries(configDir, [
    ...loadAllowedPathEntries(configDir),
    {
      pathPrefix: grant.path,
      access: grant.access,
      ...(grant.project ? { project: grant.project } : {})
    }
  ]);
  return null;
}

function applyGrant(
  deps: IpcServerDeps,
  configDir: string,
  grant: PendingFolderGrant
): string | null {
  if (grant.kind === "allowed-path") return grantAllowedPath(configDir, grant);
  if (grant.kind === "memory-link") return grantMemoryLink(deps, grant);
  const input = {
    id: grant.ownerId,
    path: grant.path,
    ...(grant.label ? { label: grant.label } : {})
  };
  if (grant.kind === "read-only") {
    const attach =
      grant.ownerType === "design-folder"
        ? deps.attachDesignFolderReadOnlyPath
        : deps.attachChatProjectReadOnlyPath;
    return refusal(attach?.(input));
  }
  if (grant.ownerType === "chat") return grantChatFolder(deps, configDir, grant);
  // A folder the user picked since the restore is theirs; it is not replaced.
  if (hasOtherWorkingFolder(configDir, grant.ownerId, grant.path)) {
    return "That project has another working folder now.";
  }
  return refusal(deps.setChatProjectWorkingFolder?.(input));
}

function selected(configDir: string, ids: unknown): PendingFolderGrant[] {
  const pending = listPendingFolderGrants(configDir);
  if (!Array.isArray(ids)) return pending;
  return pending.filter((grant) => ids.includes(grant.id));
}

export function confirmRestoredGrants(deps: IpcServerDeps, configDir: string, ids: unknown) {
  const confirmed: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];
  for (const grant of selected(configDir, ids)) {
    let error: string | null;
    try {
      error = applyGrant(deps, configDir, grant);
    } catch (thrown) {
      error = unknownErrorMessage(thrown);
    }
    if (error === null) confirmed.push(grant.id);
    else failed.push({ id: grant.id, error });
  }
  removePendingFolderGrants(configDir, new Set(confirmed));
  return {
    success: failed.length === 0,
    confirmed,
    failed,
    grants: listPendingFolderGrants(configDir)
  };
}

export function dropRestoredGrants(configDir: string, ids: unknown) {
  removePendingFolderGrants(configDir, new Set(selected(configDir, ids).map((grant) => grant.id)));
  return { success: true, grants: listPendingFolderGrants(configDir) };
}

/** The calls by which the user changes what a project or chat may reach. */
const FOLDER_CHANGES: ReadonlySet<string> = new Set([
  "setChatProjectWorkingFolder",
  "setChatWorkingFolder",
  "attachChatProjectReadOnlyPath",
  "removeChatProjectReadOnlyPath",
  "attachDesignFolderReadOnlyPath",
  "updateChatProject"
]);

/** Whose working folder `method` sets or clears, else null. */
function workingFolderOwner(
  deps: IpcServerDeps,
  method: string,
  params: unknown
): { type: "project" | "chat"; id: string } | null {
  if (method === "setChatWorkingFolder") {
    return { type: "chat", id: deps.store.getState().sessionId };
  }
  if (method !== "setChatProjectWorkingFolder") return null;
  const id = (params as { id?: unknown } | null | undefined)?.id;
  return typeof id === "string" ? { type: "project", id } : null;
}

/**
 * Run a user's folder change and keep the pending list true to it: a grant made
 * by hand is forgotten before it can be removed again, and a working folder the
 * user set or cleared replaces whatever a restore still held for it.
 */
export async function keepingRestoredGrants(
  deps: IpcServerDeps,
  method: string,
  params: unknown,
  run: () => unknown
): Promise<unknown> {
  const configDir = deps.configDir;
  if (!configDir || !FOLDER_CHANGES.has(method)) return run();
  listPendingFolderGrants(configDir);
  const result = await run();
  const owner = workingFolderOwner(deps, method, params);
  if (owner && (result as { success?: boolean } | null)?.success) {
    dropRestoredWorkingFolder(configDir, owner.type, owner.id);
  }
  listPendingFolderGrants(configDir);
  return result;
}
