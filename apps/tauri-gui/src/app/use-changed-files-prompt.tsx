/**
 * The question a restore asks when it would overwrite files something other
 * than this chat wrote since: `ask(...)` resolves to the user's answer, null
 * for Cancel. One dialog at a time; asking again cancels the one still open.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { uiText } from "../i18n/ui-text.js";
import { AlertDialog, destructiveAction, type AlertAction } from "../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../ui/theme/tokens.js";

export type ChangedFilesAnswer = "overwrite" | "keep" | null;

/** `offerKeep`: the restore covers other files too, so sparing these still does something. */
export type AskAboutChangedFiles = (
  files: readonly string[],
  offerKeep: boolean
) => Promise<ChangedFilesAnswer>;

/**
 * Names a dialog lists before it counts the rest.
 * @provenance design
 */
const LISTED_FILES = 6;

export function changedFilesMessage(files: readonly string[]): string {
  const rest = files.length - LISTED_FILES;
  return [
    uiText("chat.actions.changedFilesMessage"),
    "",
    ...files.slice(0, LISTED_FILES),
    ...(rest > 0 ? [uiText("chat.actions.changedFilesMore", { count: rest })] : [])
  ].join("\n");
}

export function useChangedFilesPrompt(mode: ThemeMode): {
  ask: AskAboutChangedFiles;
  dialog: ReactNode;
} {
  const [pending, setPending] = useState<{ files: readonly string[]; offerKeep: boolean } | null>(
    null
  );
  const settleRef = useRef<((answer: ChangedFilesAnswer) => void) | null>(null);

  const settle = useCallback((answer: ChangedFilesAnswer) => {
    const resolve = settleRef.current;
    settleRef.current = null;
    setPending(null);
    resolve?.(answer);
  }, []);

  // A dialog still open when the app root goes away is a cancel.
  useEffect(() => () => settleRef.current?.(null), []);

  const ask = useCallback<AskAboutChangedFiles>(
    (files, offerKeep) =>
      new Promise((resolve) => {
        settleRef.current?.(null);
        settleRef.current = resolve;
        setPending({ files, offerKeep });
      }),
    []
  );

  if (!pending) return { ask, dialog: null };
  const actions: AlertAction[] = [
    { label: uiText("chat.common.cancel"), role: "cancel", onSelect: () => settle(null) },
    destructiveAction("message.restore", uiText("chat.actions.changedFilesOverwrite"), () =>
      settle("overwrite")
    )
  ];
  if (pending.offerKeep) {
    actions.push({
      label: uiText("chat.actions.changedFilesKeep"),
      role: "default",
      onSelect: () => settle("keep")
    });
  }
  return {
    ask,
    dialog: (
      <AlertDialog
        mode={mode}
        title={uiText("chat.actions.changedFilesTitle")}
        message={changedFilesMessage(pending.files)}
        actions={actions}
        onDismiss={() => settle(null)}
      />
    )
  };
}
