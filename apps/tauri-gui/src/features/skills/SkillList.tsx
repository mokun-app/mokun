/** The installed skills: skeleton while loading, empty / no-match state, or the card list. */

import type { JSX } from "react";
import { paletteFor, withAlpha, radii, type ThemeMode } from "../../ui/theme/tokens.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { SkillCard } from "./SkillCard.js";
import type { SkillEntry } from "./skill-model.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SkillListProps {
  mode: ThemeMode;
  skills: readonly SkillEntry[];
  visible: readonly SkillEntry[];
  loading: boolean;
  pending: string | null;
  projectScope: boolean;
  /** Whether the host offers a native export at all. */
  exportAvailable: boolean;
  onExport: (skill: SkillEntry) => void;
  onRemove: (skill: SkillEntry) => void;
  onOpen?: ((skill: SkillEntry) => void) | undefined;
  onToggleProject: (skill: SkillEntry, enabled: boolean) => void;
}

export function SkillList({
  mode,
  skills,
  visible,
  loading,
  pending,
  projectScope,
  exportAvailable,
  onExport,
  onRemove,
  onOpen,
  onToggleProject
}: SkillListProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <>
      {loading && skills.length === 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {[0, 1, 2, 3, 4].map((row) => (
            <div
              key={row}
              aria-hidden="true"
              className="cx-skeleton cx-fade-in"
              style={{
                height: 52,
                borderRadius: radii.panel,
                background: withAlpha(palette.panelMuted, 0.6)
              }}
            />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState mode={mode}>
          {skills.length === 0 ? uiText("skills.list.empty") : uiText("skills.list.noMatches")}
        </EmptyState>
      ) : (
        <ul
          aria-label={uiText("skills.list.label")}
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            flexShrink: 0
          }}
        >
          {visible.map((skill) => (
            <SkillCard
              key={skill.id}
              mode={mode}
              skill={skill}
              pending={pending === skill.id}
              onExport={onExport}
              canExport={!projectScope && exportAvailable && (skill.source ?? "") !== "builtin"}
              projectSwitch={
                projectScope
                  ? {
                      on: skill.projectEnabled !== false,
                      onToggle: () => onToggleProject(skill, skill.projectEnabled === false)
                    }
                  : undefined
              }
              onRemove={onRemove}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </>
  );
}
