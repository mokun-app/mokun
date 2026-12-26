import fs from "node:fs";
import path from "node:path";
import { isPathInsideOrSame } from "@mokun/core";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { validateWorkingFolderGrant } from "../workspace/chat-working-folder-policy.js";

import { SHARED_CHAT_PROJECT_ID } from "../workspace/chat-session-layout.js";
import { findChatProject, saveChatProject } from "./chat-project-index.js";
import type { ProjectRecord } from "./chat-project-types.js";

/**
 * The project working folder: the one folder every chat of a chat project may
 * read and write. It is a write grant, so the index record is its only home
 * (`ProjectRecord.workingFolder`); the grant exists exactly while that record
 * names it, and `effectiveWorkingFolder` (project-context.ts) is the one place
 * a chat resolves it.
 */

export interface ProjectWorkingFolderResult {
  success: boolean;
  /** The folder now set; `null` after a clear. Absent on a refusal. */
  path?: string | null;
  error?: string;
}

/** Where `target` really lives: symlinks resolved, the lexical path when it is gone. */
function realOrSelf(target: string): string {
  try {
    return fs.realpathSync(target);
  } catch (error) {
    noteSuppressedError("chat-project-working-folder.realOrSelf", error, "probe");
    return path.resolve(target);
  }
}

/** Why `folder` may not be a project's working folder beyond the per-chat refusals, else null. */
function refusalFor(folder: string, record: ProjectRecord, configDir: string): string | null {
  const real = realOrSelf(folder);
  const dataFolder = realOrSelf(configDir);
  if (isPathInsideOrSame(dataFolder, real) || isPathInsideOrSame(real, dataFolder)) {
    return "That folder holds Mokun's own data.";
  }
  if (isPathInsideOrSame(real, realOrSelf(record.rootPath))) {
    return "That folder contains the project's own folder.";
  }
  return null;
}

/**
 * Name (`rawPath`) or clear (`null`) the project's working folder. Refused for
 * the shared Mokun Chat space (a chat without a project keeps only its own
 * folder) and for design projects (they work in their own page tree). The path
 * passes the same validation as a chat's folder (`validateWorkingFolderGrant`)
 * plus: not Mokun's data folder, not the project's folder or a parent of it.
 * Never changes the folder's content.
 */
export function setChatProjectWorkingFolder(
  configDir: string,
  id: string,
  rawPath: string | null,
  now: number = Date.now() / 1000
): ProjectWorkingFolderResult {
  const record = findChatProject(configDir, id);
  if (!record) return { success: false, error: "project not found" };
  if (rawPath === null || !rawPath.trim()) {
    if (record.workingFolder) {
      const { workingFolder: _cleared, ...rest } = record;
      saveChatProject(configDir, { ...rest, updatedAt: now });
    }
    return { success: true, path: null };
  }
  if (record.id === SHARED_CHAT_PROJECT_ID) {
    return { success: false, error: "Mokun Chat has no project folder." };
  }
  if (record.design) {
    return { success: false, error: "A design project has no working folder." };
  }
  const grant = validateWorkingFolderGrant(rawPath);
  if (!grant.ok) return { success: false, error: grant.error };
  const refusal = refusalFor(grant.path, record, configDir);
  if (refusal) return { success: false, error: refusal };
  const same = record.workingFolder?.path === grant.path;
  if (!same) {
    saveChatProject(configDir, {
      ...record,
      workingFolder: {
        path: grant.path,
        label: path.basename(grant.path) || grant.path,
        createdAt: now
      },
      updatedAt: now
    });
  }
  return { success: true, path: grant.path };
}
