/** The two questions before the app ends: about what a quit would lose, and the tray's about scheduled agents. */

import type { JSX } from "react";
import { QuitDialog } from "./QuitDialog.js";
import { UnsavedQuitDialog } from "./UnsavedQuitDialog.js";
import type { AppModel } from "./use-app-model.js";

export function QuitDialogs({
  model,
  workspaceRoot
}: {
  model: AppModel;
  workspaceRoot: string;
}): JSX.Element {
  const mode = model.ui.shell.theme;
  return (
    <>
      <UnsavedQuitDialog
        mode={mode}
        unsaved={model.ui.leaveGuard.unsaved}
        activity={model.view.sessionActivity}
        workspaceRoot={workspaceRoot}
      />
      <QuitDialog mode={mode} prompt={model.surfaces.quitPrompt} />
    </>
  );
}
