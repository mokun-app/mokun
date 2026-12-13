/**
 * The automation editor's "Project" picker: the project badge and name on a
 * field, opening a list of every chat project and, below a divider, "No
 * project" (the chats outside any project). The choice only edits the draft;
 * the runtime refuses a home it cannot use when the form is saved.
 */

import { useRef, useState, type JSX } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { SHARED_CHAT_ICON_ID } from "../../domain/project-appearance.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { bezelTriggerStyle } from "../../ui/primitives/PopupMenuButton.js";
import { iconSizes, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";

/** A project's badge and name, the way the picker and the automation list show it. */
export function ProjectTag(props: {
  mode: ThemeMode;
  project: Pick<ChatProjectSummary, "icon" | "color"> | null;
  name: string;
  size: number;
}): JSX.Element {
  return (
    <>
      <ProjectBadge
        mode={props.mode}
        iconId={props.project?.icon}
        colorId={props.project?.color}
        size={props.size}
        glyphSize={iconSizes.tiny}
      />
      <span
        style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
      >
        {props.name}
      </span>
    </>
  );
}

export function AgentHomePicker(props: {
  mode: ThemeMode;
  projects: readonly ChatProjectSummary[];
  /** The chosen project; null = none. */
  value: string | null;
  /** The name of `value` when the list does not hold it (an archived project). */
  valueName?: string | null | undefined;
  disabled: boolean;
  onChange: (projectId: string | null) => void;
}): JSX.Element {
  const { mode, projects, value } = props;
  const palette = paletteFor(mode);
  const trigger = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const chosen = value === null ? null : (projects.find((project) => project.id === value) ?? null);
  const label = uiText("agents.editor.project");
  const entries: MenuEntry[] = [
    ...projects.map(
      (project): MenuEntry => ({
        kind: "item",
        id: project.id,
        label: project.name,
        icon: project.icon ?? "folder",
        tile: { checked: project.id === value },
        onSelect: () => props.onChange(project.id)
      })
    ),
    ...(projects.length > 0 ? [{ kind: "separator", id: "none-separator" } as const] : []),
    {
      kind: "item",
      id: "none",
      label: uiText("agents.editor.noProject"),
      icon: SHARED_CHAT_ICON_ID,
      tile: { checked: value === null },
      onSelect: () => props.onChange(null)
    }
  ];
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        disabled={props.disabled}
        onClick={() => {
          const box = trigger.current?.getBoundingClientRect();
          if (box) setAnchor({ x: box.left, y: box.bottom + 4 });
        }}
        style={{
          ...bezelTriggerStyle(mode),
          minWidth: 220,
          justifyContent: "space-between",
          opacity: props.disabled ? 0.5 : 1
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          {value === null ? (
            <span style={{ color: palette.inkMuted, display: "inline-flex" }}>
              <PhosphorGlyph id={SHARED_CHAT_ICON_ID} size={iconSizes.control} />
            </span>
          ) : null}
          {value === null ? (
            <span>{uiText("agents.editor.noProject")}</span>
          ) : (
            <ProjectTag
              mode={mode}
              project={chosen}
              name={chosen?.name ?? props.valueName ?? value}
              size={20}
            />
          )}
        </span>
        <span style={{ color: palette.inkMuted, display: "inline-flex" }}>
          <PhosphorGlyph id="caret-up-down" size={iconSizes.chevron} />
        </span>
      </button>
      {anchor ? (
        <ContextMenu
          mode={mode}
          label={label}
          x={anchor.x}
          y={anchor.y}
          anchorRef={trigger}
          initialFocus="first"
          entries={entries}
          onClose={() => setAnchor(null)}
        />
      ) : null}
    </>
  );
}
