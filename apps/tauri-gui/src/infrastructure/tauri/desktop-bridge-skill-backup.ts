/** Skill package and Mokun backup commands: native dialogs or grants that forward to a runtime action. */

import { invoke } from "@tauri-apps/api/core";
import { readRestoredGrants, type RestoredFolderGrant } from "../../domain/restored-grants.js";
import { uiText } from "../../i18n/ui-text.js";
import { actionResultOf } from "./desktop-action-result.js";

export interface SkillInstallOutcome {
  success: boolean;
  skillId?: string;
  skillName?: string;
  error?: string;
}

export interface SkillExportOutcome {
  success: boolean;
  cancelled?: boolean;
  outputPath?: string;
  error?: string;
}

/**
 * Export an installed skill as a `.skill` package. Rust opens the native
 * save dialog (user-authored destination, no grant) and forwards the path to
 * the canonical runtime `exportSkill` IPC, which writes the zip.
 */
export async function exportSkillToSaveDialog(
  connectionId: string,
  skillId: string,
  projectId?: string
): Promise<SkillExportOutcome> {
  const response = await invoke<unknown>("export_skill_to_save_dialog", {
    connectionId,
    skillId,
    ...(projectId ? { projectId } : {}),
    title: uiText("app.pickers.exportSkill"),
    filterName: uiText("app.pickers.skillFilter")
  });
  const result = actionResultOf(response);
  return {
    success: result.success === true,
    ...(result.cancelled === true ? { cancelled: true } : {}),
    ...(typeof result.outputPath === "string" ? { outputPath: result.outputPath } : {}),
    ...(typeof result.error === "string" ? { error: result.error } : {})
  };
}

export interface MokunBackupOutcome {
  success: boolean;
  cancelled?: boolean;
  error?: string;
  /** Set when the failure is about the password: ask for it, or say it is wrong. */
  errorCode?: string;
  encrypted?: boolean;
  fileCount?: number;
  bytes?: number;
  importedSessions?: number;
  skippedSessions?: number;
  copiedFiles?: number;
  projectStateFiles?: number;
  skippedProjectRoots?: string[];
  /** What the archive held that could not be read and was left out. */
  unreadableChats?: number;
  unreadableProjects?: number;
  unreadableWorkplans?: number;
  mode?: string;
  pendingFolderGrants?: RestoredFolderGrant[];
}

/** Zip export of the Mokun data folder (native save dialog → exportMokunBackup). */
export async function exportMokunBackupToSaveDialog(
  connectionId: string,
  options?: {
    defaultFilename?: string;
    includeLogs?: boolean;
    includeTraces?: boolean;
    includeLsp?: boolean;
    /** Seals the archive; handed straight to the runtime, never kept here. */
    password?: string;
  }
): Promise<MokunBackupOutcome> {
  const response = await invoke<unknown>("export_mokun_backup_to_save_dialog", {
    connectionId,
    title: uiText("app.pickers.exportData"),
    filterName: uiText("app.pickers.backupFilter"),
    ...(options?.defaultFilename ? { defaultFilename: options.defaultFilename } : {}),
    ...(options?.includeLogs === true ? { includeLogs: true } : {}),
    ...(options?.includeTraces === true ? { includeTraces: true } : {}),
    ...(options?.includeLsp === true ? { includeLsp: true } : {}),
    ...(options?.password ? { password: options.password } : {})
  });
  const result = actionResultOf(response);
  return {
    success: result.success === true,
    ...(result.cancelled === true ? { cancelled: true } : {}),
    ...(typeof result.error === "string" ? { error: result.error } : {}),
    ...(typeof result.errorCode === "string" ? { errorCode: result.errorCode } : {}),
    ...(result.encrypted === true ? { encrypted: true } : {}),
    ...(typeof result.fileCount === "number" ? { fileCount: result.fileCount } : {}),
    ...(typeof result.bytes === "number" ? { bytes: result.bytes } : {})
  };
}

/** Import a backup zip from a one-shot picker grant → importMokunBackup. */
export async function importMokunBackupFromGrant(
  connectionId: string,
  grantId: string,
  mode: "merge" | "replace" = "merge",
  password?: string
): Promise<MokunBackupOutcome> {
  const response = await invoke<unknown>("import_mokun_backup_from_grant", {
    connectionId,
    grantId,
    mode,
    ...(password ? { password } : {})
  });
  const result = actionResultOf(response);
  return {
    success: result.success === true,
    ...(typeof result.error === "string" ? { error: result.error } : {}),
    ...(typeof result.errorCode === "string" ? { errorCode: result.errorCode } : {}),
    ...(typeof result.importedSessions === "number"
      ? { importedSessions: result.importedSessions }
      : {}),
    ...(typeof result.skippedSessions === "number"
      ? { skippedSessions: result.skippedSessions }
      : {}),
    ...(typeof result.copiedFiles === "number" ? { copiedFiles: result.copiedFiles } : {}),
    ...(typeof result.projectStateFiles === "number"
      ? { projectStateFiles: result.projectStateFiles }
      : {}),
    ...(typeof result.unreadableChats === "number"
      ? { unreadableChats: result.unreadableChats }
      : {}),
    ...(typeof result.unreadableProjects === "number"
      ? { unreadableProjects: result.unreadableProjects }
      : {}),
    ...(typeof result.unreadableWorkplans === "number"
      ? { unreadableWorkplans: result.unreadableWorkplans }
      : {}),
    ...(Array.isArray(result.skippedProjectRoots)
      ? {
          skippedProjectRoots: result.skippedProjectRoots.filter(
            (root): root is string => typeof root === "string"
          )
        }
      : {}),
    ...(typeof result.mode === "string" ? { mode: result.mode } : {}),
    ...(Array.isArray(result.pendingFolderGrants)
      ? { pendingFolderGrants: readRestoredGrants(result.pendingFolderGrants) }
      : {})
  };
}

/**
 * Install a skill package from a one-shot file-picker grant. Rust consumes
 * the grant and forwards the resolved path to the canonical `installSkill`
 * IPC — the renderer never learns the path.
 */
export async function installSkillFromGrant(
  connectionId: string,
  grantId: string,
  scope?: "global" | "project",
  projectId?: string
): Promise<SkillInstallOutcome> {
  const response = await invoke<unknown>("install_skill_from_grant", {
    connectionId,
    grantId,
    ...(scope ? { scope } : {}),
    ...(projectId ? { projectId } : {})
  });
  const result = actionResultOf(response);
  return {
    success: result.success === true,
    ...(typeof result.skillId === "string" ? { skillId: result.skillId } : {}),
    ...(typeof result.skillName === "string" ? { skillName: result.skillName } : {}),
    ...(typeof result.error === "string" ? { error: result.error } : {})
  };
}
