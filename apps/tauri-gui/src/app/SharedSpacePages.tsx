/**
 * The Memory & search page of the Settings window. It always speaks for the shared chat space — the
 * chats that belong to no project — whatever project or tab is open behind the window: the panes are
 * the project panes, read and written through a port that names the space by id
 * (`use-project-panes.tsx`), so no ambient scope is involved.
 */

import type { JSX, ReactNode } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { CustomizePaneId, ProjectGroupSurface } from "../application/shell-modal.js";
import { SHARED_CHAT_PROJECT_ID } from "../domain/new-chat-target.js";
import {
  ProjectPaneBody,
  type ProjectPaneContent
} from "../features/settings/SettingsProjectGroup.js";
import type { GenericSettingsActions } from "../features/settings/GenericSettingsSection.js";
import { findSettingsNavEntry } from "../features/settings/settings-categories.js";
import { SETTINGS_PAGE_MAX_WIDTH } from "../features/settings/settings-metrics.js";
import { SHELL_MODAL_METRICS } from "../application/derived/shell-modal-metrics.js";
import { uiText } from "../i18n/ui-text.js";
import { PageSkeleton } from "../ui/primitives/PageSkeleton.js";
import { paletteFor, roleStyle, type ThemeMode } from "../ui/theme/tokens.js";
import { DataImportPage } from "./DataImportPage.js";
import { OnDeviceModelsSection } from "./OnDeviceModelsSection.js";
import { PageNote } from "./PageNote.js";
import { useProjectPanes, type PaneScope, type ProjectPaneEnv } from "./use-project-panes.js";

/** Each page and the project panes it shows, top to bottom. */
const PAGE_PANES = {
  memory: ["memory", "index"]
} as const satisfies Record<string, readonly CustomizePaneId[]>;

/** @provenance design: tall enough for a filter bar, a few rows and an empty state. */
const STACKED_PANE_MIN_HEIGHT = 380;

/** The Mac settings column: the reading width plus the inset each pane keeps on both sides. */
const PAGE_COLUMN_MAX_WIDTH = SETTINGS_PAGE_MAX_WIDTH + 2 * SHELL_MODAL_METRICS.contentInset;

const PAGE_SCOPE = { memory: "space" } as const satisfies Record<string, PaneScope>;

export type SharedSpacePageId = keyof typeof PAGE_PANES;

/** The chats that belong to no project, as a project the panes can be read for. */
export function sharedSpaceProject(projects: readonly ChatProjectSummary[]): {
  id: string;
  workspaceRoot: string | undefined;
} {
  const shared = projects.find(
    (project) => project.isSharedChatSpace === true || project.id === SHARED_CHAT_PROJECT_ID
  );
  return { id: shared?.id ?? SHARED_CHAT_PROJECT_ID, workspaceRoot: shared?.workspaceRoot };
}

export interface SharedSpaceInput {
  mode: ThemeMode;
  chatStore: ChatStore;
  env: ProjectPaneEnv;
  projects: readonly ChatProjectSummary[];
  /** The tab behind the window: Memory & search speaks for the chats' space, which Code has none of. */
  surface: ProjectGroupSurface;
  /** Closes Settings on the open code project's memory; null while none is open. */
  onOpenProjectMemory: (() => void) | null;
  /** Switches the window to the Chat tab, with Settings still open. */
  onOpenChatTab: () => void;
  /** Reads and writes the app-wide settings the Memory & search page opens with. */
  settingsActions: GenericSettingsActions;
  /** The runtime connection is up: right after a tab switch it is not, and the panes would load into the gap. */
  connected: boolean;
}

function SharedSpacePage(props: SharedSpaceInput & { page: SharedSpacePageId }): JSX.Element {
  // The on-device models are app-wide, so they open the page on every tab and in every state.
  if (props.page === "memory") {
    return (
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <OnDeviceModelsSection mode={props.mode} actions={props.settingsActions} />
        <SharedSpaceContent {...props} />
      </div>
    );
  }
  return <SharedSpaceContent {...props} />;
}

function SharedSpaceContent(props: SharedSpaceInput & { page: SharedSpacePageId }): JSX.Element {
  if (props.page === "memory" && props.surface === "code") {
    return (
      <PageNote
        mode={props.mode}
        text={uiText("settings.sharedMemoryCodeNote")}
        action={
          props.onOpenProjectMemory && {
            label: uiText("settings.sharedOpenProjectMemory"),
            run: props.onOpenProjectMemory
          }
        }
      />
    );
  }
  return props.connected ? <SharedSpaceBody {...props} /> : <PageSkeleton mode={props.mode} />;
}

function SharedSpaceBody(props: SharedSpaceInput & { page: SharedSpacePageId }): JSX.Element {
  const { page, mode } = props;
  const panes = useProjectPanes(
    props.env,
    props.chatStore,
    sharedSpaceProject(props.projects),
    PAGE_SCOPE[page]
  );
  const label = findSettingsNavEntry(page)?.label ?? page;
  // The switch already says memory is off: the empty list adds nothing.
  const paneContent = (pane: string): ProjectPaneContent | undefined => {
    const content = panes.content[pane as CustomizePaneId];
    return pane === "memory" && panes.memoryOn !== true && content
      ? { settings: content.settings }
      : content;
  };
  const panesOfPage = PAGE_PANES[page];
  const stacked = panesOfPage.length > 1;
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        ...(stacked ? { overflowY: "auto" } : {})
      }}
    >
      {/* One content column, as on the Mac: subtitle, cards, toolbar and lists share its edges. */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          width: "100%",
          maxWidth: PAGE_COLUMN_MAX_WIDTH,
          display: "flex",
          flexDirection: "column"
        }}
      >
        {panesOfPage.map((pane) => (
          <div
            key={pane}
            style={{
              display: "flex",
              flexDirection: "column",
              // Stacked panes keep a readable list height; the page scrolls instead of squeezing them.
              ...(stacked
                ? {
                    flex: paneContent(pane)?.resource
                      ? `1 0 ${STACKED_PANE_MIN_HEIGHT}px`
                      : "0 0 auto"
                  }
                : { flex: 1, minHeight: 0 })
            }}
          >
            {stacked ? <PaneHeading mode={mode} pane={pane} /> : null}
            <ProjectPaneBody mode={mode} name={label} content={paneContent(pane)} />
          </div>
        ))}
      </div>
    </div>
  );
}

function PaneHeading({ mode, pane }: { mode: ThemeMode; pane: string }): JSX.Element {
  return (
    <h3
      style={{
        margin: 0,
        padding: `4px ${SHELL_MODAL_METRICS.contentInset}px 8px`,
        ...roleStyle("sectionTitle"),
        color: paletteFor(mode).ink
      }}
    >
      {uiText(pane === "memory" ? "settings.sharedMemoryHeading" : "settings.sharedSearchHeading")}
    </h3>
  );
}

/** The window's page bodies that speak for the chats of no project, keyed by category id. */
export function sharedSpaceSections(input: SharedSpaceInput): Record<string, ReactNode> {
  return {
    ...Object.fromEntries(
      (Object.keys(PAGE_PANES) as SharedSpacePageId[]).map((page) => [
        page,
        <SharedSpacePage key={page} page={page} {...input} />
      ])
    ),
    dataImport: <DataImportPage key="dataImport" {...input} />
  };
}

/** The pages that own their scrolling like Providers: a settings card above a list that fills the rest. */
export const SHARED_SPACE_PAGE_IDS: readonly string[] = [...Object.keys(PAGE_PANES), "dataImport"];
