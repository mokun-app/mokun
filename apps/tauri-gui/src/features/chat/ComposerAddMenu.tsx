/**
 * The composer's "+" — the one add control at every width. A popover of muted
 * `MenuTileRow`s: Attach files, the working folder (chat), Skills and MCP
 * servers (the last two swap the same card to their pickers, `add-skills` /
 * `add-mcp`), then the two typing triggers: Commands (`/`) and a file
 * reference (`#`). One popover owner (`ComposerPopoverAnchor`) and one
 * open-state (`useComposerPickers`).
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { ComposerCommandPage } from "../../domain/composer-commands.js";
import type { JSX } from "react";
import type { ToolDiagnosticsView } from "../../domain/composer-tool-surface.js";
import { Icon } from "../../ui/icons/Icon.js";
import { MenuTileRow } from "../../ui/primitives/MenuTileRow.js";
import { type ThemeMode, iconSizes } from "../../ui/theme/tokens.js";
import { ComposerBarButton } from "./ComposerBarButton.js";
import {
  McpPickerContent,
  mcpPickerSummary,
  PICKER_TITLES,
  SkillsPickerContent,
  skillsPickerSummary
} from "./ComposerPinPickers.js";
import { ComposerPopoverAnchor, type ComposerPopoverFooter } from "./ComposerPopover.js";
import type { ComposerPickers } from "./use-composer-pickers.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";

export interface ComposerAddMenuProps {
  mode: ThemeMode;
  pickers: ComposerPickers;
  /** Chat surface: offer the working folder row. */
  workingFolderEnabled: boolean;
  workingFolder?: string | null | undefined;
  skillsAndMcp: boolean;
  /** Session pins are editable (MCP entry offered). */
  pinsEditable: boolean;
  toolDiagnostics?: ToolDiagnosticsView | undefined;
  onAttach?: (() => void) | undefined;
  onPickWorkingFolder?: (() => void) | undefined;
  /** Puts `/` or `#` in the draft; absent hides the row (no commands / no file search). */
  onInsertCommand?: (() => void) | undefined;
  onInsertFileReference?: (() => void) | undefined;
  onOpenPage?: ((page: ComposerCommandPage) => void) | undefined;
}

export function folderName(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).pop() ?? path;
}

type AddMenuRowsProps = Pick<
  ComposerAddMenuProps,
  | "mode"
  | "pickers"
  | "workingFolderEnabled"
  | "workingFolder"
  | "skillsAndMcp"
  | "pinsEditable"
  | "onAttach"
  | "onPickWorkingFolder"
  | "onInsertCommand"
  | "onInsertFileReference"
> & { run: (action: () => void) => () => void };

/** The root card: the add actions, then the typing triggers. */
function AddMenuRows({
  mode,
  pickers,
  workingFolderEnabled,
  workingFolder = null,
  skillsAndMcp,
  pinsEditable,
  onAttach,
  onPickWorkingFolder,
  onInsertCommand,
  onInsertFileReference,
  run
}: AddMenuRowsProps): JSX.Element {
  const enabledMcp = pickers.pinnedMcpServers.size;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {onAttach ? (
        <MenuTileRow
          mode={mode}
          glyph="paperclip"
          title={uiText("chat.view.attachFiles")}
          subtitle={uiText("chat.addMenu.attachSubtitle")}
          onSelect={run(onAttach)}
        />
      ) : null}
      {workingFolderEnabled && onPickWorkingFolder ? (
        <MenuTileRow
          mode={mode}
          glyph={workingFolder ? "folder-open" : "folder"}
          title={workingFolder ? uiText("chat.folder.change") : uiText("chat.folder.workIn")}
          subtitle={workingFolder ? folderName(workingFolder) : uiText("chat.folder.workInHint")}
          onSelect={run(onPickWorkingFolder)}
        />
      ) : null}
      {skillsAndMcp && pinsEditable ? (
        <MenuTileRow
          mode={mode}
          glyph="book"
          title={uiText("chat.pickers.skills")}
          subtitle={skillsPickerSummary(pickers.skills)}
          trailing="chevron"
          onSelect={() => pickers.toggle("add-skills")}
        />
      ) : null}
      {skillsAndMcp && pinsEditable ? (
        <MenuTileRow
          mode={mode}
          glyph="plug"
          icon={<Icon id="mcp" size={iconSizes.control} />}
          title={uiText("chat.pickers.mcpServers")}
          subtitle={mcpPickerSummary(pickers.pinnedMcpServers)}
          badge={enabledMcp > 0 ? String(enabledMcp) : undefined}
          trailing="chevron"
          onSelect={() => pickers.toggle("add-mcp")}
        />
      ) : null}
      {onInsertCommand || onInsertFileReference ? (
        <Divider mode={mode} strength="section" style={{ margin: "4px 6px" }} />
      ) : null}
      {onInsertCommand ? (
        <MenuTileRow
          mode={mode}
          glyph="command"
          title={uiText("composer.addCommands")}
          onSelect={run(onInsertCommand)}
        />
      ) : null}
      {onInsertFileReference ? (
        <MenuTileRow
          mode={mode}
          glyph={uiAction("file.mention").glyph}
          title={uiAction("file.mention").label}
          onSelect={run(onInsertFileReference)}
        />
      ) : null}
    </div>
  );
}

export function ComposerAddMenu(props: ComposerAddMenuProps): JSX.Element {
  const { mode, pickers, toolDiagnostics, onOpenPage } = props;
  const view =
    pickers.open === "add" || pickers.open === "add-skills" || pickers.open === "add-mcp"
      ? pickers.open
      : null;
  const run = (action: () => void) => () => {
    pickers.close();
    action();
  };

  const footer: ComposerPopoverFooter | undefined =
    view === "add-skills" && onOpenPage
      ? { label: uiText("chat.pickers.manageSkills"), onClick: run(() => onOpenPage("skills")) }
      : view === "add-mcp" && onOpenPage
        ? { label: uiText("chat.pickers.manageMcp"), onClick: run(() => onOpenPage("mcp")) }
        : undefined;

  return (
    <ComposerPopoverAnchor
      mode={mode}
      open={view !== null}
      onClose={pickers.close}
      align="start"
      label={
        view === "add-skills"
          ? uiText("chat.pickers.skills")
          : view === "add-mcp"
            ? uiText("chat.pickers.mcpServers")
            : uiText("chat.addMenu.add")
      }
      title={
        view === "add-skills"
          ? PICKER_TITLES.skills
          : view === "add-mcp"
            ? PICKER_TITLES.mcp
            : uiText("chat.addMenu.title")
      }
      back={
        view === "add-skills" || view === "add-mcp"
          ? {
              heading:
                view === "add-skills"
                  ? uiText("chat.pickers.skills")
                  : uiText("chat.pickers.mcpServers"),
              onBack: () => pickers.toggle("add")
            }
          : undefined
      }
      footer={footer}
      trigger={
        <ComposerBarButton
          mode={mode}
          glyph="plus"
          popoverTrigger
          label={uiText("chat.addMenu.add")}
          help={uiText("chat.addMenu.help")}
          expanded={view !== null}
          onClick={() => (view === null ? pickers.toggle("add") : pickers.close())}
        />
      }
    >
      {view === "add-skills" ? (
        <SkillsPickerContent mode={mode} skills={pickers.skills} onInvoke={pickers.invokeSkill} />
      ) : view === "add-mcp" ? (
        <McpPickerContent
          mode={mode}
          servers={pickers.mcpServers}
          pinned={pickers.pinnedMcpServers}
          diagnostics={toolDiagnostics}
          onToggle={pickers.toggleMcpServer}
        />
      ) : (
        <AddMenuRows {...props} run={run} />
      )}
    </ComposerPopoverAnchor>
  );
}
