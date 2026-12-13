/**
 * The Settings tab's own sections (Swift `ProjectHomeSettingsTab`): General — name, purpose, look, pin,
 * working folder — Storage and the delete row of the Danger zone. MCP servers, Skills, Memory & search
 * and Design put the existing panes of the Settings window in the same place.
 */

import type { JSX } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  SettingsButton,
  SettingsRow,
  SettingsTextFieldRow,
  SettingsToggleRow
} from "../settings/settings-controls.js";
import { ProjectLookButton } from "./ProjectLookButton.js";
import { abbreviateHome } from "./project-home-model.js";

/** The text fields sit right of the row label at the Settings window's width. @provenance design (Swift `SettingsMetrics.fieldWidth`) */
const FIELD_WIDTH = 300;

export interface WorkingFolderControls {
  busy: boolean;
  /** The runtime's refusal, in its words. */
  refusal: string | null;
  onChoose: () => void;
  onReveal: () => void;
  onRemove: () => void;
}

function WorkingFolderRow(props: {
  mode: ThemeMode;
  folder: ChatProjectSummary["workingFolder"];
  controls: WorkingFolderControls;
  revealLabel: string;
  homeDir: string;
}): JSX.Element {
  const { mode, folder, controls } = props;
  const palette = paletteFor(mode);
  return (
    <>
      <SettingsRow
        mode={mode}
        title={uiText("projectHome.workingFolder")}
        detail={uiText("projectHome.workingFolderDetail")}
      >
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8 }}>
          {folder ? (
            <span
              title={folder.path}
              style={{
                ...sizeStyle("body", "semibold"),
                color: palette.ink,
                maxWidth: FIELD_WIDTH,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {abbreviateHome(folder.path, props.homeDir)}
            </span>
          ) : null}
          <div style={{ display: "flex", gap: 8 }}>
            {folder ? (
              <SettingsButton mode={mode} disabled={controls.busy} onClick={controls.onReveal}>
                {props.revealLabel}
              </SettingsButton>
            ) : null}
            <SettingsButton mode={mode} disabled={controls.busy} onClick={controls.onChoose}>
              {uiText("projectHome.choose")}
            </SettingsButton>
            {folder ? (
              <SettingsButton mode={mode} disabled={controls.busy} onClick={controls.onRemove}>
                {uiText("projectHome.remove")}
              </SettingsButton>
            ) : null}
          </div>
        </div>
      </SettingsRow>
      {controls.refusal ? (
        <InlineError mode={mode} size="body">
          {controls.refusal}
        </InlineError>
      ) : null}
    </>
  );
}

export function GeneralSection(props: {
  mode: ThemeMode;
  project: ChatProjectSummary;
  name: string;
  onName: (value: string) => void;
  onSelectIcon: (iconId: string) => void;
  onSelectColor: (colorId: string) => void;
  onTogglePin: () => void;
  workingFolder: WorkingFolderControls;
  revealLabel: string;
  homeDir: string;
}): JSX.Element {
  const { mode, project } = props;
  return (
    <SettingsPaneCard mode={mode} title={uiText("projectHome.section.general")}>
      <SettingsTextFieldRow
        mode={mode}
        label={uiText("projects.fields.name")}
        placeholder={uiText("projects.detail.nameLabel")}
        value={props.name}
        onChange={(event) => props.onName(event.target.value)}
      />
      <SettingsRow mode={mode} title={uiText("projectHome.look")}>
        <ProjectLookButton
          mode={mode}
          icon={project.icon}
          color={project.color}
          onSelectIcon={props.onSelectIcon}
          onSelectColor={props.onSelectColor}
        />
      </SettingsRow>
      <SettingsToggleRow
        mode={mode}
        label={uiText("chatTree.pin")}
        checked={project.pinned === true}
        onChange={props.onTogglePin}
      />
      <WorkingFolderRow
        mode={mode}
        folder={project.workingFolder}
        controls={props.workingFolder}
        revealLabel={props.revealLabel}
        homeDir={props.homeDir}
      />
    </SettingsPaneCard>
  );
}

export function StorageSection(props: {
  mode: ThemeMode;
  /** The card's title; a chat project's is "Storage". */
  title?: string;
  /** The project folder, abbreviated; left out where the page header already names it. */
  path?: string;
  revealLabel: string;
  onReveal: () => void;
  onCopy: () => void;
}): JSX.Element {
  return (
    <SettingsPaneCard
      mode={props.mode}
      title={props.title ?? uiText("projectHome.section.storage")}
    >
      <SettingsRow
        mode={props.mode}
        title={uiText("projectHome.projectFolder")}
        detail={props.path}
      >
        <div style={{ display: "flex", gap: 8 }}>
          <SettingsButton mode={props.mode} onClick={props.onReveal}>
            {props.revealLabel}
          </SettingsButton>
          <SettingsButton mode={props.mode} onClick={props.onCopy}>
            {uiText("shell.switcher.copyStoragePath")}
          </SettingsButton>
        </div>
      </SettingsRow>
    </SettingsPaneCard>
  );
}

/** The delete row of the Danger zone; the guard (the last project stays) words itself. */
export function DeleteProjectRow(props: {
  mode: ThemeMode;
  deletable: boolean;
  onDelete: () => void;
}): JSX.Element {
  return (
    <SettingsRow
      mode={props.mode}
      title={uiText("projects.detail.delete")}
      detail={props.deletable ? undefined : uiText("projects.detail.deleteLast")}
    >
      <SettingsButton
        mode={props.mode}
        variant="danger"
        disabled={!props.deletable}
        onClick={props.onDelete}
      >
        {uiText("nav.sessionList.delete")}
      </SettingsButton>
    </SettingsRow>
  );
}

/** The archive row of the Danger zone: hides the project, nothing is deleted. */
export function ArchiveProjectRow(props: {
  mode: ThemeMode;
  /** Absent: this project cannot be archived. */
  onArchive: (() => void) | undefined;
}): JSX.Element {
  return (
    <SettingsRow
      mode={props.mode}
      title={uiText("projects.archived.archive")}
      detail={uiText("projects.archived.archiveHint")}
    >
      <SettingsButton mode={props.mode} disabled={!props.onArchive} onClick={props.onArchive}>
        {uiText("nav.sessionList.archive")}
      </SettingsButton>
    </SettingsRow>
  );
}
