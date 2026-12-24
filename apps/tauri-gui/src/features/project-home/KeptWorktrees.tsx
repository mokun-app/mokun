/**
 * A code project's home: the card that counts the copies sub-agents left behind, and the sheet that
 * lists them (Swift `KeptWorktreesBlock` / `KeptWorktreesSheet`). The card exists only while there
 * is one.
 */

import { useState, type JSX } from "react";
import { keptDifferences, keptSize, type KeptWorktree } from "../../domain/kept-worktrees.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { isSamePath } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { GlanceBlock } from "./ProjectHomeParts.js";

export interface KeptWorktreesView {
  entries: readonly KeptWorktree[];
  /** Why the last discard did not happen. */
  failure: string | null;
  busy: boolean;
  discard: (entry: KeptWorktree) => void;
}

export interface KeptWorktreesBlockProps {
  mode: ThemeMode;
  model: KeptWorktreesView;
  projectRoot: string;
  /** The title of the chat a copy belongs to; null when the project lists no such chat. */
  chatTitle: (sessionId: string) => string | null;
  /** "Show in Explorer" / "Show in Files". */
  revealLabel: string;
  onReveal: (path: string) => void;
}

function keptDate(entry: KeptWorktree): string | null {
  const time = Date.parse(entry.keptAt);
  if (Number.isNaN(time)) return null;
  return new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" }).format(
    time
  );
}

/** Named only when the copy belongs to another folder than this project's, such as a git worktree of it. */
function otherFolder(entry: KeptWorktree, projectRoot: string): string | null {
  if (isSamePath(entry.projectRoot, projectRoot)) return null;
  const parts = entry.projectRoot.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? null;
}

function KeptRow(
  props: KeptWorktreesBlockProps & { entry: KeptWorktree; onDiscard: () => void }
): JSX.Element {
  const { mode, entry } = props;
  const title = entry.sessionId ? props.chatTitle(entry.sessionId) : null;
  const date = keptDate(entry);
  const size = keptSize(entry);
  const facts = [title === null ? null : date, size, otherFolder(entry, props.projectRoot)]
    .filter((fact): fact is string => fact !== null)
    .join(" · ");
  return (
    <SettingsRow
      mode={mode}
      title={title ?? date ?? size}
      detail={
        <span style={{ whiteSpace: "pre-line" }}>
          {[facts, ...keptDifferences(entry)].join("\n")}
        </span>
      }
    >
      <Button mode={mode} size="compact" onClick={() => props.onReveal(entry.path)}>
        {props.revealLabel}
      </Button>
      <Button mode={mode} size="compact" disabled={props.model.busy} onClick={props.onDiscard}>
        {uiText("keptWorktrees.discard")}
      </Button>
    </SettingsRow>
  );
}

function KeptSheet(props: KeptWorktreesBlockProps & { onClose: () => void }): JSX.Element {
  const { mode, model } = props;
  const palette = paletteFor(mode);
  const confirm = useConfirmAlert(mode);
  return (
    <Dialog
      mode={mode}
      title={uiText("keptWorktrees.title")}
      width={600}
      onClose={props.onClose}
      footer={
        <Button mode={mode} onClick={props.onClose}>
          {uiText("keptWorktrees.done")}
        </Button>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkSecondary }}>
          {uiText("keptWorktrees.intro")}
        </p>
        <SettingsCard mode={mode}>
          {model.entries.map((entry) => (
            <KeptRow
              {...props}
              key={entry.id}
              entry={entry}
              onDiscard={() =>
                confirm.ask({
                  actionId: "session.worktree.discard",
                  title: uiText("keptWorktrees.confirmTitle"),
                  message: uiText("keptWorktrees.confirmText"),
                  confirmLabel: uiText("keptWorktrees.discard"),
                  onConfirm: () => model.discard(entry)
                })
              }
            />
          ))}
        </SettingsCard>
        {model.failure !== null ? (
          <InlineError mode={mode} size="body">
            {model.failure}
          </InlineError>
        ) : null}
      </div>
      {confirm.element}
    </Dialog>
  );
}

export function KeptWorktreesBlock(props: KeptWorktreesBlockProps): JSX.Element | null {
  const { mode, model } = props;
  const [open, setOpen] = useState(false);
  // An emptied list closes the sheet: the next copy opens it anew.
  if (model.entries.length === 0) {
    if (open) setOpen(false);
    return null;
  }
  return (
    <>
      <GlanceBlock
        mode={mode}
        title={uiText("keptWorktrees.title")}
        accessory={
          <Button mode={mode} variant="ghost" size="compact" onClick={() => setOpen(true)}>
            {uiText("keptWorktrees.review")}
          </Button>
        }
      >
        <p style={{ margin: 0, ...sizeStyle("body"), color: paletteFor(mode).inkSecondary }}>
          {uiText("keptWorktrees.copies", { count: model.entries.length })}
        </p>
      </GlanceBlock>
      {open ? <KeptSheet {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
