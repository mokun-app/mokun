/**
 * Inspector visibility policy (Swift `MokunAppState.inspectorMode`). Swift
 * flips it from the toolbar toggle; the desktop shell keeps this client-local
 * row at the end of Settings › Appearance as well. Applies immediately and is
 * persisted by the shell store.
 */

import type { JSX } from "react";
import type { ShellInspectorMode } from "../../application/app-shell-store.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { ChoiceGroup, type ChoiceOption } from "../../ui/primitives/ChoiceGroup.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ShellSettingsProps {
  mode: ThemeMode;
  inspectorMode: ShellInspectorMode;
  onSelectInspectorMode: (mode: ShellInspectorMode) => void;
}

const OPTIONS: ReadonlyArray<ChoiceOption<ShellInspectorMode>> = [
  { id: "auto", label: uiText("settings.inspector.auto") },
  { id: "shown", label: uiText("settings.inspector.shown") },
  { id: "hidden", label: uiText("settings.inspector.hidden") }
];

export function ShellSettings({
  mode,
  inspectorMode,
  onSelectInspectorMode
}: ShellSettingsProps): JSX.Element {
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("settings.inspector.title")}
      subtitle={uiText("settings.inspector.subtitle")}
    >
      <ChoiceGroup
        mode={mode}
        label={uiText("settings.inspector.label")}
        options={OPTIONS}
        selected={inspectorMode}
        onSelect={onSelectInspectorMode}
      />
    </SettingsPaneCard>
  );
}
