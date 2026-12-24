/**
 * Folder access a backup restore holds back until the user allows it on this computer
 * (`pendingFolderGrants`, `listRestoredFolderGrants`), and how Settings › Backup groups it.
 */

import { isRecord } from "./is-record.js";

export interface RestoredFolderGrant {
  id: string;
  /**
   * `working-folder` | `read-only` | `memory-link` | `allowed-path` | `worktree` | `document` |
   * `permission-rule` (`path` is then the text of an allow rule, not a folder).
   */
  kind: string;
  /** `project` | `design-folder` | `chat` | `app`. */
  ownerType: string;
  ownerId: string;
  ownerName?: string;
  path: string;
  /** `memory-link` naming a project: that project's name, shown in place of `path`. */
  linkName?: string;
  access: "read" | "write";
}

export interface RestoredGrantFailure {
  id: string;
  /** The runtime's own English sentence. */
  error: string;
  /** `folder_changed` | `path_missing` | `not_allowed` | `owner_gone` | `unavailable` | `failed`. */
  code?: string;
}

/** The answer of the list, confirm and drop calls; `failed` only comes with a confirm. */
export interface RestoredGrantsReply {
  grants: RestoredFolderGrant[];
  failed: RestoredGrantFailure[];
}

/** The grants of one project, design folder or chat, or the folders remembered for the whole app. */
export interface RestoredGrantGroup {
  key: string;
  ownerType: string;
  ownerName?: string;
  /** The group holds permission rules. */
  rules?: true;
  grants: RestoredFolderGrant[];
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

function readGrant(value: unknown): RestoredFolderGrant | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const path = text(value.path);
  if (!id || path === undefined) return null;
  const ownerName = text(value.ownerName);
  const linkName = text(value.linkName);
  return {
    id,
    kind: text(value.kind) ?? "",
    ownerType: text(value.ownerType) ?? "app",
    ownerId: text(value.ownerId) ?? "",
    ...(ownerName ? { ownerName } : {}),
    path,
    ...(linkName ? { linkName } : {}),
    access: value.access === "write" ? "write" : "read"
  };
}

export function readRestoredGrants(value: unknown): RestoredFolderGrant[] {
  return Array.isArray(value)
    ? value.map(readGrant).filter((grant): grant is RestoredFolderGrant => grant !== null)
    : [];
}

/** Null when the answer carries no list: the call itself did not work. */
export function readRestoredGrantsReply(value: unknown): RestoredGrantsReply | null {
  if (!isRecord(value) || !Array.isArray(value.grants)) return null;
  const failed = Array.isArray(value.failed) ? value.failed : [];
  return {
    grants: readRestoredGrants(value.grants),
    failed: failed.flatMap((entry) => {
      if (!isRecord(entry)) return [];
      const id = text(entry.id);
      const code = text(entry.code);
      return id ? [{ id, error: text(entry.error) ?? "", ...(code ? { code } : {}) }] : [];
    })
  };
}

/** In the order the runtime lists them. */
export function restoredGrantGroups(grants: readonly RestoredFolderGrant[]): RestoredGrantGroup[] {
  const groups = new Map<string, RestoredGrantGroup>();
  for (const grant of grants) {
    // Permission rules are no folders: they stand in their own group.
    const rules = grant.kind === "permission-rule";
    const key = `${grant.ownerType}/${grant.ownerId}${rules ? "/rules" : ""}`;
    const group = groups.get(key);
    if (group) group.grants.push(grant);
    else {
      groups.set(key, {
        key,
        ownerType: grant.ownerType,
        ...(grant.ownerName ? { ownerName: grant.ownerName } : {}),
        ...(rules ? { rules: true as const } : {}),
        grants: [grant]
      });
    }
  }
  return [...groups.values()];
}
