/**
 * Installed-skill detail — Swift `SkillDetailView`: header (‹ Skills · skill
 * glyph · prose name · Enabled switch · Export .skill · delete), metadata
 * chips (source · trigger · slash command) + description, then a 250 px file
 * tree card beside the viewer card. Markdown files render through the shared
 * `MarkdownRenderer` with a Preview | Source switch; binary files show a
 * size notice. State lives in `useSkillDetail`; the runtime owns the reads
 * (`listSkillFiles` / `readSkillFile`, containment in `skills/skill-files.ts`).
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX } from "react";
import { useState } from "react";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  tileSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import type { SkillActions, SkillEntry } from "./skill-model.js";
import { skillSlashLabel, skillSourceChip, skillTriggerLabel } from "./skill-files-model.js";
import { NoticeCard } from "../interactions/NoticeCard.js";
import { SkillFileTreeRow, SkillFileViewer } from "./SkillFileBrowser.js";
import { useSkillDetail } from "./use-skill-detail.js";
import { uiText } from "../../i18n/ui-text.js";
import { marginBox } from "../../ui/theme/logical-box.js";

export interface SkillDetailViewProps {
  mode: ThemeMode;
  skill: SkillEntry;
  actions: SkillActions;
  exportSkill?: ((skillId: string) => Promise<{ success: boolean; error?: string }>) | undefined;
  onBack: () => void;
}

/** The file tree column: heading, then the loading state or the skill's files. */
function SkillFilesColumn({
  mode,
  detail
}: {
  mode: ThemeMode;
  detail: ReturnType<typeof useSkillDetail>;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <>
      <span
        style={{
          padding: "12px 14px 6px",
          ...sizeStyle("body", "semibold"),
          color: palette.inkMuted
        }}
      >
        {uiText("skills.detail.files")}
      </span>
      {detail.loadingFiles ? (
        <EmptyState mode={mode} glyph="circle-notch" text={uiText("skills.detail.loading")} />
      ) : (
        <div
          role="tree"
          aria-label={uiText("skills.detail.tree")}
          style={{ overflowY: "auto", padding: "0 8px 12px" }}
        >
          {detail.files.map((node) => (
            <SkillFileTreeRow
              key={node.relativePath}
              mode={mode}
              node={node}
              depth={0}
              selectedPath={detail.selectedPath}
              onSelect={detail.select}
            />
          ))}
        </div>
      )}
    </>
  );
}

export function SkillDetailView({
  mode,
  skill,
  actions,
  exportSkill,
  onBack
}: SkillDetailViewProps): JSX.Element {
  const palette = paletteFor(mode);
  const detail = useSkillDetail(actions, skill.id);
  const [renderMarkdown, setRenderMarkdown] = useState(true);
  const [busy, setBusy] = useState<"export" | "delete" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const canDelete = skill.source !== "builtin";
  const source = skillSourceChip(skill.source);
  const error = actionError ?? detail.error;

  const runExport = (): void => {
    if (!exportSkill || busy) return;
    setBusy("export");
    exportSkill(skill.id)
      .then((result) => {
        if (!result.success) setActionError(result.error ?? uiText("skills.detail.exportFailed"));
      })
      .catch(() => setActionError(uiText("skills.detail.exportFailed")))
      .finally(() => setBusy(null));
  };

  const runDelete = (): void => {
    setConfirmDelete(false);
    setBusy("delete");
    actions
      .deleteSkill(skill.id)
      .then((ok) => {
        if (ok) onBack();
        else setActionError(uiText("skills.detail.deleteFailed"));
      })
      .catch(() => setActionError(uiText("skills.detail.deleteFailed")))
      .finally(() => setBusy(null));
  };

  /** File tree / viewer column: a rounded card instead of a flush pane. */
  const columnCard = {
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    overflow: "hidden",
    borderRadius: radii.cluster,
    background: withAlpha(palette.panelBackground, 0.72),
    border: `1px solid ${withAlpha(palette.borderSoft, 0.78)}`
  } as const;

  const chip = (glyph: string, text: string): JSX.Element => (
    <span
      key={text}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        borderRadius: radii.pill,
        ...sizeStyle("body", "medium"),
        color: palette.inkSecondary,
        background: withAlpha(palette.panelMuted, 0.7)
      }}
    >
      <PhosphorGlyph id={glyph} size={iconSizes.caption} />
      {text}
    </span>
  );

  return (
    <div
      aria-label={uiText("skills.detail.label", { name: skill.name })}
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        background: palette.windowBackground
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 20px" }}>
        <button
          type="button"
          onClick={onBack}
          title={uiText("skills.detail.backTitle")}
          className="cx-chrome-btn"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            height: 32,
            ...marginBox("0", "-8px", "-4px"),
            padding: "0 8px",
            borderRadius: radii.toolbarButton,
            color: palette.inkSecondary,
            ...sizeStyle("sectionTitle", "medium")
          }}
        >
          <PhosphorGlyph id="caret-left" size={iconSizes.control} />
          {uiText("skills.detail.back")}
        </button>
        <span style={{ width: 1, height: 18, background: palette.borderSoft }} />
        <span style={{ color: palette.accent, display: "inline-flex" }}>
          <PhosphorGlyph id="book" size={iconSizes.toolbar} />
        </span>
        <h1
          style={{
            margin: 0,
            flex: 1,
            minWidth: 0,
            ...roleStyle("panelTitle"),
            color: palette.ink,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {skill.name}
        </h1>
        {exportSkill && canDelete ? (
          <Button mode={mode} variant="secondary" disabled={busy !== null} onClick={runExport}>
            <PhosphorGlyph id="export" size={iconSizes.inline} />
            {uiText(busy === "export" ? "skills.detail.exporting" : "skills.detail.export")}
          </Button>
        ) : null}
        {canDelete ? (
          <ToolbarButton
            mode={mode}
            label={uiText("skills.card.delete", { name: skill.name })}
            title={uiText("skills.detail.deleteTitle")}
            glyph="trash"
            size={tileSizes.md}
            disabled={busy !== null}
            onClick={() => setConfirmDelete(true)}
            style={{ color: withAlpha(palette.danger, 0.85) }}
          />
        ) : null}
      </div>
      <Divider mode={mode} />
      <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "12px 20px" }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {chip(source.glyph, source.label)}
          {chip("lightning", skillTriggerLabel(skill.slashCommand))}
          {skill.slashCommand ? chip("terminal", skillSlashLabel(skill.slashCommand)) : null}
        </div>
        {skill.description ? (
          <span style={{ ...sizeStyle("sectionTitle"), color: palette.inkSecondary }}>
            {skill.description}
          </span>
        ) : null}
        {error ? (
          <NoticeCard
            mode={mode}
            tone="danger"
            role="alert"
            margin="0"
            dismissLabel={uiText("skills.detail.dismissError")}
            onDismiss={() => {
              setActionError(null);
              detail.dismissError();
            }}
          >
            {error}
          </NoticeCard>
        ) : null}
      </div>
      <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0, padding: "4px 20px 20px" }}>
        <div
          style={{
            ...columnCard,
            width: 250,
            flexShrink: 0
          }}
        >
          <SkillFilesColumn mode={mode} detail={detail} />
        </div>
        <div style={{ ...columnCard, flex: 1, minWidth: 0 }}>
          {detail.loadingFile ? (
            <EmptyState mode={mode} glyph="circle-notch" text={uiText("skills.detail.loading")} />
          ) : detail.file ? (
            <SkillFileViewer
              mode={mode}
              file={detail.file}
              renderMarkdown={renderMarkdown}
              onRenderMarkdown={setRenderMarkdown}
            />
          ) : (
            <EmptyState
              mode={mode}
              glyph="file-text"
              title={uiText("skills.detail.selectTitle")}
              text={uiText("skills.detail.selectText")}
            />
          )}
        </div>
      </div>
      {confirmDelete ? (
        <AlertDialog
          mode={mode}
          title={uiText("skills.detail.confirmTitle", { name: skill.name })}
          message={uiText("skills.detail.confirmMessage")}
          actions={[
            {
              label: uiText("skills.detail.cancel"),
              role: "cancel",
              onSelect: () => setConfirmDelete(false)
            },
            {
              label: uiText("skills.detail.deleteSkill"),
              role: "destructive",
              actionId: "skill.delete",
              onSelect: runDelete
            }
          ]}
          onDismiss={() => setConfirmDelete(false)}
        />
      ) : null}
    </div>
  );
}
