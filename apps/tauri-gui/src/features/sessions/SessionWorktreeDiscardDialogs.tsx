/**
 * The confirms of a sidebar row's "Discard worktree" (`use-worktree-discard.ts`):
 * the first says what goes and what stays and offers the branch; the second —
 * only when the runtime would lose work — names how much. A refusal is read in
 * a one-button alert. The runtime decides; this asks and reports.
 */

import type { JSX } from "react";
import type { DiscardRisk } from "../../domain/session-worktree.js";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import type { WorktreeDiscardFlow } from "./use-worktree-discard.js";

function riskCopy(risk: DiscardRisk): { title: string; message: string; button: string } {
  return risk.kind === "uncommittedFiles"
    ? {
        title: uiText("sessions.worktree.dirtyTitle"),
        message: uiText("sessions.worktree.dirtyMessage", { count: risk.count }),
        button: uiText("sessions.worktree.dirtyButton")
      }
    : {
        title: uiText("sessions.worktree.unmergedTitle"),
        message: uiText("sessions.worktree.unmergedMessage", { count: risk.count }),
        button: uiText("sessions.worktree.unmergedButton")
      };
}

function DeleteBranchChoice({
  mode,
  branch,
  checked,
  disabled,
  onChange
}: {
  mode: ThemeMode;
  branch: string;
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}): JSX.Element {
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        alignSelf: "stretch",
        minWidth: 0,
        ...sizeStyle("label"),
        color: paletteFor(mode).ink,
        textAlign: "start"
      }}
    >
      <input
        type="checkbox"
        className="cx-checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        {uiText("sessions.worktree.alsoDeleteBranch", { branch })}
      </span>
    </label>
  );
}

export function SessionWorktreeDiscardDialogs({
  mode,
  flow
}: {
  mode: ThemeMode;
  flow: WorktreeDiscardFlow;
}): JSX.Element | null {
  const { candidate, prompt, busy, notice } = flow;
  const cancel = {
    label: uiText("nav.sessionList.cancel"),
    role: "cancel" as const,
    disabled: busy,
    onSelect: flow.cancel
  };
  if (candidate && prompt?.kind === "force") {
    const copy = riskCopy(prompt.risk);
    return (
      <AlertDialog
        mode={mode}
        title={copy.title}
        message={copy.message}
        dismissible={!busy}
        onDismiss={flow.cancel}
        actions={[
          cancel,
          {
            label: copy.button,
            role: "destructive",
            actionId: "session.worktree.discard",
            disabled: busy,
            onSelect: () => void flow.submit()
          }
        ]}
      />
    );
  }
  if (candidate && prompt?.kind === "confirm") {
    return (
      <AlertDialog
        mode={mode}
        title={uiText("sessions.worktree.confirmTitle")}
        message={uiText("sessions.worktree.confirmMessage")}
        dismissible={!busy}
        onDismiss={flow.cancel}
        extra={
          candidate.gitBranch ? (
            <DeleteBranchChoice
              mode={mode}
              branch={candidate.gitBranch}
              checked={flow.deleteBranch}
              disabled={busy}
              onChange={flow.setDeleteBranch}
            />
          ) : null
        }
        actions={[
          cancel,
          {
            label: uiText("sessions.worktree.discard"),
            role: "destructive",
            actionId: "session.worktree.discard",
            disabled: busy,
            onSelect: () => void flow.submit()
          }
        ]}
      />
    );
  }
  if (notice) {
    return (
      <AlertDialog
        mode={mode}
        title={uiText("sessions.worktree.discard")}
        message={notice}
        onDismiss={flow.dismissNotice}
        actions={[{ label: uiText("app.ok"), role: "default", onSelect: flow.dismissNotice }]}
      />
    );
  }
  return null;
}
