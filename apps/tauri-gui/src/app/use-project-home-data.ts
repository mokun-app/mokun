/**
 * What a chat project's home edits: its record's detail (instructions, documents, read-only paths,
 * memory links), the three text fields that save as they are typed (`use-project-drafts.ts`) and every
 * other change — look, pin, design system, linked memories, sources, working folder — as one
 * runtime-owned call each. Nothing here focuses or creates a chat.
 */

import { useCallback, useEffect, useState } from "react";
import { showToast } from "../application/toast-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";
import { openManagedPath } from "../infrastructure/tauri/desktop-bridge.js";
import {
  useProjectDrafts,
  type ProjectDrafts
} from "../features/project-home/use-project-drafts.js";
import type { WorkingFolderControls } from "../features/project-home/ProjectSettingsSections.js";
import type { AppCommands } from "./use-app-commands.js";
import type { ProjectGrantActions } from "./project-grant-actions.js";
import type { ChatStore } from "../application/chat-store.js";

type Detail = Awaited<ReturnType<AppCommands["getProject"]>>;

export interface ProjectHomeData {
  detail: Detail;
  drafts: ProjectDrafts;
  selectIcon: (iconId: string) => void;
  selectColor: (colorId: string) => void;
  togglePinned: () => void;
  selectDesignSystem: (systemId: string | null) => void;
  toggleMemoryLink: (otherId: string) => void;
  addDocument: () => void;
  addPath: () => void;
  removePath: (path: string) => void;
  workingFolder: WorkingFolderControls;
}

/** The most memories one project may link. @provenance contract (the runtime's own limit) */
const MAX_MEMORY_LINKS = 8;

export function useProjectHomeData(input: {
  project: ChatProjectSummary;
  commands: AppCommands;
  grants: ProjectGrantActions;
  chatStore: ChatStore;
}): ProjectHomeData {
  const { project, commands, grants, chatStore } = input;
  const { getProject, updateProject, refreshProjects } = commands;
  const [detail, setDetail] = useState<Detail>(null);
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderRefusal, setFolderRefusal] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    setDetail(await getProject(project.id).catch(() => null));
  }, [getProject, project.id]);
  // The runtime folds an agent's manifest edits into the record: its stamp says to read again.
  useEffect(() => {
    void reload();
  }, [reload, project.updatedAt]);

  const failed = useCallback((error: unknown): void => {
    showToast(`${uiText("projectHome.updateFailed")} ${unknownErrorMessage(error)}`, {
      isError: true
    });
  }, []);
  const update = useCallback(
    (
      changes: Parameters<AppCommands["updateProject"]>[0] extends infer P
        ? Omit<P & object, "id">
        : never
    ) => {
      void updateProject({ id: project.id, ...changes })
        .then(reload)
        .catch(failed);
    },
    [updateProject, project.id, reload, failed]
  );

  const drafts = useProjectDrafts({
    stored: {
      name: project.name,
      summary: project.summary ?? "",
      instructions: detail?.instructions ?? ""
    },
    save: async (changes) => {
      await updateProject({ id: project.id, ...changes });
      await reload();
    }
  });

  const afterSources = useCallback(async (): Promise<void> => {
    await refreshProjects();
    await reload();
  }, [refreshProjects, reload]);
  const memoryLinks = detail?.memoryLinks ?? [];

  const workingFolder: WorkingFolderControls = {
    busy: folderBusy,
    refusal: folderRefusal,
    onChoose: () => {
      setFolderBusy(true);
      setFolderRefusal(null);
      void grants
        .chooseWorkingFolder(project.id)
        .then(async (outcome) => {
          if (outcome && !outcome.ok) {
            setFolderRefusal(outcome.error ?? uiText("projectHome.folderFailed"));
          }
          await refreshProjects();
        })
        .finally(() => setFolderBusy(false));
    },
    onReveal: () => {
      if (project.workingFolder)
        void openManagedPath(project.workingFolder.path, true).catch(() => {});
    },
    onRemove: () => {
      setFolderBusy(true);
      setFolderRefusal(null);
      void chatStore
        .executeRaw("setChatProjectWorkingFolder", { id: project.id, path: null })
        .then(refreshProjects)
        .finally(() => setFolderBusy(false));
    }
  };

  return {
    detail,
    drafts,
    selectIcon: (icon) => update({ icon }),
    selectColor: (color) => update({ color }),
    togglePinned: () => update({ pinned: project.pinned !== true }),
    selectDesignSystem: (designSystem) => update({ designSystem }),
    toggleMemoryLink: (otherId) => {
      const linked = memoryLinks.includes(otherId);
      if (!linked && memoryLinks.length >= MAX_MEMORY_LINKS) return;
      update({
        memoryLinks: linked ? memoryLinks.filter((id) => id !== otherId) : [...memoryLinks, otherId]
      });
    },
    addDocument: () => void grants.attachDocument(project.id).then(afterSources).catch(failed),
    addPath: () => void grants.attachPath(project.id).then(afterSources).catch(failed),
    removePath: (path) =>
      void commands.removeProjectReadOnlyPath(project.id, path).then(afterSources).catch(failed),
    workingFolder
  };
}
