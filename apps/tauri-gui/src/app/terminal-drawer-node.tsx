/** The terminal drawer below a code chat; text selected in it goes to that chat's composer. */

import type { ReactNode } from "react";
import { TerminalPanel } from "../features/inspector/TerminalPanel.js";
import type { ChatPaneInput } from "./chat-pane-node.js";

type DrawerInput = Pick<
  ChatPaneInput,
  | "theme"
  | "commands"
  | "inspectorCommands"
  | "view"
  | "surface"
  | "bottomTerminalOpen"
  | "closeBottomTerminal"
>;

export function terminalDrawerNode(input: DrawerInput): ReactNode {
  const { theme, commands, inspectorCommands, view, surface } = input;
  return (
    <TerminalPanel
      mode={theme}
      onClose={input.closeBottomTerminal}
      store={inspectorCommands.terminalTabs}
      project={
        surface === "code" && view.connection === "ready" ? view.stream.workspaceRoot || null : null
      }
      visible={input.bottomTerminalOpen && surface === "code"}
      onAddToChat={(file) => commands.attachmentActions.attachFiles([file])}
    />
  );
}
