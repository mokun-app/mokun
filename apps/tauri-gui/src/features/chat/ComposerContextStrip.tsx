/**
 * The composer's context strip — what goes along with the next message, as
 * chips above the field: the working folder, skills (their names while they
 * work this turn), MCP servers, attachments and picked element
 * references, and the slash command the draft starts with. Absent when none
 * applies. The skills and MCP chips open the same pickers as the "+" menu
 * (`ComposerPopoverAnchor`, one open-state in `useComposerPickers`).
 */

import type { JSX, ReactNode } from "react";
import type { AttachmentDraft } from "../../application/attachment-store.js";
import type { ToolDiagnosticsView } from "../../domain/composer-tool-surface.js";
import { Icon } from "../../ui/icons/Icon.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { fontStacks, paletteFor, type ThemeMode, radii, iconSizes } from "../../ui/theme/tokens.js";
import type { ChangeComment } from "../../application/changes-review.js";
import { ChangeCommentsChip } from "./ChangeLineComments.js";
import { Attachments } from "./Attachments.js";
import { chipStyle } from "../../ui/primitives/Chip.js";
import { ComposerFolderChip, type ComposerFolderChipProps } from "./ComposerFolderChip.js";
import { ComposerProjectTag, type ComposerProjectTagProps } from "./ComposerProjectTag.js";
import {
  McpPickerContent,
  mcpPickerSummary,
  PICKER_TITLES,
  SkillsPickerContent
} from "./ComposerPinPickers.js";
import { ComposerPopoverAnchor } from "./ComposerPopover.js";
import type { ComposerEditing } from "./composer-types.js";
import type { ComposerPickers } from "./use-composer-pickers.js";
import { Keycap } from "../../ui/primitives/Keycap.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ComposerCommandChip {
  id: string;
  detail: string;
  onRemove: () => void;
}

export interface ComposerContextStripProps {
  mode: ThemeMode;
  pickers: ComposerPickers;
  /** Null: no folder attached, or the surface/profile has none. */
  folder: ComposerFolderChipProps | null;
  /** The project of the open chat; absent outside a chat project. */
  projectTag?: ComposerProjectTagProps | null | undefined;
  /** The surface/profile offers skills and MCP pickers. */
  skillsAndMcp: boolean;
  /** Session MCP pins are editable (their chip can open its picker). */
  pinsEditable: boolean;
  toolDiagnostics?: ToolDiagnosticsView | undefined;
  /** Names of the skills working in the live turn. */
  activeSkillNames: readonly string[];
  onOpenSkills?: (() => void) | undefined;
  onOpenMcp?: (() => void) | undefined;
  attachments: {
    drafts: AttachmentDraft[];
    onRetry: (clientId: string) => void;
    onRemove: (clientId: string) => void;
  };
  command: ComposerCommandChip | null;
  /** Comments on changed lines the next message takes along. */
  comments: { list: readonly ChangeComment[]; onShow: () => void; onRemove: () => void };
  /** A sent message the draft rewrites: its cancel chip leads the strip. */
  editing?: ComposerEditing | null | undefined;
}

/** Skills and MCP servers: as quiet as the project chip beside them, told apart by their icon. */
function PickerChip({
  mode,
  label,
  help,
  open,
  onToggle,
  children
}: {
  mode: ThemeMode;
  label: string;
  help: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}): JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={open}
      title={help}
      data-popover-trigger=""
      onClick={onToggle}
      className="cx-ctx-chip cx-chip"
      style={{ ...chipStyle(mode), cursor: "default" }}
    >
      {children}
    </button>
  );
}

function CommandChip({ mode, chip }: { mode: ThemeMode; chip: ComposerCommandChip }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li
      title={chip.detail}
      className="cx-ctx-chip"
      style={{ ...chipStyle(mode, { tone: "accent" }), listStyle: "none" }}
    >
      <PhosphorGlyph id="command" size={iconSizes.control} />
      <span className="cx-bar-text" style={{ fontFamily: fontStacks.mono }}>
        /{chip.id}
      </span>
      <button
        type="button"
        aria-label={uiText("composer.removeCommand", { command: chip.id })}
        title={uiText("composer.removeCommand", { command: chip.id })}
        onClick={chip.onRemove}
        style={{
          display: "inline-flex",
          margin: "0 -2px",
          padding: 2,
          borderRadius: radii.segment,
          color: palette.inkMuted
        }}
      >
        <PhosphorGlyph id="x" size={iconSizes.caption} />
      </button>
    </li>
  );
}

/** This draft rewrites a sent message; the chip (or Esc) cancels (Swift `ComposerEditingChip`). */
function EditingChip({
  mode,
  editing
}: {
  mode: ThemeMode;
  editing: ComposerEditing;
}): JSX.Element {
  return (
    <li style={{ display: "inline-flex", listStyle: "none" }}>
      <button
        type="button"
        aria-label={uiText("composer.cancelEditing")}
        title={uiText("composer.cancelEditing")}
        onClick={editing.onCancel}
        className="cx-ctx-chip cx-chip"
        style={{ ...chipStyle(mode, { tone: "accent" }), cursor: "default" }}
      >
        <PhosphorGlyph id="pencil" size={iconSizes.control} />
        <span className="cx-bar-text">{uiText("composer.editingMessage")}</span>
        <Keycap mode={mode} decorative faint>
          esc
        </Keycap>
      </button>
    </li>
  );
}

/** An action behind a picker's footer: the picker closes first. */
function closeThenOf(close: () => void): (action?: () => void) => (() => void) | undefined {
  return (action) =>
    action
      ? () => {
          close();
          action();
        }
      : undefined;
}

/** The skills the turn is using, with the picker behind them. */
function SkillsStripItem(props: ComposerContextStripProps): JSX.Element {
  const { mode, pickers, activeSkillNames: liveSkills } = props;
  const closeThen = closeThenOf(pickers.close);
  return (
    <li style={{ display: "inline-flex", listStyle: "none" }}>
      <ComposerPopoverAnchor
        mode={mode}
        open={pickers.open === "skills"}
        onClose={pickers.close}
        align="start"
        label={uiText("chat.pickers.skills")}
        title={PICKER_TITLES.skills}
        footer={
          props.onOpenSkills
            ? {
                label: uiText("chat.pickers.manageSkills"),
                onClick: closeThen(props.onOpenSkills) ?? props.onOpenSkills
              }
            : undefined
        }
        trigger={
          <PickerChip
            mode={mode}
            label={uiText("chat.pickers.skills")}
            help={uiText("chat.pickers.skillsActiveHelp", { names: liveSkills.join(", ") })}
            open={pickers.open === "skills"}
            onToggle={() => pickers.toggle("skills")}
          >
            <PhosphorGlyph id="book" size={iconSizes.control} />
            <span className="cx-chip-label">{liveSkills.join(", ")}</span>
            <span className="cx-chip-short">{liveSkills.length}</span>
          </PickerChip>
        }
      >
        <SkillsPickerContent mode={mode} skills={pickers.skills} onInvoke={pickers.invokeSkill} />
      </ComposerPopoverAnchor>
    </li>
  );
}

export function ComposerContextStrip(props: ComposerContextStripProps): JSX.Element | null {
  const { mode, pickers } = props;
  const pinned = pickers.pinnedMcpServers.size;
  const liveSkills = props.activeSkillNames;
  // What the turn is using shows where the surface offers skills.
  const showSkills = props.skillsAndMcp && liveSkills.length > 0;
  const showMcp = props.skillsAndMcp && props.pinsEditable && pinned > 0;
  const { drafts } = props.attachments;
  if (
    !props.projectTag &&
    !props.folder &&
    !showSkills &&
    !showMcp &&
    drafts.length === 0 &&
    !props.command &&
    props.comments.list.length === 0 &&
    !props.editing
  ) {
    return null;
  }
  const closeThen = closeThenOf(pickers.close);

  return (
    <ul
      aria-label={uiText("composer.contextLabel")}
      className="cx-composer-strip"
      style={{ margin: 0, listStyle: "none" }}
    >
      {props.editing ? <EditingChip mode={mode} editing={props.editing} /> : null}
      {props.projectTag ? <ComposerProjectTag {...props.projectTag} /> : null}
      {props.folder ? <ComposerFolderChip {...props.folder} /> : null}
      {showSkills ? <SkillsStripItem {...props} /> : null}
      {showMcp ? (
        <li style={{ display: "inline-flex", listStyle: "none" }}>
          <ComposerPopoverAnchor
            mode={mode}
            open={pickers.open === "mcp"}
            onClose={pickers.close}
            align="start"
            label={uiText("chat.pickers.mcpServers")}
            title={PICKER_TITLES.mcp}
            footer={
              props.onOpenMcp
                ? {
                    label: uiText("chat.pickers.manageMcp"),
                    onClick: closeThen(props.onOpenMcp) ?? props.onOpenMcp
                  }
                : undefined
            }
            trigger={
              <PickerChip
                mode={mode}
                label={uiText("chat.pickers.mcp")}
                help={uiText("chat.pickers.mcpHelp", {
                  summary: mcpPickerSummary(pickers.pinnedMcpServers)
                })}
                open={pickers.open === "mcp"}
                onToggle={() => pickers.toggle("mcp")}
              >
                <Icon id="mcp" size={iconSizes.control} />
                <span className="cx-chip-label">
                  {uiText("composer.mcpCount", { count: pinned })}
                </span>
                <span className="cx-chip-short">{pinned}</span>
              </PickerChip>
            }
          >
            <McpPickerContent
              mode={mode}
              servers={pickers.mcpServers}
              pinned={pickers.pinnedMcpServers}
              diagnostics={props.toolDiagnostics}
              onToggle={pickers.toggleMcpServer}
            />
          </ComposerPopoverAnchor>
        </li>
      ) : null}
      {props.command ? <CommandChip mode={mode} chip={props.command} /> : null}
      {props.comments.list.length > 0 ? (
        <ChangeCommentsChip
          mode={mode}
          comments={props.comments.list}
          onShow={props.comments.onShow}
          onRemove={props.comments.onRemove}
        />
      ) : null}
      <Attachments mode={mode} {...props.attachments} />
    </ul>
  );
}
