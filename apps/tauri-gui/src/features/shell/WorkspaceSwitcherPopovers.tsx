/**
 * Switcher popover content — Swift `ContentViewSidebarPickers.swift`
 * (`ChatProjectSwitcherPopover`) inside the
 * `ComposerPopoverScaffold` (11 pt muted title, 10 pt stack, 12 pt padding,
 * 300 wide). Rows are `ComposerPickerRow` (18 pt icon column, 13 pt medium
 * title, 11 pt subtitle, 6/8 insets, radius 8) and `SidebarSwitcherIdentityRow`
 * (22 pt project badge, trailing filled check on the active row).
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  lineHeights,
  tileSizes,
  iconSizes,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";
import { InstructionChip } from "./InstructionChip.js";
import { PickerRow } from "./PickerRow.js";
import { recentFew } from "./recent-few.js";
import { uiText } from "../../i18n/ui-text.js";

function FilledCheck({ color }: { color: string }): JSX.Element {
  return (
    <svg aria-hidden="true" width={14} height={14} viewBox="0 0 14 14" style={{ flexShrink: 0 }}>
      <circle cx={7} cy={7} r={7} fill={color} />
      <path
        d="M4.1 7.2l1.9 1.9 3.9-4"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PopoverTitle({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  return (
    <p
      style={{
        margin: "0 0 10px",
        ...sizeStyle("caption"),
        lineHeight: lineHeights.badge,
        color: paletteFor(mode).inkMuted
      }}
    >
      {text}
    </p>
  );
}

export function SectionLabel({ mode, title }: { mode: ThemeMode; title: string }): JSX.Element {
  return (
    <div
      role="presentation"
      style={{
        padding: "8px 8px 2px",
        ...sizeStyle("caption", "semibold"),
        lineHeight: lineHeights.badge,
        color: paletteFor(mode).inkMuted
      }}
    >
      {title}
    </div>
  );
}

export function PopoverDivider({ mode }: { mode: ThemeMode }): JSX.Element {
  return <Divider mode={mode} style={{ margin: "4px 0" }} />;
}

export function IdentityRow({
  mode,
  iconId,
  colorId,
  title,
  subtitle,
  active,
  pinned,
  instructionName,
  onSelect
}: {
  mode: ThemeMode;
  iconId?: string | undefined;
  colorId?: string | undefined;
  title: string;
  subtitle: string;
  active: boolean;
  pinned?: boolean | undefined;
  instructionName?: string | undefined;
  onSelect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      role="menuitem"
      aria-current={active ? "true" : undefined}
      className={active ? undefined : "cx-hover-row"}
      onClick={onSelect}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        width: "100%",
        padding: "6px 8px",
        borderRadius: radii.row,
        textAlign: "start",
        color: palette.ink,
        background: active ? withAlpha(palette.accent, 0.08) : undefined
      }}
    >
      <ProjectBadge
        mode={mode}
        iconId={iconId ?? "folder"}
        colorId={colorId}
        size={tileSizes.sm}
        glyphSize={iconSizes.tiny}
        emphasized={active}
      />
      <span style={{ display: "flex", flexDirection: "column", gap: 1, flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span
            style={{
              ...roleStyle("body", "medium"),
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {title}
          </span>
          {pinned ? (
            <span style={{ color: palette.inkMuted, display: "inline-flex" }} aria-hidden="true">
              <PhosphorGlyph id="push-pin" size={iconSizes.chevron} />
            </span>
          ) : null}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span
            style={{
              ...sizeStyle("caption"),
              lineHeight: lineHeights.badge,
              color: palette.inkMuted,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {subtitle}
          </span>
          {instructionName ? (
            <InstructionChip
              name={instructionName}
              muted={palette.inkMuted}
              panelMuted={palette.panelMuted}
            />
          ) : null}
        </span>
      </span>
      {active ? <FilledCheck color={palette.accent} /> : null}
    </button>
  );
}

export interface ChatSwitcherContentProps {
  mode: ThemeMode;
  projects: ChatProjectSummary[];
  workspacePath?: string | undefined;
  onManage: () => void;
  onNew: () => void;
  /** Opens Settings on the project group's first pane. */
  onOpenProjectSettings: () => void;
  onSelect: (id: string) => void;
  onReveal: () => void;
  onCopy: () => void;
}

export function ChatSwitcherContent(props: ChatSwitcherContentProps): JSX.Element {
  const { mode } = props;
  const recent = recentFew(
    props.projects,
    (project) => project.updatedAt ?? 0,
    (project) => project.workspaceRoot === props.workspacePath
  );
  return (
    <>
      <PopoverTitle mode={mode} text={uiText("shell.switcher.chatTitle")} />
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {recent.length > 0 ? (
          <>
            <SectionLabel mode={mode} title={uiText("shell.switcher.recent")} />
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {recent.map((project) => {
                const active = project.workspaceRoot === props.workspacePath;
                const base = project.summary?.trim()
                  ? project.summary.trim()
                  : uiText("shell.switcher.projectCounts", {
                      documents: uiText("projects.documentCount", {
                        count: project.documentCount ?? 0
                      }),
                      paths: uiText("shell.switcher.pathCount", {
                        count: project.readOnlyPathCount ?? 0
                      })
                    });
                return (
                  <IdentityRow
                    key={project.id}
                    mode={mode}
                    iconId={project.icon}
                    colorId={project.color}
                    title={project.name}
                    subtitle={
                      active ? uiText("shell.switcher.activeDetail", { detail: base }) : base
                    }
                    active={active}
                    pinned={project.pinned}
                    instructionName={project.instructionMarker}
                    onSelect={() => props.onSelect(project.id)}
                  />
                );
              })}
            </div>
          </>
        ) : null}
        <PopoverDivider mode={mode} />
        <PickerRow
          mode={mode}
          icon="folders"
          title={uiText("shell.switcher.manageProjects")}
          onSelect={props.onManage}
        />
        <PickerRow
          mode={mode}
          icon="plus"
          title={uiText("shell.switcher.newProject")}
          onSelect={props.onNew}
        />
        <PickerRow
          mode={mode}
          icon="sliders-horizontal"
          title={uiText("projects.card.settingsMenu")}
          onSelect={props.onOpenProjectSettings}
        />
        <PopoverDivider mode={mode} />
        <PickerRow
          mode={mode}
          icon="folder"
          title={uiText("shell.switcher.revealStorage")}
          onSelect={props.onReveal}
        />
        <PickerRow
          mode={mode}
          icon="copy"
          title={uiText("shell.switcher.copyStoragePath")}
          onSelect={props.onCopy}
        />
      </div>
    </>
  );
}
