/**
 * Design folder (UI: "Project") commands: create, rename, pin, design system,
 * delete, attach a read-only source, and move a design in or out. Not
 * session-scoped — the runtime owns every rule (membership, system
 * materialization, loose designs after a delete); a refusal lands in the
 * tab's one error line and a success re-reads the project list.
 */

import { useMemo } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { readDesignFolder } from "../domain/design-folder.js";
import { isRecord } from "../domain/is-record.js";
import { designRequest } from "./design-request.js";
import { uiText } from "../i18n/ui-text.js";

export interface DesignFolderCommands {
  /** The new folder's id; null when it was not created (the reason is the tab's error). */
  create: (input: { name: string; designSystem?: string }) => Promise<string | null>;
  rename: (folderId: string, name: string) => Promise<boolean>;
  setPinned: (folderId: string, pinned: boolean) => Promise<boolean>;
  /** A pack or library system id; null clears it (members keep their copies). */
  setDesignSystem: (folderId: string, designSystem: string | null) => Promise<boolean>;
  /** Its designs become loose; nothing of theirs is deleted. */
  remove: (folderId: string) => Promise<boolean>;
  /** `folderId` null makes the design loose. */
  moveDesign: (designId: string, folderId: string | null) => Promise<boolean>;
  /** A design with its own system follows its folder's again. */
  useFolderSystem: (design: ChatProjectSummary) => Promise<boolean>;
}

export function useDesignFolderCommands(input: {
  chatStore: ChatStore;
  refreshProjects: () => Promise<void>;
  setError: (error: string | null) => void;
}): DesignFolderCommands {
  const { chatStore, refreshProjects, setError } = input;
  return useMemo(() => {
    const run = designRequest({ chatStore, refreshProjects, setError });
    const ok = async (
      method: string,
      params: Record<string, unknown>,
      failure: string
    ): Promise<boolean> => (await run(method, params, failure)) !== null;
    return {
      create: async ({ name, designSystem }) => {
        const result = await run(
          "createDesignFolder",
          { name, ...(designSystem ? { designSystem } : {}) },
          uiText("designFolders.failure.created")
        );
        return isRecord(result) ? (readDesignFolder(result.folder)?.id ?? null) : null;
      },
      rename: (folderId, name) =>
        ok("updateDesignFolder", { id: folderId, name }, uiText("designFolders.failure.renamed")),
      setPinned: (folderId, pinned) =>
        ok("updateDesignFolder", { id: folderId, pinned }, uiText("designFolders.failure.pinned")),
      setDesignSystem: (folderId, designSystem) =>
        ok(
          "updateDesignFolder",
          { id: folderId, designSystem },
          uiText("designFolders.failure.system")
        ),
      remove: (folderId) =>
        ok("deleteDesignFolder", { id: folderId }, uiText("designFolders.failure.deleted")),
      moveDesign: (designId, folderId) =>
        ok("moveDesignToFolder", { id: designId, folderId }, uiText("designFolders.failure.moved")),
      useFolderSystem: (design) =>
        ok(
          "updateChatProject",
          {
            id: design.id,
            design: {
              outputType: design.design?.outputType,
              ...(design.design?.template ? { template: design.design.template } : {}),
              ownDesignSystem: false
            }
          },
          uiText("designFolders.failure.system")
        )
    };
  }, [chatStore, refreshProjects, setError]);
}
