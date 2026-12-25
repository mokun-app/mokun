/**
 * Confirming or dropping the folder grants a restore held back. A confirmed
 * grant goes back through the same call the user's own settings use, with its
 * checks and its reload of the running project.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import {
  dropRestoredWorkingFolder,
  grantStoredChatFolder,
  grantStoredChatWorktree,
  hasOtherWorkingFolder,
  heldDocumentRow,
  removePendingFolderGrants,
  type PendingFolderGrant,
  type RestoredGrantRefusal
} from "../../backup/restored-grant-store.js";
import { listPendingFolderGrants } from "../../backup/restored-grant-withhold.js";
import {
  loadAllowedPathEntries,
  saveAllowedPathEntries
} from "../../permissions/path-allowlist.js";
import { editPermissionSettingsRule } from "../../permissions/permission-settings-writer.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

const UNAVAILABLE: RestoredGrantRefusal = {
  code: "unavailable",
  error: "Projects are not available in this runtime."
};

/** Why the call failed, else null. */
function refusal(
  result: { success: boolean; error?: string } | undefined
): RestoredGrantRefusal | null {
  if (!result) return UNAVAILABLE;
  if (result.success) return null;
  return { code: "not_allowed", error: result.error ?? "The folder was not granted." };
}

function updated(project: unknown): RestoredGrantRefusal | null {
  return project ? null : { code: "owner_gone", error: "That project no longer exists." };
}

function grantMemoryLink(
  deps: Pick<IpcServerDeps, "getChatProject" | "updateChatProject">,
  grant: PendingFolderGrant
): RestoredGrantRefusal | null {
  const current = deps.getChatProject?.(grant.ownerId);
  if (!current || !deps.updateChatProject) return UNAVAILABLE;
  const links = current.memoryLinks ?? [];
  const next = links.includes(grant.path) ? links : [...links, grant.path];
  return updated(deps.updateChatProject({ id: grant.ownerId, memoryLinks: next }));
}

/** A project's document row comes back; a design folder reads the file as a read-only path. */
function grantDocument(
  deps: Pick<
    IpcServerDeps,
    "attachDesignFolderReadOnlyPath" | "getChatProject" | "updateChatProject"
  >,
  configDir: string,
  grant: PendingFolderGrant
): RestoredGrantRefusal | null {
  if (grant.ownerType === "design-folder") {
    const input = { id: grant.ownerId, path: grant.path };
    return refusal(deps.attachDesignFolderReadOnlyPath?.(input));
  }
  const current = deps.getChatProject?.(grant.ownerId);
  if (!current || !deps.updateChatProject) return UNAVAILABLE;
  const row = {
    name: grant.label ?? path.basename(grant.path),
    ...heldDocumentRow(configDir, grant.id),
    // A held row never names a library file, and its path is the one confirmed.
    ref: undefined,
    storedPath: grant.path
  };
  const documents = [...(current.documents ?? []), row];
  return updated(deps.updateChatProject({ id: grant.ownerId, documents }));
}

function grantChatFolder(
  deps: Pick<IpcServerDeps, "sessionDeps">,
  configDir: string,
  grant: PendingFolderGrant
): RestoredGrantRefusal | null {
  // A chat in memory holds its folder itself and writes it back on save.
  const live = deps.sessionDeps?.(grant.ownerId);
  if (!live?.setChatWorkingFolder) {
    return grantStoredChatFolder(configDir, grant.ownerId, grant.path);
  }
  const own = live.getWorkingFolderOrigin?.() === "chat" ? live.getWorkingFolder?.() : null;
  if (own && own !== grant.path) {
    return { code: "folder_changed", error: "That chat has another working folder now." };
  }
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

function grantPermissionRule(configDir: string, grant: PendingFolderGrant): null {
  editPermissionSettingsRule(
    { configDir, workspaceRoot: configDir },
    { op: "add", layer: "user", decision: "allow", rule: grant.path }
  );
  return null;
}

/** Grants that name a folder or file, which must be on this computer. */
const ON_DISK: ReadonlySet<PendingFolderGrant["kind"]> = new Set([
  "working-folder",
  "read-only",
  "document",
  "worktree"
]);

function applyGrant(
  deps: Pick<
    IpcServerDeps,
    | "attachChatProjectReadOnlyPath"
    | "attachDesignFolderReadOnlyPath"
    | "getChatProject"
    | "sessionDeps"
    | "setChatProjectWorkingFolder"
    | "updateChatProject"
  >,
  configDir: string,
  grant: PendingFolderGrant
): RestoredGrantRefusal | null {
  if (grant.kind === "allowed-path") return grantAllowedPath(configDir, grant);
  if (grant.kind === "permission-rule") return grantPermissionRule(configDir, grant);
  if (grant.kind === "memory-link") return grantMemoryLink(deps, grant);
  if (ON_DISK.has(grant.kind) && !existsSync(grant.path)) {
    return { code: "path_missing", error: "That path is not on this computer." };
  }
  if (grant.kind === "document") return grantDocument(deps, configDir, grant);
  if (grant.kind === "worktree") {
    return grantStoredChatWorktree(configDir, grant.ownerId, grant.path, grant.branch);
  }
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
    return { code: "folder_changed", error: "That project has another working folder now." };
  }
  return refusal(deps.setChatProjectWorkingFolder?.(input));
}

function selected(configDir: string, ids: unknown): PendingFolderGrant[] {
  const pending = listPendingFolderGrants(configDir);
  if (!Array.isArray(ids)) return pending;
  return pending.filter((grant) => ids.includes(grant.id));
}

export function confirmRestoredGrants(
  deps: Pick<
    IpcServerDeps,
    | "attachChatProjectReadOnlyPath"
    | "attachDesignFolderReadOnlyPath"
    | "getChatProject"
    | "sessionDeps"
    | "setChatProjectWorkingFolder"
    | "updateChatProject"
  >,
  configDir: string,
  ids: unknown
) {
  const confirmed: string[] = [];
  const failed: Array<{ id: string } & RestoredGrantRefusal> = [];
  for (const grant of selected(configDir, ids)) {
    let refused: RestoredGrantRefusal | null;
    try {
      refused = applyGrant(deps, configDir, grant);
    } catch (thrown) {
      refused = { code: "failed", error: unknownErrorMessage(thrown) };
    }
    if (refused === null) confirmed.push(grant.id);
    else failed.push({ id: grant.id, ...refused });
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
  "updateChatProject",
  "attachChatProjectDocument",
  "removeChatProjectDocument",
  "addPermissionRule",
  "removePermissionRule"
]);

/** Whose working folder `method` sets or clears, else null. */
function workingFolderOwner(
  deps: Pick<IpcServerDeps, "store">,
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
  deps: Pick<IpcServerDeps, "configDir" | "store">,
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
