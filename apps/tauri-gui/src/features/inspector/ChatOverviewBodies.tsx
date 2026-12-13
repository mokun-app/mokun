/**
 * What each Overview section shows when open: the plan, this chat's file groups, the project
 * library's tiles and the source rows.
 */

import type { ReactNode } from "react";
import type { ArtifactEntry } from "../../application/artifact-catalog.js";
import { uiText } from "../../i18n/ui-text.js";
import type { TodoItemView } from "../../domain/todo.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { FileGroups, LibraryFiles, type TileGridActions } from "./ChatOverviewFiles.js";
import { PlanBody, SourcesBody } from "./ChatOverviewSections.js";
import type { OverviewSource } from "./chat-overview-model.js";
import type { OverviewSectionId } from "./overview-sections.js";

export function overviewSectionTitle(id: OverviewSectionId): string {
  switch (id) {
    case "plan":
      return uiText("inspector.overview.plan");
    case "files":
      return uiText("inspector.overview.files");
    case "library":
      return uiText("inspector.category.library");
    case "sources":
      return uiText("inspector.overview.sources");
  }
}

export interface OverviewBodyContext {
  mode: ThemeMode;
  todos: TodoItemView[];
  generating: boolean;
  chatFiles: ArtifactEntry[];
  artifacts: ArtifactEntry[];
  sources: OverviewSource[];
  query: string;
  /** The file filter field, offered past eight files. */
  filter: ReactNode;
  tileActions: TileGridActions;
  showAllSources: boolean;
  onToggleSources: () => void;
}

export function overviewSectionBody(id: OverviewSectionId, c: OverviewBodyContext): ReactNode {
  switch (id) {
    case "plan":
      return <PlanBody mode={c.mode} todos={c.todos} generating={c.generating} />;
    case "files":
      return (
        <>
          {c.filter}
          <FileGroups
            mode={c.mode}
            artifacts={c.chatFiles}
            query={c.query}
            actions={c.tileActions}
          />
        </>
      );
    case "library":
      return (
        <>
          {c.chatFiles.length === 0 ? c.filter : null}
          <LibraryFiles
            mode={c.mode}
            artifacts={c.artifacts}
            query={c.query}
            actions={c.tileActions}
          />
        </>
      );
    case "sources":
      return (
        <SourcesBody
          mode={c.mode}
          sources={c.sources}
          showAll={c.showAllSources}
          onToggle={c.onToggleSources}
        />
      );
  }
}
