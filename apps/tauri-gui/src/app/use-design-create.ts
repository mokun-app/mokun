/**
 * New designs and the design-system library (out of `use-design-tab.tsx`):
 * create a design project from the start page (the project's own runtime
 * sends the brief — CLI `design-brief-delivery.ts`), import or remove a
 * library system. One error line for the tab, scoped to where it happened;
 * nothing here decides, and a runtime reason is shown as the runtime worded it.
 */

import { useCallback, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import type { DesignImportNotes } from "../domain/design-import-notes.js";
import type { NewDesignInput } from "../features/design/DesignOverview.js";
import type { BriefFilesPort, DesignSystemImportPort } from "./use-design-tab.js";
import { ipcFailure } from "./use-design-preview-actions.js";
import { useDesignSystemImport } from "./use-design-system-import.js";
import { useDesignSystemLibraryActions } from "./use-design-system-library-actions.js";
import { uiText } from "../i18n/ui-text.js";

/** Project name from the brief: its first line, cut on a grapheme boundary. */
export function designNameFromBrief(brief: string, maxGraphemes = 48): string {
  const line = brief.trim().split(/\r?\n/)[0]?.trim() ?? "";
  const graphemes = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(line)];
  if (graphemes.length <= maxGraphemes) return line || uiText("app.design.defaultName");
  return `${graphemes
    .slice(0, maxGraphemes - 1)
    .map((g) => g.segment)
    .join("")
    .trimEnd()}…`;
}

export interface DesignCreate {
  creating: boolean;
  importing: boolean;
  /** The tab's error line for the screen showing now (overview or the open design). */
  error: string | null;
  setError: (error: string | null) => void;
  /** The new project's id, null when it was not created (the reason is `error`). */
  create: (design: NewDesignInput) => Promise<string | null>;
  /** A project the host created (a set-up design system): its notes, then open it. */
  adopt: (projectId: string, notes: readonly string[]) => Promise<void>;
  importDesignSystem: (directory: boolean) => Promise<string | null>;
  /** What the last import could not carry over, until dismissed; null when it carried everything. */
  importNotes: DesignImportNotes | null;
  dismissImportNotes: () => void;
  removeDesignSystem: (id: string) => void;
  /** Gives an imported system another title; false when the runtime refused (the reason is `error`). */
  renameDesignSystem: (id: string, title: string) => Promise<boolean>;
}

export function useDesignCreate(input: {
  chatStore: ChatStore;
  connectionId: string | null;
  /** The open design (null on the overview): an error belongs to the screen it came from. */
  openProjectId: string | null;
  refreshProjects: () => Promise<void>;
  reloadPack: () => Promise<void>;
  openProject: (projectId: string) => void;
  designSystemImport?: DesignSystemImportPort | undefined;
  briefFiles?: BriefFilesPort | undefined;
  /** A renamed system's catalog pictures are drawn from its title: they load again. */
  forgetSystemPictures?: ((id: string) => void) | undefined;
}): DesignCreate {
  const { chatStore, connectionId, openProjectId, refreshProjects, reloadPack, openProject } =
    input;
  const { designSystemImport, briefFiles, forgetSystemPictures } = input;
  const [creating, setCreating] = useState(false);
  const [scoped, setScoped] = useState<{ message: string; scope: string | null } | null>(null);
  const openRef = useRef(openProjectId);
  openRef.current = openProjectId;
  const error = scoped && scoped.scope === openProjectId ? scoped.message : null;
  const setError = useCallback(
    (message: string | null): void =>
      setScoped(message === null ? null : { message, scope: openRef.current }),
    []
  );

  const projectOpen = useCallback((): boolean => openRef.current !== null, []);
  const { importing, importDesignSystem, importNotes, dismissImportNotes } = useDesignSystemImport({
    designSystemImport,
    connectionId,
    reloadPack,
    setError,
    projectOpen
  });

  const { removeDesignSystem, renameDesignSystem } = useDesignSystemLibraryActions({
    chatStore,
    reloadPack,
    setError,
    forgetSystemPictures
  });

  // A project created here or host-side: its notes (shown in the open project's
  // bar, so opening it never wipes them), then open it.
  const adopt = useCallback(
    async (projectId: string, notes: readonly string[]): Promise<void> => {
      setScoped(notes.length > 0 ? { message: notes.join(" · "), scope: projectId } : null);
      await refreshProjects();
      openProject(projectId);
    },
    [refreshProjects, openProject]
  );

  const create = useCallback(
    async (design: NewDesignInput): Promise<string | null> => {
      setCreating(true);
      setError(null);
      try {
        const outcome = await chatStore.executeRaw("createChatProject", {
          name: designNameFromBrief(design.name?.trim() || design.brief),
          summary: design.brief,
          brief: design.brief,
          design: {
            outputType: design.outputType,
            ...(design.template ? { template: design.template } : {}),
            ...(design.designSystem ? { designSystem: design.designSystem } : {}),
            ...(design.folderId ? { folderId: design.folderId } : {})
          }
        });
        const created =
          outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result.project : null;
        if (!isRecord(created) || typeof created.id !== "string") {
          throw new Error(ipcFailure(outcome) ?? uiText("app.design.notCreated"));
        }
        const projectId = created.id;
        // Files go into the project before its runtime starts, which sends them with the brief.
        const refused: string[] = [];
        for (const file of design.files ?? []) {
          const attached =
            briefFiles && connectionId
              ? await briefFiles
                  .attach(connectionId, projectId, file.grantId)
                  .catch((cause: unknown) => ({
                    success: false,
                    error: unknownErrorMessage(cause)
                  }))
              : { success: false, error: undefined };
          if (!attached.success) {
            refused.push(attached.error ? `${file.name} (${attached.error})` : file.name);
          }
        }
        await adopt(
          projectId,
          refused.length > 0
            ? [uiText("app.design.notSentWithBrief", { files: refused.join(", ") })]
            : []
        );
        return projectId;
      } catch (cause) {
        setError(unknownErrorMessage(cause));
        return null;
      } finally {
        setCreating(false);
      }
    },
    [chatStore, briefFiles, connectionId, adopt, setError]
  );

  return {
    creating,
    importing,
    error,
    setError,
    create,
    adopt,
    importDesignSystem,
    importNotes,
    dismissImportNotes,
    removeDesignSystem,
    renameDesignSystem
  };
}
