/**
 * The confirmation of "Delete chat". A chat with files lists each one as "stays in the project" or
 * "will be deleted with this chat" with Save to project next to the latter (Swift `ChatDeleteSheet`); a chat without files, or one whose
 * files the runtime cannot list, keeps the plain confirmation.
 */

import { useEffect, useState, type JSX } from "react";
import { artifactKindIcon, artifactKindOf, artifactKindTint } from "../../domain/artifact-kind.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  tintColor,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { ChatDeleteFile } from "./chat-delete-files-model.js";
import { useChatDeleteFilesPort } from "./ChatDeleteFilesContext.js";

/** One file of the chat: its kind, its name, what happens to it, and Save to project for the ones that go. */
function ChatDeleteFileRow(props: {
  mode: ThemeMode;
  file: ChatDeleteFile;
  keepDisabled: boolean;
  onKeep: () => void;
}): JSX.Element {
  const { mode, file } = props;
  const palette = paletteFor(mode);
  const kind = artifactKindOf(file.ref);
  const tint = tintColor(mode, artifactKindTint(kind));
  return (
    <li style={{ display: "flex", alignItems: "center", gap: 10, minHeight: tileSizes.lg }}>
      <span
        aria-hidden="true"
        style={{
          width: tileSizes.md,
          height: tileSizes.md,
          borderRadius: radii.tile,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: tint,
          background: withAlpha(tint, 0.12)
        }}
      >
        <PhosphorGlyph id={artifactKindIcon(kind)} size={iconSizes.control} />
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          ...sizeStyle("body", "medium"),
          color: palette.ink,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {file.name}
      </span>
      <span
        style={{
          ...sizeStyle("caption"),
          color: file.kept ? palette.success : palette.inkMuted,
          whiteSpace: "nowrap"
        }}
      >
        {file.kept ? uiText("library.chatDelete.kept") : uiText("library.chatDelete.willBeDeleted")}
      </span>
      {file.canKeep ? (
        <Button mode={mode} size="compact" disabled={props.keepDisabled} onClick={props.onKeep}>
          {uiText("library.chatDelete.keep")}
        </Button>
      ) : null}
    </li>
  );
}

/** What the dialog knows about the chat's files: still asking, none to show, or the list. */
type Files =
  | { phase: "loading" }
  | { phase: "plain" }
  | { phase: "sheet"; files: ChatDeleteFile[] };

export function ChatDeleteDialog(props: {
  mode: ThemeMode;
  sessionId: string;
  title: string;
  plain: { title: string; message: string; cancel: string; confirm: string };
  onDismiss: () => void;
  onConfirm: () => void;
}): JSX.Element | null {
  const { mode, sessionId } = props;
  const port = useChatDeleteFilesPort();
  const [state, setState] = useState<Files>(port ? { phase: "loading" } : { phase: "plain" });
  const [keeping, setKeeping] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!port) return;
    let cancelled = false;
    void port
      .list(sessionId)
      .then((files) => {
        if (!cancelled) {
          setState(files && files.length > 0 ? { phase: "sheet", files } : { phase: "plain" });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ phase: "plain" });
      });
    return () => {
      cancelled = true;
    };
  }, [port, sessionId]);

  if (state.phase === "loading") return null;
  if (state.phase === "plain") {
    return (
      <AlertDialog
        mode={mode}
        title={props.plain.title}
        message={props.plain.message}
        onDismiss={props.onDismiss}
        actions={[
          { label: props.plain.cancel, role: "cancel", onSelect: props.onDismiss },
          {
            label: props.plain.confirm,
            role: "destructive",
            actionId: "session.delete",
            onSelect: props.onConfirm
          }
        ]}
      />
    );
  }

  const { files } = state;
  const deleted = files.filter((file) => !file.kept).length;
  const keep = async (file: ChatDeleteFile): Promise<void> => {
    if (!port || keeping !== null || !file.canKeep) return;
    setKeeping(file.id);
    setFailure(null);
    const refusal = await port.keep(sessionId, file.ref).catch((error: unknown) => String(error));
    setKeeping(null);
    if (refusal) return setFailure(refusal);
    setState({
      phase: "sheet",
      files: files.map((entry) =>
        entry.id === file.id ? { ...entry, kept: true, canKeep: false } : entry
      )
    });
  };
  return (
    <Dialog
      mode={mode}
      title={props.title}
      glyph="trash"
      onClose={props.onDismiss}
      width={480}
      footer={
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", width: "100%" }}>
          <Button mode={mode} onClick={props.onDismiss}>
            {props.plain.cancel}
          </Button>
          <Button mode={mode} variant="danger" onClick={props.onConfirm}>
            {deleted === 0
              ? uiText("library.chatDelete.title")
              : uiText("library.chatDelete.confirm", { count: deleted })}
          </Button>
        </div>
      }
    >
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
        {files.map((file) => (
          <ChatDeleteFileRow
            key={file.id}
            mode={mode}
            file={file}
            keepDisabled={keeping !== null}
            onKeep={() => void keep(file)}
          />
        ))}
      </ul>
      {failure ? (
        <InlineError mode={mode} margin="10px 0 0">
          {failure}
        </InlineError>
      ) : null}
    </Dialog>
  );
}
