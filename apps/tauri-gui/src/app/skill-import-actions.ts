/**
 * Skill package import (Swift fileImporter): the native file-picker grant is
 * consumed in Rust (`install_skill_from_grant`) and the resolved path goes to
 * the canonical runtime `installSkill` IPC — the renderer never learns the
 * path. Extracted from `App.tsx` to keep the container under the
 * structural-debt trigger.
 */

import {
  exportSkillToSaveDialog,
  installSkillFromGrant,
  pickFile,
  type SkillExportOutcome,
  type SkillInstallOutcome
} from "../infrastructure/tauri/desktop-bridge.js";
import { uiText } from "../i18n/ui-text.js";

export interface SkillImportActions {
  installPackage: (scope: "global" | "project") => Promise<SkillInstallOutcome>;
  exportSkill: (skillId: string) => Promise<SkillExportOutcome>;
}

/** `projectId`: the skills of that chat project (native resolves it to the project), else the focused one's. */
export function skillImportActions(
  connectionId: string | null | undefined,
  projectId?: string
): SkillImportActions {
  return {
    installPackage: async (scope) => {
      const picked = await pickFile({
        title: uiText("app.pickers.skillPackage"),
        extensions: ["skill", "zip", "md"],
        purpose: "open"
      }).catch(() => null);
      if (!picked?.grantId || !connectionId) {
        return { success: false, error: uiText("app.errors.noFileSelected") };
      }
      return installSkillFromGrant(connectionId, picked.grantId, scope, projectId);
    },
    exportSkill: async (skillId) => {
      if (!connectionId) return { success: false, error: uiText("app.errors.notConnected") };
      return exportSkillToSaveDialog(connectionId, skillId, projectId);
    }
  };
}
