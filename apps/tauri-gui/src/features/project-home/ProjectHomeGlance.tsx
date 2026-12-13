/**
 * The overview column of the Chats tab (Swift `ProjectHomeGlanceView`): the instructions in brief, the
 * context the project holds — only what is set, with a quiet row for the most useful thing still
 * missing — and its latest files. Each block leads to the tab that edits it.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { libraryFileName } from "../library/library-model.js";
import { GlanceBlock, KnowsRow } from "./ProjectHomeParts.js";
import { glanceHasContext, type ProjectGlance } from "./project-home-model.js";

/** The column's width beside the chat list. @provenance design (Swift `ProjectHomeGlanceView.width`) */
export const GLANCE_WIDTH = 300;

export interface GlanceActions {
  onEditInstructions: () => void;
  onShowFiles: () => void;
  onAddWorkingFolder: () => void;
  onAddReadOnlyFolder: () => void;
}

function extensionOf(path: string): string {
  const name = libraryFileName({ path });
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toUpperCase() : "";
}

function InstructionsBlock(props: {
  mode: ThemeMode;
  glance: ProjectGlance;
  onEdit: () => void;
}): JSX.Element {
  const { mode, glance } = props;
  const palette = paletteFor(mode);
  const empty = glance.instructionPreview === null;
  return (
    <GlanceBlock
      mode={mode}
      title={uiText("projectHome.section.instructions")}
      accessory={
        empty ? undefined : (
          <Button mode={mode} variant="ghost" size="compact" onClick={props.onEdit}>
            {uiText("projectHome.edit")}
          </Button>
        )
      }
    >
      {empty ? (
        <>
          <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkMuted }}>
            {uiText("projectHome.noInstructions")}
          </p>
          <div>
            <Button mode={mode} size="compact" onClick={props.onEdit}>
              {uiText("projectHome.addInstructions")}
            </Button>
          </div>
        </>
      ) : (
        <p
          style={{
            margin: 0,
            ...sizeStyle("body"),
            color: palette.inkSecondary,
            display: "-webkit-box",
            WebkitLineClamp: 5,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            whiteSpace: "pre-wrap"
          }}
        >
          {glance.instructionPreview}
        </p>
      )}
    </GlanceBlock>
  );
}

function ContextBlock(props: {
  mode: ThemeMode;
  glance: ProjectGlance;
  actions: GlanceActions;
}): JSX.Element | null {
  const { mode, glance, actions } = props;
  const palette = paletteFor(mode);
  if (!glanceHasContext(glance)) return null;
  const number = (value: number): string => value.toLocaleString(formatLocale);
  const gapLabel =
    glance.gap === "workingFolder"
      ? uiText("projectHome.addWorkingFolder")
      : uiText("projectHome.addReadOnlyFolder");
  return (
    <GlanceBlock mode={mode} title={uiText("projectHome.context")}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {glance.contextFileCount > 0 ? (
          <KnowsRow
            mode={mode}
            glyph="file-text"
            label={uiText("projectHome.filesInContext")}
            value={number(glance.contextFileCount)}
          />
        ) : null}
        {glance.workingFolderPath !== null ? (
          <KnowsRow mode={mode} glyph="folder" label={glance.workingFolderPath} value="" />
        ) : null}
        {glance.readOnlyPathCount > 0 ? (
          <KnowsRow
            mode={mode}
            glyph="lock-open"
            label={uiText("projects.detail.readOnlyPaths")}
            value={number(glance.readOnlyPathCount)}
          />
        ) : null}
        {glance.memoryCount !== null && glance.memoryCount > 0 ? (
          <KnowsRow
            mode={mode}
            glyph="brain"
            label={uiText("projectHome.memory")}
            value={number(glance.memoryCount)}
          />
        ) : null}
        {glance.indexFileCount !== null || glance.indexOff === true ? (
          <KnowsRow
            mode={mode}
            glyph="magnifying-glass"
            label={uiText("projectHome.index")}
            value={
              glance.indexFileCount !== null
                ? uiText("projectHome.indexFiles", { count: glance.indexFileCount })
                : uiText("projectHome.off")
            }
          />
        ) : null}
        {glance.linkedFolderCount !== undefined && glance.linkedFolderCount > 0 ? (
          <KnowsRow
            mode={mode}
            glyph="folder"
            label={uiText("projectHome.linkedFolders")}
            value={number(glance.linkedFolderCount)}
          />
        ) : null}
        {glance.gap !== null ? (
          <button
            type="button"
            className="cx-hover-row"
            onClick={
              glance.gap === "workingFolder"
                ? actions.onAddWorkingFolder
                : actions.onAddReadOnlyFolder
            }
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "2px 0",
              color: palette.ink,
              ...sizeStyle("body", "medium")
            }}
          >
            <PhosphorGlyph id="plus" size={iconSizes.control} />
            {gapLabel}
          </button>
        ) : null}
      </div>
    </GlanceBlock>
  );
}

function RecentFilesBlock(props: {
  mode: ThemeMode;
  glance: ProjectGlance;
  onShowFiles: () => void;
}): JSX.Element | null {
  const { mode, glance } = props;
  const palette = paletteFor(mode);
  if (glance.showsRecentFiles === false) return null;
  if (glance.fileCount === 0) {
    return (
      <GlanceBlock mode={mode} title={uiText("projectHome.recentFiles")}>
        <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkMuted }}>
          {uiText("projectHome.recentFilesEmpty")}
        </p>
      </GlanceBlock>
    );
  }
  return (
    <GlanceBlock
      mode={mode}
      title={uiText("projectHome.recentFiles")}
      accessory={
        <Button mode={mode} variant="ghost" size="compact" onClick={props.onShowFiles}>
          {uiText("projectHome.allFiles")}
        </Button>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {glance.recentFiles.map((entry) => (
          <div
            key={`${entry.area}:${entry.sessionId ?? ""}:${entry.path}`}
            style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}
          >
            <Chip mode={mode} size="compact">
              {extensionOf(entry.path) || "—"}
            </Chip>
            <span
              title={entry.path}
              style={{
                ...sizeStyle("body"),
                color: palette.ink,
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {libraryFileName(entry)}
            </span>
          </div>
        ))}
      </div>
    </GlanceBlock>
  );
}

export function ProjectHomeGlance(props: {
  mode: ThemeMode;
  glance: ProjectGlance;
  actions: GlanceActions;
}): JSX.Element {
  const { mode, glance, actions } = props;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <InstructionsBlock mode={mode} glance={glance} onEdit={actions.onEditInstructions} />
      <ContextBlock mode={mode} glance={glance} actions={actions} />
      <RecentFilesBlock mode={mode} glance={glance} onShowFiles={actions.onShowFiles} />
    </div>
  );
}
