/** The menu and the delete confirm of a Chat tree project row; the app does the work, this asks. */

import { useState, type JSX } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { showToast } from "../../application/toast-store.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { steppedIds } from "../../application/project-order.js";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { ProjectDeleteDialog } from "../projects/ProjectDeleteDialog.js";
import { projectDeletable } from "../projects/project-rules.js";
import { chatProjectMenuEntries } from "./chat-project-menu.js";
import type { ChatTreeConfig } from "./ChatProjectTree.js";

export interface ChatProjectActions {
  open: (project: ChatProjectSummary, x: number, y: number) => void;
  layer: JSX.Element | null;
}

export function useChatProjectActions(
  mode: ThemeMode,
  config: ChatTreeConfig | undefined,
  /** The menu of a project's own home leaves out "Project Settings…". */
  options: { settings: boolean } = { settings: true }
): ChatProjectActions {
  const [menu, setMenu] = useState<{ project: ChatProjectSummary; x: number; y: number } | null>(
    null
  );
  const [candidate, setCandidate] = useState<ChatProjectSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async (project: ChatProjectSummary): Promise<void> => {
    if (!config || busy) return;
    setBusy(true);
    try {
      await config.onDeleteProject(project);
      setCandidate(null);
    } catch (error) {
      setCandidate(null);
      showToast(uiText("projects.page.deleteIncomplete", { error: unknownErrorMessage(error) }), {
        isError: true
      });
    } finally {
      setBusy(false);
    }
  };

  const stepper = (project: ChatProjectSummary, step: -1 | 1): (() => void) | undefined => {
    const ids = config ? steppedIds(config.projects, project.id, step) : null;
    return config && ids ? () => void config.onReorderProjects(ids) : undefined;
  };

  const layer =
    config && (menu || candidate) ? (
      <>
        {menu ? (
          <ContextMenu
            mode={mode}
            label={uiText("chatTree.projectActions")}
            x={menu.x}
            y={menu.y}
            onClose={() => setMenu(null)}
            entries={chatProjectMenuEntries(menu.project, {
              newChat: options.settings ? () => config.onNewChatIn(menu.project) : undefined,
              newAutomation: () => config.onNewAutomationIn(menu.project),
              settings: options.settings
                ? () => config.onOpenProjectSettings(menu.project)
                : undefined,
              togglePin: () => config.onTogglePin(menu.project),
              moveUp: stepper(menu.project, -1),
              moveDown: stepper(menu.project, 1),
              archive: () => void config.onArchiveProject(menu.project),
              reveal: () => config.onRevealStorage(menu.project),
              copyPath: () => config.onCopyStoragePath(menu.project),
              remove: projectDeletable(menu.project, config.projects)
                ? () => setCandidate(menu.project)
                : undefined
            })}
          />
        ) : null}
        {candidate ? (
          <ProjectDeleteDialog
            mode={mode}
            name={candidate.name}
            busy={busy}
            onCancel={() => setCandidate(null)}
            onConfirm={() => void remove(candidate)}
          />
        ) : null}
      </>
    ) : null;
  return { open: (project, x, y) => setMenu({ project, x, y }), layer };
}
