/**
 * "New chat in a worktree" (Swift `SessionListView`'s branch button, code
 * surface): an accent icon button beside "New chat" that asks for an optional
 * branch name, then starts a chat the runtime binds to its own git worktree.
 * An empty name lets the runtime propose one; a chat whose worktree could not
 * be made is still created and the reason is read in an alert.
 */

import { TextField } from "../../ui/primitives/TextField.js";
import { useState, type JSX } from "react";
import { createPortal } from "react-dom";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { NAV_ROW } from "./SidebarNavRow.js";

/** Starts the chat; resolves to why its worktree is missing, or null. */
export type CreateWorktreeChat = (branchName: string) => Promise<string | null>;

export function NewWorktreeChat({
  mode,
  onCreate
}: {
  mode: ThemeMode;
  onCreate: CreateWorktreeChat;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [asking, setAsking] = useState(false);
  const [branchName, setBranchName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const close = (): void => {
    if (!busy) setAsking(false);
  };
  const create = (): void => {
    setBusy(true);
    void onCreate(branchName)
      .then((error) => {
        setAsking(false);
        setProblem(error);
      })
      .finally(() => setBusy(false));
  };

  return (
    <>
      <button
        type="button"
        aria-label={uiText("sessions.worktree.newChat")}
        title={uiText("sessions.worktree.newChatHelp")}
        onClick={() => {
          setBranchName("");
          setAsking(true);
        }}
        className="cx-press"
        style={{
          flexShrink: 0,
          width: NAV_ROW.height,
          height: NAV_ROW.height,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: NAV_ROW.radius,
          color: palette.accent,
          background: withAlpha(palette.accent, 0.08),
          boxShadow: `inset 0 0 0 1px ${withAlpha(palette.accentFill, 0.22)}`
        }}
      >
        <PhosphorGlyph id="git-branch" size={iconSizes.control} />
      </button>
      {asking
        ? createPortal(
            <Dialog
              mode={mode}
              title={uiText("sessions.worktree.newChat")}
              glyph="git-branch"
              width={380}
              initialFocus={(panel) => panel.querySelector("input")}
              dismissible={!busy}
              onClose={close}
              footer={
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                  <Button mode={mode} variant="ghost" disabled={busy} onClick={close}>
                    {uiText("nav.sessionList.cancel")}
                  </Button>
                  <Button mode={mode} variant="primary" disabled={busy} onClick={create}>
                    {uiText("sessions.worktree.create")}
                  </Button>
                </div>
              }
            >
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!busy) create();
                }}
                style={{ display: "flex", flexDirection: "column", gap: 10 }}
              >
                <p style={{ margin: 0, ...sizeStyle("label"), color: palette.inkSecondary }}>
                  {uiText("sessions.worktree.newChatHelp")}
                </p>
                <TextField
                  mode={mode}
                  fluid
                  autoFocus
                  aria-label={uiText("sessions.worktree.branchName")}
                  placeholder={uiText("sessions.worktree.branchName")}
                  value={branchName}
                  onChange={(event) => setBranchName(event.target.value)}
                />
              </form>
            </Dialog>,
            document.body
          )
        : null}
      {problem ? (
        <AlertDialog
          mode={mode}
          title={uiText("sessions.worktree.newChat")}
          message={uiText("sessions.worktree.createdWithout", { error: problem })}
          onDismiss={() => setProblem(null)}
          actions={[{ label: uiText("app.ok"), role: "default", onSelect: () => setProblem(null) }]}
        />
      ) : null}
    </>
  );
}
