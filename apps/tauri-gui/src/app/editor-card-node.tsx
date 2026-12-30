import type { JSX } from "react";
import { BACK_CARD_PADDING, shellCardStyle } from "../features/shell/MainShell.js";
import { EditorHost } from "./EditorHost.js";
import type { AppModel } from "./use-app-model.js";

/** The editor companion: a paper shell card. */
export function editorCardNode(model: AppModel): JSX.Element {
  const { view, ui, inspectorCommands, workbench, shellLayout, surfaces } = model;
  const { shell } = ui;
  return (
    <div
      style={
        shellLayout.companion === "editor"
          ? {
              flex: 1,
              minHeight: 0,
              minWidth: 0,
              display: "flex",
              padding: BACK_CARD_PADDING
            }
          : { display: "none" }
      }
    >
      <div data-editor-card="" style={shellCardStyle(shell.theme, "paper")}>
        <EditorHost
          root={view.stream.workspaceRoot}
          leaveGuard={ui.leaveGuard.guard}
          projects={model.commands.projects}
          parked={{
            mode: shell.theme,
            fileIO: inspectorCommands.editorFileIO,
            platform: surfaces.capabilities.platform
          }}
          shown={{
            active: shellLayout.companion === "editor",
            mode: shell.theme,
            fileIO: inspectorCommands.editorFileIO,
            platform: surfaces.capabilities.platform,
            ...workbench.workspaceFiles.editorProps
          }}
        />
      </div>
    </div>
  );
}
