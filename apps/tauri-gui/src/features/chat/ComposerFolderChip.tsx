/**
 * The working-folder chip of the context strip — the composer's only folder
 * control once a folder is attached. The chip shows the folder's files (the
 * inspector's Folder tab); its caret opens the rest: change the folder, the
 * index status (the runtime's ring, pause and transcription controls) and
 * remove. Without a folder the "+" menu offers "Work in a folder".
 */

import type { JSX } from "react";
import { useState } from "react";
import {
  presentFolderIndex,
  readFolderIndexProgress
} from "../../domain/folder-index-presentation.js";
import type { FolderTranscriptionPort } from "../../domain/folder-transcription.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { MenuTileRow } from "../../ui/primitives/MenuTileRow.js";
import { paletteFor, type ThemeMode, iconSizes } from "../../ui/theme/tokens.js";
import { folderName } from "./ComposerAddMenu.js";
import { chipStyle } from "../../ui/primitives/Chip.js";
import { ComposerPopoverAnchor } from "./ComposerPopover.js";
import { FolderIndexDetails, FolderIndexRing } from "./FolderIndexStatus.js";
import { uiText } from "../../i18n/ui-text.js";
import { trimTrailing } from "../../domain/char-trim.js";

export interface ComposerFolderChipProps {
  mode: ThemeMode;
  path: string;
  /** Shows the folder's files; absent, a click on the chip changes the folder. */
  onShow?: (() => void) | undefined;
  onChange?: (() => void) | undefined;
  onClear?: (() => void) | undefined;
  /** Runtime `folderIndexProgress` scalar (rendered as-is). */
  indexProgress?: unknown;
  onSetIndexPaused?: ((paused: boolean) => void) | undefined;
  onOpenFile?: ((absolutePath: string) => void) | undefined;
  transcription?: FolderTranscriptionPort | undefined;
  /**
   * Whose folder it is (`workingFolderStatus.origin`): a project's folder is changed for this chat
   * only and removed in the project's settings, never from here.
   */
  origin?: "chat" | "project" | undefined;
  onOpenProjectSettings?: (() => void) | undefined;
}

export function ComposerFolderChip({
  mode,
  path,
  onShow,
  onChange,
  onClear,
  indexProgress,
  onSetIndexPaused,
  onOpenFile,
  transcription,
  origin,
  onOpenProjectSettings
}: ComposerFolderChipProps): JSX.Element {
  const palette = paletteFor(mode);
  const [menuOpen, setMenuOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const progress = readFolderIndexProgress(indexProgress);
  const presentation = progress ? presentFolderIndex(progress, path) : null;
  const name = folderName(path);
  const separator = path.includes("\\") && !path.includes("/") ? "\\" : "/";
  const primary = onShow ?? onChange;
  const help = uiText(onShow ? "chat.folder.showNamed" : "chat.folder.changeNamed", {
    folder: name
  });
  const run = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };

  return (
    <>
      <li style={{ display: "inline-flex", listStyle: "none" }}>
        <div
          role="group"
          aria-label={presentation?.accessibilityLabel ?? uiText("chat.folder.working")}
          title={presentation?.subtitle ?? path}
          className="cx-ctx-chip cx-row-in"
          style={{ ...chipStyle(mode, { tone: "accent" }), gap: 0, padding: 0 }}
        >
          <button
            type="button"
            aria-label={help}
            disabled={!primary}
            onClick={primary}
            className="cx-chip"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              minWidth: 0,
              height: "100%",
              padding: "0 4px 0 8px",
              borderRadius: "inherit",
              color: "inherit"
            }}
          >
            {presentation ? (
              <FolderIndexRing
                mode={mode}
                fraction={presentation.fraction}
                badge={presentation.badge}
              />
            ) : (
              <PhosphorGlyph id="folder" size={iconSizes.control} />
            )}
            <span className="cx-bar-text cx-ctx-folder cx-chip-label cx-chip-folder">{name}</span>
            {presentation?.badge.kind === "percent" ? (
              <span style={{ color: palette.inkMuted, fontVariantNumeric: "tabular-nums" }}>
                {presentation.badge.value} %
              </span>
            ) : null}
          </button>
          <ComposerPopoverAnchor
            mode={mode}
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            align="start"
            width={280}
            label={uiText("composer.folderOptions")}
            trigger={
              <button
                type="button"
                aria-label={uiText("composer.folderOptions")}
                aria-expanded={menuOpen}
                data-popover-trigger=""
                onClick={() => setMenuOpen((open) => !open)}
                className="cx-chip"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  height: "100%",
                  padding: "0 6px 0 2px",
                  borderRadius: "inherit",
                  color: "inherit"
                }}
              >
                <PhosphorGlyph id="caret-down" size={iconSizes.caption} />
              </button>
            }
          >
            <FolderMenuRows
              mode={mode}
              name={name}
              origin={origin}
              subtitle={presentation?.subtitle}
              onChange={onChange ? run(onChange) : undefined}
              onIndexStatus={presentation ? run(() => setDetailsOpen((open) => !open)) : undefined}
              onOpenProjectSettings={onOpenProjectSettings ? run(onOpenProjectSettings) : undefined}
              onClear={onClear ? run(onClear) : undefined}
            />
          </ComposerPopoverAnchor>
        </div>
      </li>
      {detailsOpen && presentation ? (
        <li style={{ flexBasis: "100%", listStyle: "none" }}>
          <FolderIndexDetails
            mode={mode}
            presentation={presentation}
            onSetPaused={onSetIndexPaused}
            transcription={transcription}
            onOpenFile={
              onOpenFile
                ? (relative) => onOpenFile(`${trimTrailing(path, "/\\")}${separator}${relative}`)
                : undefined
            }
          />
        </li>
      ) : null}
    </>
  );
}

/** The rows of the folder chip's menu: change, the index status, and remove (a project's folder: its settings). */
function FolderMenuRows(props: {
  mode: ThemeMode;
  name: string;
  origin: ComposerFolderChipProps["origin"];
  subtitle: string | undefined;
  onChange: (() => void) | undefined;
  onIndexStatus: (() => void) | undefined;
  onOpenProjectSettings: (() => void) | undefined;
  onClear: (() => void) | undefined;
}): JSX.Element {
  const { mode, origin } = props;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {props.onChange ? (
        <MenuTileRow
          mode={mode}
          glyph="folder-open"
          title={
            origin === "project"
              ? uiText("projectHome.folderOrigin.useAnother")
              : uiText("chat.folder.change")
          }
          subtitle={props.name}
          onSelect={props.onChange}
        />
      ) : null}
      {props.onIndexStatus ? (
        <MenuTileRow
          mode={mode}
          glyph="gauge"
          title={uiText("composer.folderIndexStatus")}
          subtitle={props.subtitle}
          onSelect={props.onIndexStatus}
        />
      ) : null}
      {origin === "project" && props.onOpenProjectSettings ? (
        <MenuTileRow
          mode={mode}
          glyph="gear"
          title={uiText("projectHome.folderOrigin.openSettings")}
          onSelect={props.onOpenProjectSettings}
        />
      ) : null}
      {props.onClear && origin !== "project" ? (
        <MenuTileRow
          mode={mode}
          glyph="x"
          title={uiText("chat.folder.remove")}
          onSelect={props.onClear}
        />
      ) : null}
    </div>
  );
}
