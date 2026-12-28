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
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { SettingsRow } from "../settings/settings-controls.js";
import { DesignSystemPicker } from "../design/DesignSystemPicker.js";

export function ProjectDesignSystemRow(props: {
  mode: ThemeMode;
  /** What the project names (`designSystem` pack id or `importedDesignSystem` title). */
  project: { designSystem?: string; importedDesignSystem?: string };
  onLoad: () => Promise<DesignSystemView[]>;
  onSelect: (id: string | null) => void;
}): JSX.Element {
  const { mode, project, onLoad, onSelect } = props;
  const choice: DesignSystemChoice = {
    ...(project.designSystem ? { designSystem: project.designSystem } : {}),
    ...(project.importedDesignSystem ? { importedDesignSystem: project.importedDesignSystem } : {})
  };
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
    <SettingsRow
      mode={mode}
      title={uiText("projects.detail.designSystem")}
      detail={uiText("projects.detail.designSystemHint")}
    >
      <DesignSystemPicker
        mode={mode}
        systems={systems}
        selected={current?.id ?? null}
        onSelect={onSelect}
        importing={false}
        labelled={false}
      />
    </SettingsRow>
  );
}
