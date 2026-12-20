/**
 * The Skills and Connectors pages: destinations in the chat column's place (sidebar rows below
 * Automations). They always speak for the app — every chat, whatever project or tab is open — so the
 * panes read and write through the app-scoped port (`use-project-panes.tsx`); a project's own
 * switches are its home's section.
 */

import type { JSX } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { SHELL_MODAL_METRICS } from "../application/derived/shell-modal-metrics.js";
import type { CustomizePaneId } from "../application/shell-modal.js";
import { DestinationPage } from "../features/shell/DestinationPage.js";
import { ProjectPaneBody } from "../features/settings/SettingsProjectGroup.js";
import { uiText } from "../i18n/ui-text.js";
import { PageSkeleton } from "../ui/primitives/PageSkeleton.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { sharedSpaceProject } from "./SharedSpacePages.js";
import { useProjectPanes, type ProjectPaneEnv } from "./use-project-panes.js";

export type AppResourcePageId = "skills" | "connectors";

const PAGES = {
  skills: {
    pane: "skills",
    title: () => uiText("skills.page.title"),
    subtitle: () => uiText("skills.page.description")
  },
  connectors: {
    pane: "mcp",
    title: () => uiText("mcp.page.title"),
    subtitle: () => uiText("mcp.page.description")
  }
} as const satisfies Record<
  AppResourcePageId,
  { pane: CustomizePaneId; title: () => string; subtitle: () => string }
>;

export interface AppResourcePageProps {
  mode: ThemeMode;
  page: AppResourcePageId;
  chatStore: ChatStore;
  env: ProjectPaneEnv;
  projects: readonly ChatProjectSummary[];
  /** The runtime connection is up: right after a tab switch it is not, and the panes would load into the gap. */
  connected: boolean;
}

function AppResourceBody({
  mode,
  page,
  chatStore,
  env,
  projects
}: Omit<AppResourcePageProps, "connected">): JSX.Element {
  const panes = useProjectPanes(env, chatStore, sharedSpaceProject(projects), "app");
  const { pane, title } = PAGES[page];
  return (
    <div
      style={{
        // The panes carry the settings window's own side inset; the page column already insets them.
        margin: `0 -${SHELL_MODAL_METRICS.contentInset}px`,
        flex: 1,
        minHeight: 0,
        display: "flex",
        flexDirection: "column"
      }}
    >
      <ProjectPaneBody mode={mode} name={title()} content={panes.content[pane]} />
    </div>
  );
}

export function AppResourcePage(props: AppResourcePageProps): JSX.Element {
  const { page, mode, connected } = props;
  return (
    <DestinationPage mode={mode} title={PAGES[page].title()} subtitle={PAGES[page].subtitle()} fill>
      {connected ? <AppResourceBody {...props} /> : <PageSkeleton mode={mode} />}
    </DestinationPage>
  );
}
