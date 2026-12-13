/** "All projects" or one project (or none): narrows the Automations list to a home. */

import type { JSX } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { PopupMenuButton, type PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { ALL_HOMES, NO_HOME } from "./agent-project-filter.js";

export function AgentProjectFilter(props: {
  mode: ThemeMode;
  /** The homes the listed automations have (`homesInUse`). */
  inUse: readonly string[];
  projects: readonly ChatProjectSummary[];
  /** The automation's home name for a project the list no longer holds. */
  nameOf: (projectId: string) => string;
  value: string;
  onChange: (value: string) => void;
}): JSX.Element {
  const options: Array<PopupMenuOption<string>> = [
    { value: ALL_HOMES, label: uiText("agents.list.allProjects") },
    ...props.inUse
      .filter((home) => home !== NO_HOME)
      .map((home) => {
        const project = props.projects.find((entry) => entry.id === home);
        return {
          value: home,
          label: project?.name ?? props.nameOf(home),
          glyph: project?.icon ?? "folder"
        };
      }),
    ...(props.inUse.includes(NO_HOME)
      ? [{ value: NO_HOME, label: uiText("agents.editor.noProject") }]
      : [])
  ];
  return (
    <PopupMenuButton
      mode={props.mode}
      ariaLabel={uiText("agents.editor.project")}
      options={options}
      value={props.value}
      onSelect={props.onChange}
      variant="bezel"
      align="end"
    />
  );
}
