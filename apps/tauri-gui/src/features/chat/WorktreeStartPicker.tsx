/**
 * Where a new code chat works, picked before its first message: the project
 * folder, or a git worktree of its own with an optional branch name. Shown in
 * the composer bar's mode slot; the pick is applied by whoever sends.
 */

import type { JSX } from "react";
import type { WorktreePick } from "../../domain/session-worktree.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { chipStyle } from "../../ui/primitives/Chip.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";

type Where = "project" | "worktree";

/**
 * The branch field's preferred and widest size; it shrinks before the bar's controls move.
 * @provenance design
 */
const BRANCH_FIELD_WIDTH = 190;

export function WorktreeStartPicker({
  mode,
  branch,
  uncommittedFiles = 0,
  pick,
  onPick
}: {
  mode: ThemeMode;
  /** The project folder's checked-out branch; null while no runtime can say. */
  branch: string | null;
  /** They stay behind: a worktree starts from the last commit. */
  uncommittedFiles?: number | undefined;
  /** Null: the chat works in the project folder. */
  pick: WorktreePick | null;
  onPick: (pick: WorktreePick | null) => void;
}): JSX.Element {
  const label = uiText(pick ? "sessions.worktree.newWorktree" : "sessions.worktree.projectFolder");
  return (
    <>
      <PopupMenuButton<Where>
        mode={mode}
        variant="plain"
        ariaLabel={uiText("sessions.worktree.pickerLabel", { choice: label })}
        options={[
          {
            value: "project",
            label: uiText("sessions.worktree.projectFolder"),
            description: branch
              ? uiText("sessions.worktree.projectFolderHelp", { branch })
              : uiText("sessions.worktree.projectFolderHelpNoBranch")
          },
          {
            value: "worktree",
            label: uiText("sessions.worktree.newWorktree"),
            description: uncommittedFiles
              ? uiText("sessions.worktree.newWorktreeHelpDirty", { count: uncommittedFiles })
              : uiText("sessions.worktree.newWorktreeHelp")
          }
        ]}
        value={pick ? "worktree" : "project"}
        onSelect={(value) => onPick(value === "worktree" ? (pick ?? { branchName: "" }) : null)}
        trigger={
          <>
            {pick ? <PhosphorGlyph id="git-branch" size={iconSizes.inline} /> : null}
            <span>{label}</span>
            <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
          </>
        }
        style={chipStyle(mode)}
      />
      {pick ? (
        <TextField
          mode={mode}
          size="compact"
          aria-label={uiText("sessions.worktree.branchName")}
          placeholder={uiText("sessions.worktree.branchName")}
          value={pick.branchName}
          onChange={(event) => onPick({ branchName: event.target.value })}
          style={{ flex: `0 1 ${BRANCH_FIELD_WIDTH}px`, minWidth: 0 }}
        />
      ) : null}
    </>
  );
}
