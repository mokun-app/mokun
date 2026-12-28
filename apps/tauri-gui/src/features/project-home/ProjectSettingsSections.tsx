/**
 * The Settings tab's General section (Swift `ProjectHomeSettingsTab`): name, look, pin, working folder,
 * design system and project folder, then archive and delete. The other sections are the project's panes.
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
import { ProjectDesignSystemRow } from "../projects/ProjectDesignSystemRow.js";
import type { DesignSystemView } from "../../domain/design-catalog.js";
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
  onLoadDesignSystems: () => Promise<DesignSystemView[]>;
  onSelectDesignSystem: (id: string | null) => void;
  onRevealFolder: () => void;
  onCopyFolderPath: () => void;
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
      <ProjectDesignSystemRow
        mode={mode}
        project={project}
        onLoad={props.onLoadDesignSystems}
        onSelect={props.onSelectDesignSystem}
      />
      <ProjectFolderRow
        mode={mode}
        path={abbreviateHome(project.workspaceRoot ?? "", props.homeDir)}
        revealLabel={props.revealLabel}
        onReveal={props.onRevealFolder}
        onCopy={props.onCopyFolderPath}
      />
    </SettingsPaneCard>
  );
}

/** The project folder's row (Swift `ProjectFolderRow`): where it is, unless the page header already says it. */
export function ProjectFolderRow(props: {
  mode: ThemeMode;
  path?: string;
  revealLabel: string;
  onReveal: () => void;
  onCopy: () => void;
}): JSX.Element {
  return (
    <SettingsRow mode={props.mode} title={uiText("projectHome.projectFolder")} detail={props.path}>
      <div style={{ display: "flex", gap: 8 }}>
        <SettingsButton mode={props.mode} onClick={props.onReveal}>
          {props.revealLabel}
        </SettingsButton>
        <SettingsButton mode={props.mode} onClick={props.onCopy}>
          {uiText("shell.switcher.copyStoragePath")}
        </SettingsButton>
      </div>
    </SettingsRow>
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
