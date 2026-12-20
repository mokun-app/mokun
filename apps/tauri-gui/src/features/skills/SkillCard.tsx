/**
 * Swift `SkillRow` (`SkillsView.swift`): 12 pt padded card, top-aligned
 * HStack(spacing 12) of skill glyph, name / two-line description and a
 * chevron. Export and delete are Tauri row actions revealed on hover, left
 * of the chevron.
 */

import type { JSX, KeyboardEvent } from "react";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  motion,
  radii,
  iconSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Switch, SWITCH_SIZE } from "../../ui/primitives/Switch.js";
import type { SkillEntry } from "./skill-model.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SkillCardProps {
  mode: ThemeMode;
  skill: SkillEntry;
  pending: boolean;
  onRemove: (skill: SkillEntry) => void;
  onExport: (skill: SkillEntry) => void;
  canExport: boolean;
  /** Opens the detail view (Swift `SkillRow.onSelect`); absent = no detail. */
  onOpen?: ((skill: SkillEntry) => void) | undefined;
  /** A project's list: the origin and a switch for this project only; export and app skills' delete go. */
  projectSwitch?: { on: boolean; onToggle: () => void } | undefined;
}

/**
 * Row padding + chevron column + spacing: where hover actions sit.
 * @provenance derived
 */
const ACTIONS_RIGHT = 12 + 8 + 12;

type Palette = ReturnType<typeof paletteFor>;

function SkillCardText({
  palette,
  skill,
  projectScoped
}: {
  palette: Palette;
  skill: SkillEntry;
  projectScoped: boolean;
}): JSX.Element {
  return (
    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
        <span
          style={{
            ...roleStyle("sectionTitle", "medium"),
            color: palette.ink,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {skill.name}
        </span>
        {skill.slashCommand ? (
          <code style={{ ...sizeStyle("caption"), color: palette.accent }}>
            {skill.slashCommand}
          </code>
        ) : null}
      </div>
      <div
        style={{
          ...roleStyle("sectionTitle", "inherit"),
          color: palette.inkSecondary,
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden"
        }}
      >
        {skill.description.length === 0 ? uiText("skills.card.noDescription") : skill.description}
      </div>
      {projectScoped ? (
        <span style={{ ...sizeStyle("badge"), color: palette.inkMuted }}>
          {uiText(
            skill.scope === "project" ? "skills.import.scopeProject" : "skills.import.scopeGlobal"
          )}
        </span>
      ) : skill.source ? (
        <span style={{ ...sizeStyle("badge"), color: palette.inkMuted }}>{skill.source}</span>
      ) : null}
    </div>
  );
}

function SkillRowActions({
  palette,
  skill,
  pending,
  canExport,
  projectScoped,
  onRemove,
  onExport
}: {
  palette: Palette;
  skill: SkillEntry;
  pending: boolean;
  canExport: boolean;
  projectScoped: boolean;
  onRemove: (skill: SkillEntry) => void;
  onExport: (skill: SkillEntry) => void;
}): JSX.Element {
  return (
    <span
      className="cx-row-actions"
      style={{
        position: "absolute",
        top: 14,
        insetInlineEnd: ACTIONS_RIGHT + (projectScoped ? SWITCH_SIZE.small.width + 12 : 0),
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "2px 4px",
        borderRadius: radii.toolbarButton,
        background: palette.panelBackground
      }}
    >
      {canExport ? (
        <button
          type="button"
          aria-label={uiText("skills.card.export", { name: skill.name })}
          title={uiText("skills.card.exportTitle")}
          onClick={() => onExport(skill)}
          disabled={pending}
          className="cx-press"
          style={{
            color: palette.inkSecondary,
            flexShrink: 0,
            padding: 2,
            display: "inline-flex"
          }}
        >
          <PhosphorGlyph id="arrow-square-out" size={iconSizes.inline} />
        </button>
      ) : null}
      {projectScoped && skill.scope !== "project" ? null : (
        <button
          type="button"
          aria-label={uiText("skills.card.delete", { name: skill.name })}
          title={uiText("skills.card.deleteTitle")}
          onClick={() => onRemove(skill)}
          disabled={pending}
          className="cx-press"
          style={{
            color: palette.inkMuted,
            flexShrink: 0,
            padding: 2,
            display: "inline-flex"
          }}
        >
          <PhosphorGlyph id="trash" size={iconSizes.inline} />
        </button>
      )}
    </span>
  );
}

function SkillChevron({
  palette,
  skill,
  onOpen
}: {
  palette: Palette;
  skill: SkillEntry;
  onOpen?: ((skill: SkillEntry) => void) | undefined;
}): JSX.Element {
  return (
    <span
      {...(onOpen
        ? {
            role: "button",
            tabIndex: 0,
            "aria-label": uiText("skills.card.open", { name: skill.name }),
            onKeyDown: (event: KeyboardEvent<HTMLSpanElement>) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onOpen(skill);
            }
          }
        : { "aria-hidden": true })}
      style={{
        color: withAlpha(palette.inkMuted, 0.55),
        paddingTop: 4,
        flexShrink: 0,
        /* SF chevron.right is ~8 pt wide; keep the chevron column in place. */
        width: 8,
        display: "inline-flex",
        justifyContent: "center",
        overflow: "visible"
      }}
    >
      <PhosphorGlyph id="caret-right" size={iconSizes.inline} />
    </span>
  );
}

export function SkillCard({
  mode,
  skill,
  pending,
  onRemove,
  onExport,
  canExport,
  onOpen,
  projectSwitch
}: SkillCardProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li
      className="cx-hover-row"
      onClick={(event) => {
        // Swift taps the whole row; the row actions keep their own clicks.
        if (!onOpen || (event.target as HTMLElement).closest("button, input")) return;
        onOpen(skill);
      }}
      style={{
        cursor: onOpen ? "default" : undefined,
        display: "flex",
        position: "relative",
        alignItems: "flex-start",
        gap: 12,
        padding: 12,
        borderRadius: radii.panel,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
        listStyle: "none",
        transition: `background ${motion.quick}, border-color ${motion.quick}`
      }}
    >
      <span style={{ color: palette.accent, marginTop: 2, flexShrink: 0, display: "inline-flex" }}>
        <PhosphorGlyph id="book" size={iconSizes.toolbar} />
      </span>
      <SkillCardText palette={palette} skill={skill} projectScoped={Boolean(projectSwitch)} />
      <SkillRowActions
        palette={palette}
        skill={skill}
        pending={pending}
        canExport={canExport}
        projectScoped={Boolean(projectSwitch)}
        onRemove={onRemove}
        onExport={onExport}
      />
      {projectSwitch ? (
        <Switch
          mode={mode}
          checked={projectSwitch.on}
          disabled={pending}
          label={uiText("skills.project.enable", { name: skill.name })}
          size="small"
          onToggle={projectSwitch.onToggle}
        />
      ) : null}
      <SkillChevron palette={palette} skill={skill} onOpen={onOpen} />
    </li>
  );
}
