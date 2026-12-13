/**
 * A chat project's "Design system" row: the system every chat of the project
 * follows (HTML pages, dashboards, Office documents built on an imported
 * PowerPoint template). The picker is the Design tab's — pack and imported
 * systems, read on demand; the runtime writes the choice into the project.
 */

import { useEffect, useState, type JSX } from "react";
import {
  isCurrentDesignSystem,
  type DesignSystemChoice,
  type DesignSystemView
} from "../../domain/design-catalog.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { DesignSystemPicker } from "../design/DesignSystemPicker.js";

export function ProjectDesignSystemRow(props: {
  mode: ThemeMode;
  /** What the project names (`designSystem` pack id or `importedDesignSystem` title). */
  project: { designSystem?: string; importedDesignSystem?: string };
  disabled: boolean;
  onLoad: () => Promise<DesignSystemView[]>;
  onSelect: (id: string | null) => void;
}): JSX.Element {
  const { mode, project, disabled, onLoad, onSelect } = props;
  const choice: DesignSystemChoice = {
    ...(project.designSystem ? { designSystem: project.designSystem } : {}),
    ...(project.importedDesignSystem ? { importedDesignSystem: project.importedDesignSystem } : {})
  };
  const palette = paletteFor(mode);
  const [systems, setSystems] = useState<DesignSystemView[]>([]);

  useEffect(() => {
    let cancelled = false;
    void onLoad()
      .then((loaded) => {
        if (!cancelled) setSystems(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [onLoad]);

  const current = systems.find((system) => isCurrentDesignSystem(system, choice)) ?? null;
  return (
    <section style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 0 }}>
        <strong style={{ ...sizeStyle("sectionTitle") }}>
          {uiText("projects.detail.designSystem")}
        </strong>
        <span style={{ ...sizeStyle("body"), color: palette.inkMuted }}>
          {uiText("projects.detail.designSystemHint")}
        </span>
      </div>
      <div
        style={{
          flexShrink: 0,
          opacity: disabled ? 0.5 : 1,
          pointerEvents: disabled ? "none" : "auto"
        }}
      >
        <DesignSystemPicker
          mode={mode}
          systems={systems}
          selected={current?.id ?? null}
          onSelect={onSelect}
          importing={false}
          labelled={false}
        />
      </div>
    </section>
  );
}
