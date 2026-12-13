/**
 * The Design tab's start page node, out of `use-design-tab.tsx`: the overview
 * (brief composer, templates, library) or, while a system is being set up, its
 * guided form. Every rule lives in the runtime; this wires the tab's owners to
 * the page's props.
 */

import { useCallback, type Dispatch, type JSX, type ReactNode, type SetStateAction } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import type { ChatStore } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import {
  readDesignSystemPreview,
  type DesignCoverView,
  type DesignPackView,
  type DesignSystemPreviewView
} from "../domain/design-catalog.js";
import { DESIGN_SYSTEM_OUTPUT_TYPE } from "../domain/design-setup.js";
import { DesignOverview } from "../features/design/DesignOverview.js";
import type { DesignProjectMenus } from "../features/design/DesignProjectActions.js";
import { DesignSystemSetup } from "../features/design/DesignSystemSetup.js";
import type { useDesignCatalogPreviews } from "./use-design-catalog-previews.js";
import type { DesignCreate } from "./use-design-create.js";
import type { DesignFolders } from "./use-design-folders.js";
import type { useDesignSetup } from "./use-design-setup.js";
import type { BriefFilesPort, DesignSystemImportPort } from "./use-design-tab.js";

export function useDesignOverview(input: {
  chatStore: ChatStore;
  /** Its theme, and the draft it hands the brief (onboarding's "Try one"). */
  shell: AppShellState;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  /** The overview is due (the Design tab with no design open). */
  show: boolean;
  pack: DesignPackView;
  designProjects: ChatProjectSummary[];
  covers: Readonly<Record<string, DesignCoverView | null>>;
  catalogPreview: ReturnType<typeof useDesignCatalogPreviews>["preview"];
  created: DesignCreate;
  setup: ReturnType<typeof useDesignSetup>;
  /** Whether the host has native pickers for the guided setup's sources. */
  canPickSetupFiles: boolean;
  folders: DesignFolders;
  menus: DesignProjectMenus;
  onToggleStar: (project: ChatProjectSummary) => void;
  openProject: (projectId: string) => void;
  designSystemImport: DesignSystemImportPort | undefined;
  briefFiles: BriefFilesPort | undefined;
  modelPicker: ReactNode;
}): JSX.Element | null {
  const { chatStore, shell, setShell, pack, created, setup, folders } = input;
  const theme = shell.theme;
  const titlesKey = pack.designSystems.map((system) => system.title).join("\u0000");
  const loadSystemPreview = useCallback(
    async (id: string): Promise<DesignSystemPreviewView | null> => {
      const outcome = await chatStore.executeRaw("getDesignSystemPreview", { id });
      return outcome.kind === "ok" ? readDesignSystemPreview(outcome.result) : null;
    },
    // A rename reloads the catalog: the open specimen is drawn from the new title.
    [chatStore, titlesKey]
  );
  if (!input.show) return null;
  if (setup.open) {
    return <DesignSystemSetup mode={theme} setup={setup} canPickFiles={input.canPickSetupFiles} />;
  }
  // Set up a design system only where the catalog has the type.
  const canSetUp = pack.outputTypes.some((type) => type.id === DESIGN_SYSTEM_OUTPUT_TYPE);
  return (
    <DesignOverview
      mode={theme}
      pack={pack}
      projects={input.designProjects}
      covers={input.covers}
      catalogPreview={input.catalogPreview}
      creating={created.creating}
      error={created.error}
      onCreate={(next) =>
        created.create(next).then((id) => {
          if (id) folders.clearStartFolder();
          return id;
        })
      }
      folder={folders.startFolder}
      onClearFolder={folders.clearStartFolder}
      focusRequest={folders.focusRequest}
      importing={created.importing}
      importNotes={created.importNotes}
      onDismissImportNotes={created.dismissImportNotes}
      onRemoveDesignSystem={created.removeDesignSystem}
      onRenameDesignSystem={created.renameDesignSystem}
      {...(input.designSystemImport ? { onImportDesignSystem: created.importDesignSystem } : {})}
      onOpen={input.openProject}
      onProjectMenu={input.menus.openMenu}
      onToggleStar={input.onToggleStar}
      {...(input.briefFiles ? { onPickBriefFiles: input.briefFiles.pick } : {})}
      loadSystemPreview={loadSystemPreview}
      modelPicker={input.modelPicker}
      briefSeed={shell.composerSeed}
      onBriefSeedTaken={() => setShell((prev) => ({ ...prev, composerSeed: null }))}
      {...(canSetUp ? { onSetUpDesignSystem: setup.start } : {})}
    />
  );
}
