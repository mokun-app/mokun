/**
 * The one shell dialog (Swift `ShellModalHost.content(for:)`): Settings over
 * the still-mounted chat (or a Chat-tab page). `App.tsx` decides whether it is
 * open (`AppShellState.modal`); this component maps the landing to the window.
 */

import { providerSearchHits } from "../features/providers/provider-search.js";
import type { JSX } from "react";
import { landingForSurface, type SettingsLanding } from "../application/settings-destination.js";
import {
  CHAT_PANES,
  type CustomizePaneId,
  type ProjectGroupSurface,
  type ShellModal
} from "../application/shell-modal.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { ShellModalHost } from "../features/shell/ShellModal.js";
import { SettingsView } from "../features/settings/SettingsView.js";
import { SETTINGS_DIALOG_MAX_WIDTH } from "../features/settings/settings-metrics.js";
import type { SettingsSurface } from "./use-settings-surface.js";
import type { CustomizeSurface } from "./use-customize-surface.js";
import { uiText } from "../i18n/ui-text.js";
import {
  SHARED_SPACE_PAGE_IDS,
  sharedSpaceSections,
  type SharedSpaceInput
} from "./SharedSpacePages.js";

export interface AppShellModalProps {
  mode: ThemeMode;
  modal: ShellModal;
  surface: ProjectGroupSurface;
  onDismiss: () => void;
  settings: {
    surface: SettingsSurface;
    landing: SettingsLanding;
    query: string;
    onQueryChange: (query: string) => void;
    onLand: (landing: SettingsLanding) => void;
  };
  project: {
    surface: CustomizeSurface;
    /** The name the sidebar header shows; null while no project is open. */
    name: string | null;
    /** Opens a pane on the project's home (only the Design tab keeps a project group here). */
    onOpenHomePane: (pane: CustomizePaneId) => void;
  };
  /** What the shared-space pages (Skills, Connectors, Memory & search) read through. */
  sharedSpace: Omit<SharedSpaceInput, "mode" | "surface">;
}

export function AppShellModal({
  mode,
  modal,
  surface,
  onDismiss,
  settings,
  project,
  sharedSpace
}: AppShellModalProps): JSX.Element {
  return (
    <ShellModalHost
      mode={mode}
      label={uiText("app.modal.settings")}
      maxWidth={SETTINGS_DIALOG_MAX_WIDTH}
      pageKey={modal.kind}
      onDismiss={onDismiss}
    >
      <SettingsView
        mode={mode}
        categories={settings.surface.categories}
        landing={landingForSurface(settings.landing, surface)}
        onLand={settings.onLand}
        query={settings.query}
        onQueryChange={settings.onQueryChange}
        sections={{
          ...settings.surface.sections,
          ...sharedSpaceSections({ mode, surface, ...sharedSpace })
        }}
        fullBleed={["providers", ...SHARED_SPACE_PAGE_IDS]}
        // The code project's memory note beside its button says it once.
        noSubtitle={surface === "code" ? ["memory"] : []}
        extraHits={providerSearchHits(settings.query, settings.surface.providerNames)}
        project={{
          name: project.name,
          panes: surface === "design" ? project.surface.panes : [],
          content: project.surface.content,
          home:
            surface === "design"
              ? undefined
              : {
                  panes:
                    surface === "chat" ? CHAT_PANES : project.surface.panes.map((pane) => pane.id),
                  onOpen: project.onOpenHomePane
                }
        }}
        onClose={onDismiss}
      />
    </ShellModalHost>
  );
}
