import type { JSX } from "react";
import { BACK_CARD_PADDING, shellCardStyle } from "../features/shell/MainShell.js";
import { mediaStreamPort } from "./chat-canvas-node.js";
import { editorFileView } from "./editor-file-view.js";
import { EditorHost } from "./EditorHost.js";
import type { AppModel } from "./use-app-model.js";

/** The editor companion: a paper shell card. */
export function editorCardNode(model: AppModel): JSX.Element {
  const { ui, inspectorCommands, workbench, shellLayout, surfaces } = model;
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
          root={workbench.workspaceFiles.editorProps.workspaceRoot}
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
            platform: surfaces.capabilities.platform,
            renderFile: (path, revision) =>
              editorFileView({
                mode: shell.theme,
                path,
                revision,
                readers: inspectorCommands.canvasReaders,
                stream: mediaStreamPort() ?? null
              }),
            ...workbench.workspaceFiles.editorProps
          }}
        />
      </div>
    </div>
  );
}
