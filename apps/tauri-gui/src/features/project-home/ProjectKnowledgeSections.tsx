/**
 * The Knowledge tab's sections (Swift `ProjectHomeKnowledgeTab`): the standing instructions, the sources
 * Mokun reads (documents and read-only paths, one read-only line about the index) and a note over the
 * memories list. Content only: every switch behind them is on the Settings tab.
 */

import type { JSX } from "react";
import type { ProjectReadOnlyPath } from "../../domain/project-assets.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { TextArea } from "../../ui/primitives/TextField.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { SettingsCard } from "../../ui/primitives/SettingsPaneCard.js";
import { SettingsRowLink } from "../settings/SettingsMarkedRow.js";
import { ContextRow, ContextSection, EmptyContextRow } from "./ProjectHomeParts.js";

export function InstructionsSection(props: {
  mode: ThemeMode;
  value: string;
  onChange: (value: string) => void;
}): JSX.Element {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span
        style={{
          ...sizeStyle("bodySmall"),
          padding: "0 4px",
          color: paletteFor(props.mode).inkMuted
        }}
      >
        {uiText("projects.detail.instructionsHint")}
      </span>
      <TextArea
        mode={props.mode}
        fluid
        rows={9}
        aria-label={uiText("projects.detail.instructionsLabel")}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </div>
  );
}

/** The line over a project's index: facts, or a spinner until the runtime answers. */
export function IndexLine(props: {
  mode: ThemeMode;
  line: string | null;
  onOpenSettings: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 10px",
        borderRadius: radii.control,
        background: withAlpha(palette.panelMuted, 0.55)
      }}
    >
      <span
        style={{
          color: palette.accent,
          width: 22,
          display: "inline-flex",
          justifyContent: "center"
        }}
      >
        <PhosphorGlyph id="magnifying-glass" size={iconSizes.control} />
      </span>
      {props.line === null ? (
        <Spinner size="mini" />
      ) : (
        <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink, flex: 1 }}>
          {props.line}
        </span>
      )}
      <span style={{ flex: props.line === null ? 1 : 0 }} />
      <Button mode={props.mode} size="compact" onClick={props.onOpenSettings}>
        {uiText("projectHome.searchSettings")}
      </Button>
    </div>
  );
}

/** A file of the project that is In context, from the files list's own store. */
export interface ContextFileRow {
  key: string;
  name: string;
  /** Size and where it came from. */
  subtitle: string;
  glyph: string;
  onRemove: () => void;
}

export interface SourcesSectionProps {
  mode: ThemeMode;
  /** Null until the files list has answered. */
  contextFiles: readonly ContextFileRow[] | null;
  readOnlyPaths: readonly ProjectReadOnlyPath[];
  /** Null until the runtime answered; undefined: no index line (the runtime serves another project). */
  indexLine: string | null | undefined;
  onAddDocument: () => void;
  onAddPath: () => void;
  onRemovePath: (path: string) => void;
  onOpenSearchSettings: () => void;
}

export function SourcesSection(props: SourcesSectionProps): JSX.Element {
  const { mode } = props;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <ContextSection
        mode={mode}
        title={uiText("projectHome.filesInContext")}
        actionLabel={uiText("library.addFiles")}
        actionGlyph="plus"
        onAction={props.onAddDocument}
      >
        {props.contextFiles === null ? (
          <Spinner size="mini" />
        ) : props.contextFiles.length === 0 ? (
          <EmptyContextRow mode={mode}>{uiText("projects.detail.documentsEmpty")}</EmptyContextRow>
        ) : (
          props.contextFiles.map((file) => (
            <ContextRow
              key={file.key}
              mode={mode}
              title={file.name}
              subtitle={file.subtitle}
              glyph={file.glyph}
              onRemove={file.onRemove}
            />
          ))
        )}
      </ContextSection>
      <ContextSection
        mode={mode}
        title={uiText("projects.detail.readOnlyPaths")}
        subtitle={uiText("projects.detail.readOnlyHint")}
        actionLabel={uiText("projects.detail.addPath")}
        actionGlyph="plus"
        onAction={props.onAddPath}
      >
        {props.readOnlyPaths.length === 0 ? (
          <EmptyContextRow mode={mode}>{uiText("projects.detail.pathsEmpty")}</EmptyContextRow>
        ) : (
          props.readOnlyPaths.map((entry) => (
            <ContextRow
              key={entry.path ?? entry.label}
              mode={mode}
              title={entry.label ?? uiText("projects.detail.selectedFolder")}
              subtitle={entry.path ?? uiText("projects.detail.selectedFolder")}
              glyph={entry.isDirectory === false ? "file" : "folder"}
              onRemove={() => entry.path && props.onRemovePath(entry.path)}
            />
          ))
        )}
      </ContextSection>
      {props.indexLine === undefined ? null : (
        <IndexLine mode={mode} line={props.indexLine} onOpenSettings={props.onOpenSearchSettings} />
      )}
    </div>
  );
}

/** Memory & search leads to what the index holds. */
export function IndexedFilesLink(props: {
  mode: ThemeMode;
  line: string;
  onOpen: () => void;
}): JSX.Element {
  return (
    <SettingsCard mode={props.mode}>
      <SettingsRowLink
        mode={props.mode}
        title={uiText("projectHome.indexedFiles")}
        value={props.line}
        onClick={props.onOpen}
      />
    </SettingsCard>
  );
}

/** Over the Memories list while "Remember automatically" is off for the project. */
export function MemoryOffNote(props: { mode: ThemeMode; onOpenSettings: () => void }): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 10px",
        borderRadius: radii.control,
        background: withAlpha(palette.panelMuted, 0.55)
      }}
    >
      <span style={{ ...sizeStyle("body"), color: palette.inkSecondary, flex: 1 }}>
        {uiText("projectHome.memoryOff")}
      </span>
      <Button mode={props.mode} size="compact" onClick={props.onOpenSettings}>
        {uiText("projectHome.openMemorySearch")}
      </Button>
    </div>
  );
}
