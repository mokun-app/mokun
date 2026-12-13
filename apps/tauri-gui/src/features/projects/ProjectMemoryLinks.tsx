import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";

export function ProjectMemoryLinks({
  mode,
  projects,
  linkedIds,
  disabled,
  onToggle
}: {
  mode: ThemeMode;
  projects: ChatProjectSummary[];
  linkedIds: string[];
  disabled: boolean;
  onToggle: (projectId: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const linked = new Set(linkedIds);
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <strong style={{ ...sizeStyle("sectionTitle"), color: palette.ink }}>
          {uiText("projects.memoryLinks.title")}
        </strong>
        <span style={{ ...sizeStyle("body"), color: palette.inkMuted }}>
          {uiText("projects.memoryLinks.subtitle")}
        </span>
      </div>
      {projects.length === 0 ? (
        <div
          style={{
            minHeight: 42,
            display: "flex",
            alignItems: "center",
            padding: "0 10px",
            borderRadius: radii.control,
            border: `1px dashed ${withAlpha(palette.borderSoft, 0.8)}`,
            background: withAlpha(palette.panelBackground, 0.45),
            color: palette.inkMuted,
            ...sizeStyle("body")
          }}
        >
          {uiText("projects.memoryLinks.empty")}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {projects.map((project) => {
            const isLinked = linked.has(project.id);
            const linkLimitReached = !isLinked && linked.size >= 8;
            return (
              <button
                key={project.id}
                type="button"
                aria-pressed={isLinked}
                aria-label={uiText(
                  isLinked ? "projects.memoryLinks.unlinkNamed" : "projects.memoryLinks.linkNamed",
                  {
                    name: project.name
                  }
                )}
                disabled={disabled || linkLimitReached}
                onClick={() => onToggle(project.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  width: "100%",
                  padding: "8px 10px",
                  borderRadius: radii.control,
                  background: withAlpha(palette.panelMuted, 0.55),
                  opacity: disabled || linkLimitReached ? 0.62 : 1,
                  textAlign: "start"
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 22,
                    color: isLinked ? palette.accent : palette.inkMuted
                  }}
                >
                  <PhosphorGlyph id="link" size={iconSizes.toolbar} />
                </span>
                <strong
                  style={{
                    flex: 1,
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    ...sizeStyle("body"),
                    color: palette.ink
                  }}
                >
                  {project.name}
                </strong>
                <span
                  style={{
                    ...sizeStyle("bodySmall", "semibold"),
                    color: isLinked ? palette.accent : palette.inkMuted
                  }}
                >
                  {isLinked
                    ? uiText("projects.memoryLinks.linked")
                    : uiText("projects.memoryLinks.link")}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
