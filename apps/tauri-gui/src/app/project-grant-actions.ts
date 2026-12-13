/**
 * Project document/read-only-path grant actions (Swift ProjectsDetail add
 * affordances): the native picker grant is consumed in Rust and forwarded to
 * the canonical runtime actions — the renderer never learns the path.
 * A successful grant is a project mutation like any other, so it reports
 * through `onMutated` (the live-runtime refresh). A folder is confirmed with
 * its indexing plan first (`confirmFolderIndex`). Extracted from `App.tsx`.
 */

import {
  attachProjectDocumentFromGrant,
  attachProjectReadOnlyPathFromGrant,
  pickChatAttachments,
  pickDirectory,
  pickFile
} from "../infrastructure/tauri/desktop-bridge.js";
import {
  addProjectLibraryFileFromGrant,
  setProjectWorkingFolderFromGrant
} from "../infrastructure/tauri/project-grant-bridge.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";
import type { ConfirmFolderIndex } from "./use-folder-index-confirm.js";

/** What choosing a project's working folder came to: null when the pick was cancelled or declined. */
export type WorkingFolderOutcome = { ok: true } | { ok: false; error?: string } | null;

/** What adding files to a project's files said, file by file. */
export interface LibraryAddOutcome {
  added: number;
  refusals: Array<{ name: string; reason: string }>;
}

export interface ProjectGrantActions {
  attachPath: (projectId: string) => Promise<void>;
  attachDocument: (projectId: string) => Promise<void>;
  /** The project's working folder, from the native folder picker. */
  chooseWorkingFolder: (projectId: string) => Promise<WorkingFolderOutcome>;
  /** Files from the native picker, copied into the project's files; null without a connection. */
  addLibraryFiles: (projectId: string) => Promise<LibraryAddOutcome | null>;
  /** Files an OS drop issued grants for (`chat-drop-bridge`), copied the same way. */
  addDroppedLibraryFiles: (
    projectId: string,
    grants: ReadonlyArray<{ grantId: string; name: string }>
  ) => Promise<LibraryAddOutcome | null>;
}

/** One runtime call per file, in turn; a refusal is kept with the file's name. */
async function addLibraryGrants(
  connectionId: string,
  projectId: string,
  grants: ReadonlyArray<{ grantId: string; name: string }>
): Promise<LibraryAddOutcome> {
  const outcome: LibraryAddOutcome = { added: 0, refusals: [] };
  for (const grant of grants) {
    const result = await addProjectLibraryFileFromGrant(
      connectionId,
      projectId,
      grant.grantId
    ).catch((error: unknown) => ({ ok: false as const, error: unknownErrorMessage(error) }));
    if (result.ok) outcome.added += 1;
    else outcome.refusals.push({ name: grant.name, reason: result.error ?? "" });
  }
  return outcome;
}

export function projectGrantActions(
  connectionId: string | null | undefined,
  onMutated: (projectId: string) => void,
  confirmFolderIndex?: ConfirmFolderIndex
): ProjectGrantActions {
  return {
    addLibraryFiles: async (projectId) => {
      if (!connectionId) return null;
      const picked = await pickChatAttachments(uiText("library.addFilesPrompt")).catch(() => []);
      if (picked.length === 0) return null;
      return addLibraryGrants(connectionId, projectId, picked);
    },
    addDroppedLibraryFiles: async (projectId, grants) =>
      connectionId ? addLibraryGrants(connectionId, projectId, grants) : null,
    attachPath: async (projectId) => {
      const picked = await pickDirectory({
        title: uiText("app.pickers.readOnlyFolder"),
        purpose: "projectReadOnlyPath"
      }).catch(() => null);
      if (picked?.grantId && connectionId) {
        // A read-only folder is indexed: confirm what that costs before it joins the project.
        const confirmed =
          !confirmFolderIndex ||
          (await confirmFolderIndex({
            grantId: picked.grantId,
            purpose: "projectReadOnlyPath",
            name: picked.name
          }));
        if (!confirmed) return;
        const attached = await attachProjectReadOnlyPathFromGrant(
          connectionId,
          projectId,
          picked.grantId,
          picked.name
        );
        if (attached) onMutated(projectId);
      }
    },
    chooseWorkingFolder: async (projectId) => {
      if (!connectionId) return null;
      const picked = await pickDirectory({
        title: uiText("projectHome.pickFolder"),
        purpose: "workingFolder"
      }).catch(() => null);
      if (!picked?.grantId) return null;
      // The folder is indexed from here on: say what that costs before it is set.
      const confirmed =
        !confirmFolderIndex ||
        (await confirmFolderIndex({
          grantId: picked.grantId,
          purpose: "workingFolder",
          name: picked.name
        }));
      if (!confirmed) return null;
      const outcome = await setProjectWorkingFolderFromGrant(
        connectionId,
        projectId,
        picked.grantId
      ).catch(() => ({ ok: false as const }));
      if (outcome.ok) onMutated(projectId);
      return outcome;
    },
    attachDocument: async (projectId) => {
      const picked = await pickFile({
        title: uiText("app.pickers.document"),
        extensions: ["txt", "md", "pdf", "docx", "json", "csv", "html"],
        purpose: "projectDocument"
      }).catch(() => null);
      if (picked && connectionId) {
        const attached = await attachProjectDocumentFromGrant(
          connectionId,
          projectId,
          picked.grantId,
          picked.name
        );
        if (attached) onMutated(projectId);
      }
    }
  };
}
