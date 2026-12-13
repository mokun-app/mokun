/**
 * The project dialog the shell hosts over any page: New project (the tree's "+", ⌘K) — after it,
 * the new project's home opens without changing the open chat.
 */

import type { Dispatch, JSX, SetStateAction } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import { shellProjectHomeOpened } from "../application/chat-destination.js";
import { shellNewProjectSet } from "../application/shell-project-dialogs.js";
import { NewProjectDialog } from "../features/projects/NewProjectDialog.js";
import type { AppCommands } from "./use-app-commands.js";

export function ProjectDialogs(props: {
  shell: AppShellState;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  commands: AppCommands;
}): JSX.Element | null {
  const { shell, setShell, commands } = props;
  if (!shell.newProjectOpen) return null;
  return (
    <NewProjectDialog
      mode={shell.theme}
      onClose={() => setShell((prev) => shellNewProjectSet(prev, false))}
      onCreate={async (input) => {
        const id = await commands.createProject(input);
        if (id) setShell((prev) => shellProjectHomeOpened({ ...prev, modal: null }, id));
      }}
    />
  );
}
