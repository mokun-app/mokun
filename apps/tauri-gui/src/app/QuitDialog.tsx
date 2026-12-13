/**
 * "Scheduled agents stop until you open Mokun again": the question the shell
 * puts before a tray Quit while some agent has a schedule or folder trigger
 * (`policy::quit_step`). The buttons name what they do.
 */

import type { JSX } from "react";
import { uiText } from "../i18n/ui-text.js";
import { AlertDialog } from "../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { QuitPrompt } from "./use-tray-sync.js";

export function QuitDialog({
  mode,
  prompt
}: {
  mode: ThemeMode;
  prompt: QuitPrompt | null;
}): JSX.Element | null {
  if (!prompt) return null;
  return (
    <AlertDialog
      mode={mode}
      title={uiText("tray.quitTitle")}
      message={uiText("tray.quitMessage")}
      onDismiss={prompt.keepRunning}
      actions={[
        { label: uiText("tray.quitKeep"), role: "cancel", onSelect: prompt.keepRunning },
        { label: uiText("tray.quit"), onSelect: prompt.confirm }
      ]}
    />
  );
}
