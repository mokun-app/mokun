/**
 * The dialogs drawn over the agent editor: the trigger sheet and the confirmations for
 * discarding edits, reloading the file and deleting the agent.
 */

import type { JSX } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import type { AgentDraft } from "../../domain/agent-editor.js";
import type { AgentTrigger, AgentView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { AgentTriggerSheet } from "./AgentTriggerSheet.js";
import type { SheetState } from "./use-editor-session.js";

function DeleteConfirm({
  mode,
  name,
  busy,
  onCancel,
  onConfirm
}: {
  mode: ThemeMode;
  name: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}): JSX.Element {
  return (
    <AlertDialog
      mode={mode}
      title={uiText("agents.editor.deleteTitle", { name })}
      message={uiText("agents.editor.deleteMessage")}
      dismissible={!busy}
      onDismiss={onCancel}
      actions={[
        { label: uiText("agents.cancel"), role: "cancel", disabled: busy, onSelect: onCancel },
        {
          label: uiText("agents.editor.delete"),
          role: "destructive",
          actionId: "agent.delete",
          disabled: busy,
          onSelect: onConfirm
        }
      ]}
    />
  );
}

/** The trigger sheet and the delete confirmation, drawn over the editor. */
export function EditorDialogs(props: {
  mode: ThemeMode;
  draft: AgentDraft;
  original: AgentView | null;
  sheet: SheetState;
  confirmDelete: boolean;
  deleting: boolean;
  confirmDiscard: boolean;
  confirmReload: boolean;
  onPickFolder: () => Promise<string | null>;
  previewTrigger: AgentEditorServices["previewTrigger"];
  onSaveTrigger: (trigger: AgentTrigger) => void;
  onCloseSheet: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onKeepEditing: () => void;
  onDiscard: () => void;
  onKeepForm: () => void;
  onReload: () => void;
}): JSX.Element {
  const { mode, draft, original, sheet } = props;
  return (
    <>
      {sheet ? (
        <AgentTriggerSheet
          mode={mode}
          agentTitle={draft.title || draft.handle || uiText("agents.editor.newTitle")}
          kind={sheet.kind}
          trigger={sheet.index === null ? null : (draft.triggers[sheet.index] ?? null)}
          onPickFolder={props.onPickFolder}
          previewTrigger={props.previewTrigger}
          onSave={props.onSaveTrigger}
          onClose={props.onCloseSheet}
        />
      ) : null}
      {props.confirmDiscard ? (
        <AlertDialog
          mode={mode}
          title={uiText("agents.editor.discardTitle")}
          message={uiText("agents.editor.discardMessage")}
          onDismiss={props.onKeepEditing}
          actions={[
            {
              label: uiText("agents.editor.keepEditing"),
              role: "cancel",
              onSelect: props.onKeepEditing
            },
            {
              label: uiText("agents.editor.discard"),
              role: "destructive",
              actionId: "agent.edits.discard",
              onSelect: props.onDiscard
            }
          ]}
        />
      ) : null}
      {props.confirmReload ? (
        <AlertDialog
          mode={mode}
          title={uiText("agents.editor.reloadTitle")}
          message={uiText("agents.editor.reloadMessage")}
          onDismiss={props.onKeepForm}
          actions={[
            {
              label: uiText("agents.editor.keepEditing"),
              role: "cancel",
              onSelect: props.onKeepForm
            },
            {
              label: uiText("actions.pageReload"),
              role: "destructive",
              actionId: "agent.edits.discard",
              onSelect: props.onReload
            }
          ]}
        />
      ) : null}
      {props.confirmDelete && original ? (
        <DeleteConfirm
          mode={mode}
          name={original.title}
          busy={props.deleting}
          onCancel={props.onCancelDelete}
          onConfirm={props.onConfirmDelete}
        />
      ) : null}
    </>
  );
}
